import { Button } from "@heroui/react";
import { McpIcon, PromptIcon, SkillIcon } from "../icons.jsx";
import { formatDate, formatShortDate, normalized, types } from "../lib.js";
import { EmptyState, SpinnerBlock, TypeMark } from "./ui.jsx";

const typeIcons = {
  prompt: PromptIcon,
  skill: SkillIcon,
  mcp: McpIcon,
};

export default function Overview({
  entries,
  loading,
  loadError,
  onSelectType,
  onOpenEntry,
  onCreate,
  onRetry,
}) {
  const ready = entries.length > 0 || (!loading && !loadError);
  const totals = { total: entries.length, prompt: 0, skill: 0, mcp: 0 };
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index),
    count: 0,
  }));
  const daysByTime = new Map(days.map((day) => [day.date.getTime(), day]));
  const tagMap = new Map();
  let pinned = 0;
  let tagged = 0;
  let latest = null;

  for (const entry of entries) {
    totals[entry.type] += 1;
    if (entry.pinned_at) pinned += 1;
    if (entry.tags.length) tagged += 1;
    for (const tag of entry.tags) {
      const key = normalized(tag);
      const current = tagMap.get(key) || { label: tag, count: 0 };
      current.count += 1;
      tagMap.set(key, current);
    }
    const stamp = Date.parse(entry.updated_at || "");
    if (Number.isFinite(stamp)) {
      if (!latest || stamp > latest.stamp) latest = { stamp, entry };
      const date = new Date(stamp);
      date.setHours(0, 0, 0, 0);
      const day = daysByTime.get(date.getTime());
      if (day) day.count += 1;
    }
  }

  const value = (number) => (ready ? number.toLocaleString("zh-CN") : "—");
  const peak = Math.max(1, ...days.map((day) => day.count));
  const activeTags = tagMap.size;
  const totalUpdates = days.reduce((sum, day) => sum + day.count, 0);
  const tagList = [...tagMap.values()].sort(
    (left, right) => right.count - left.count || left.label.localeCompare(right.label, "zh-CN"),
  );
  const recent = [...entries]
    .sort((left, right) => (Date.parse(right.updated_at) || 0) - (Date.parse(left.updated_at) || 0))
    .slice(0, 4);

  return (
    <div className="pl-view">
      <div className="pl-overview-inner">
        <div className="pl-page-head">
          <div>
            <p className="pl-eyebrow">Library Ledger</p>
            <h2 className="pl-page-title">馆藏总账</h2>
            <p className="pl-page-desc">
              {!ready ? "正在读取提示词库的统计信息。" : "按类型、更新时间与标签整理你的馆藏。"}
            </p>
          </div>
          <div className="pl-sync" data-state={loadError ? "error" : "ok"} aria-live="polite">
            {loading ? (
              <>
                <span className="pl-spinner-ring" />
                正在同步
              </>
            ) : loadError ? (
              <>
                <span className="pl-status-dot" />
                {loadError}
                <Button size="sm" variant="secondary" onPress={onRetry}>
                  重试
                </Button>
              </>
            ) : (
              <>
                <span className="pl-status-dot" />
                已同步
              </>
            )}
          </div>
        </div>

        <div className="pl-folio">
        <section aria-label="馆藏账本" className="pl-ledger-block">
          <div className="pl-ledger-grid">
            <div className="pl-ledger-total">
              <div>
                <p className="pl-eyebrow">馆藏总数 · Total</p>
                <strong className="pl-total-number">
                  {value(totals.total)}
                  <span className="pl-total-unit">条</span>
                </strong>
              </div>
              <div className="pl-total-meta">
                {latest ? (
                  <>
                    <span>LAST UPDATE</span>
                    <strong>{formatDate(latest.entry.updated_at)}</strong>
                  </>
                ) : (
                  <span>尚无更新记录</span>
                )}
              </div>
            </div>

            <div className="pl-dist-list" role="list" aria-label="条目分布">
              {Object.keys(types).map((type) => {
                const percent = Math.round((totals[type] * 100) / (totals.total || 1));
                const Icon = typeIcons[type];
                return (
                  <button
                    key={type}
                    aria-label={`查看 ${types[type]} 条目`}
                    className="pl-dist-row"
                    data-type={type}
                    role="listitem"
                    style={{ "--pct": `${percent}%` }}
                    type="button"
                    onClick={() => onSelectType(type)}
                  >
                    <span className="type-mark" data-type={type}>
                      <Icon size={16} />
                    </span>
                    <span className="pl-dist-name">{types[type]}</span>
                    <span className="pl-dist-bar">
                      <span className="pl-dist-fill" />
                    </span>
                    <span className="pl-dist-count">{value(totals[type])}</span>
                    <span className="pl-dist-pct">{percent}%</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <div className="pl-overview-cols">
          <section aria-labelledby="activity-title" className="pl-overview-panel">
            <div className="pl-panel-head">
              <div>
                <h3 className="pl-panel-title" id="activity-title">
                  近 7 天更新
                </h3>
                <p className="pl-panel-desc">按条目最后更新时间统计</p>
              </div>
              <span className="pl-panel-stat">
                <strong>{value(totalUpdates)}</strong> 次
              </span>
            </div>
            {ready && totalUpdates === 0 ? (
              <div className="pl-chart-empty">
                <div aria-hidden="true" className="pl-chart-flat">
                  {days.map(({ date }) => (
                    <span key={date.getTime()} />
                  ))}
                </div>
                <p>近 7 天没有更新记录</p>
              </div>
            ) : (
              <div className="pl-chart-wrap">
                <div className="pl-chart">
                  {days.map(({ date, count }, index) => {
                    const isToday = index === days.length - 1;
                    const barHeight = count ? Math.max(8, Math.round((count / peak) * 96)) : 3;
                    return (
                      <div
                        key={date.getTime()}
                        className="pl-chart-col"
                        data-active={count > 0}
                        data-today={isToday}
                        style={{ "--bar-h": `${barHeight}px`, "--i": index }}
                      >
                        <span className="pl-chart-count">{value(count)}</span>
                        <span className="pl-chart-bar-space">
                          <span className="pl-chart-bar" />
                        </span>
                        <span className="pl-chart-day">
                          {isToday ? "今天" : formatShortDate(date.toISOString())}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="organize-title" className="pl-overview-panel">
            <div className="pl-panel-head">
              <div>
                <h3 className="pl-panel-title" id="organize-title">
                  整理情况
                </h3>
                <p className="pl-panel-desc">置顶与标签使用</p>
              </div>
            </div>
            <div className="pl-org-body">
              <dl>
                <div className="pl-org-row">
                  <dt>置顶条目</dt>
                  <dd>{value(pinned)}</dd>
                </div>
                <div className="pl-org-row">
                  <dt>已加标签</dt>
                  <dd>{value(tagged)}</dd>
                </div>
                <div className="pl-org-row">
                  <dt>标签种类</dt>
                  <dd>{value(activeTags)}</dd>
                </div>
              </dl>
              <div className="pl-org-tags">
                <p className="pl-org-tags-label">Tag Index · 标签索引</p>
                {tagList.length ? (
                  <div className="pl-org-tag-list">
                    {tagList.map((tag) => (
                      <span className="pl-org-tag" key={tag.label}>
                        #{tag.label}
                        <span className="pl-org-tag-count">{value(tag.count)}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">暂无标签</p>
                )}
              </div>
            </div>
          </section>
        </div>

        <section aria-labelledby="recent-title" className="pl-overview-panel pl-recent-panel">
          <div className="pl-panel-head">
            <div>
              <h3 className="pl-panel-title" id="recent-title">
                最近更新
              </h3>
              <p className="pl-panel-desc">点击条目进入对应馆藏</p>
            </div>
            <span className="pl-panel-stat">
              共 <strong>{value(totals.total)}</strong> 条
            </span>
          </div>
          {loading && !entries.length ? (
            <SpinnerBlock label="正在载入馆藏…" />
          ) : loadError && !entries.length ? (
            <EmptyState description={loadError} icon={<TypeMark type="prompt" size={44} />} title="无法读取提示词库">
              <Button size="sm" variant="secondary" onPress={onRetry}>
                重试
              </Button>
            </EmptyState>
          ) : recent.length ? (
            <div className="pl-recent-list">
              {recent.map((entry, index) => (
                <button
                  key={entry.id}
                  className="pl-recent-row"
                  type="button"
                  onClick={() => onOpenEntry(entry)}
                >
                  <span className="pl-recent-index">{String(index + 1).padStart(2, "0")}</span>
                  <TypeMark size={30} type={entry.type} />
                  <span className="pl-recent-main">
                    <span className="pl-recent-title">{entry.title}</span>
                    <span className="pl-recent-meta">
                      {entry.tags.slice(0, 3).map((tag) => (
                        <span className="pl-recent-tag" key={tag}>
                          #{tag}
                        </span>
                      ))}
                      {entry.updated_at ? <span>{formatDate(entry.updated_at)}</span> : null}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              description="收下常用的提示词、Skill 与 MCP，随时复制取用。"
              icon={<TypeMark size={44} type="prompt" />}
              title="资料库还是空的"
            >
              <Button size="sm" onPress={onCreate}>
                新建条目
              </Button>
            </EmptyState>
          )}
        </section>
        </div>
      </div>
    </div>
  );
}
