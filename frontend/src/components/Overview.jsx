import { Button, Card, Chip, ProgressBar, Spinner } from "@heroui/react";
import { GridIcon, McpIcon, PromptIcon, SkillIcon, SparklesIcon } from "../icons.jsx";
import { formatShortDate, normalized, types } from "../lib.js";
import { TypeChip } from "./ui.jsx";

const typeMeta = {
  prompt: { icon: PromptIcon, color: "accent" },
  skill: { icon: SkillIcon, color: "success" },
  mcp: { icon: McpIcon, color: "warning" },
};

function StatCard({ label, value, icon: Icon, type, onPress }) {
  const clickable = Boolean(onPress);
  return (
    <Card
      className={`stat-tile h-full border border-separator/70 bg-surface/75 ${
        clickable
          ? "cursor-pointer hover:border-accent/35 hover:bg-surface hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          : ""
      }`}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onPress}
      onKeyDown={(event) => {
        if (!clickable) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onPress();
        }
      }}
    >
      <Card.Content className="flex h-full flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] text-muted md:text-xs" translate={type ? "no" : undefined}>
            {label}
          </span>
          <span className="grid size-9 place-items-center rounded-xl bg-surface-secondary text-muted">
            <Icon size={18} />
          </span>
        </div>
        <strong className="text-3xl font-semibold tracking-tight tabular-nums">{value}</strong>
      </Card.Content>
    </Card>
  );
}

export default function Overview({ entries, loading, loadError, onSelectType, onRetry }) {
  const ready = entries.length > 0 || (!loading && !loadError);
  const totals = { total: entries.length, prompt: 0, skill: 0, mcp: 0 };
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index),
    count: 0,
  }));
  const daysByTime = new Map(days.map((day) => [day.date.getTime(), day]));
  const tags = new Set();
  let pinned = 0;
  let tagged = 0;

  for (const entry of entries) {
    totals[entry.type] += 1;
    if (entry.pinned_at) pinned += 1;
    if (entry.tags.length) tagged += 1;
    for (const tag of entry.tags) tags.add(normalized(tag));
    if (entry.updated_at) {
      const date = new Date(entry.updated_at);
      if (Number.isFinite(date.getTime())) {
        date.setHours(0, 0, 0, 0);
        const day = daysByTime.get(date.getTime());
        if (day) day.count += 1;
      }
    }
  }

  const value = (number) => (ready ? number.toLocaleString("zh-CN") : "—");
  const peak = Math.max(1, ...days.map((day) => day.count));
  const activeTags = [...tags].length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-muted">
              <SparklesIcon size={14} />
              CozyWeb
            </div>
            <h2 className="text-2xl font-semibold tracking-tight md:text-[28px]">总览</h2>
            <p className="mt-1 text-sm text-muted">看看资料库的规模、分布与最近更新。</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted" aria-live="polite">
            {loading ? (
              <>
                <Spinner color="current" size="sm" />
                正在载入统计…
              </>
            ) : loadError ? (
              <>
                <span className="text-danger">{loadError}</span>
                <Button size="sm" variant="secondary" onPress={onRetry}>
                  重试
                </Button>
              </>
            ) : (
              <Chip color="success" size="sm" variant="soft">
                <Chip.Label>已同步</Chip.Label>
              </Chip>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard icon={GridIcon} label="条目总数" value={value(totals.total)} />
          {Object.keys(types).map((type) => (
            <StatCard
              key={type}
              icon={typeMeta[type].icon}
              label={types[type]}
              type={type}
              value={value(totals[type])}
              onPress={() => onSelectType(type)}
            />
          ))}
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="border border-separator/70 bg-surface/75">
            <Card.Header className="flex flex-row items-center justify-between p-5 pb-2">
              <Card.Title className="text-sm font-semibold">条目分布</Card.Title>
              <Chip size="sm" variant="soft">
                <Chip.Label>{value(totals.total)} 条</Chip.Label>
              </Chip>
            </Card.Header>
            <Card.Content className="space-y-4 p-5 pt-2">
              {Object.keys(types).map((type) => {
                const Meta = typeMeta[type];
                const percent = Math.round((totals[type] * 100) / (totals.total || 1));
                const color = Meta.color;
                return (
                  <div key={type} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2">
                        <Meta.icon className="text-muted" size={15} />
                        <span translate="no">{types[type]}</span>
                      </span>
                      <span className="tabular-nums text-muted">
                        {value(totals[type])} <span className="text-[11px]">· {percent}%</span>
                      </span>
                    </div>
                    <ProgressBar aria-label={`${types[type]} 占比`} color={color} size="sm" value={percent}>
                      <ProgressBar.Track>
                        <ProgressBar.Fill />
                      </ProgressBar.Track>
                    </ProgressBar>
                  </div>
                );
              })}
            </Card.Content>
          </Card>

          <Card className="border border-separator/70 bg-surface/75">
            <Card.Header className="flex flex-row items-center justify-between p-5 pb-2">
              <div>
                <Card.Title className="text-sm font-semibold">近 7 天更新</Card.Title>
                <Card.Description className="mt-0.5 text-xs">按条目最后更新时间统计</Card.Description>
              </div>
              <Chip size="sm" variant="soft">
                <Chip.Label>{value(days.reduce((sum, day) => sum + day.count, 0))} 次</Chip.Label>
              </Chip>
            </Card.Header>
            <Card.Content className="space-y-2.5 p-5 pt-2">
              {days.map(({ date, count }, index) => (
                <div key={date.getTime()} className="grid grid-cols-[52px_minmax(0,1fr)_28px] items-center gap-3">
                  <span className={`text-xs tabular-nums ${index === days.length - 1 ? "font-semibold" : "text-muted"}`}>
                    {index === days.length - 1 ? "今天" : formatShortDate(date.toISOString())}
                  </span>
                  <ProgressBar aria-label={`${formatShortDate(date.toISOString())} 更新数`} color="accent" size="sm" value={(count * 100) / peak}>
                    <ProgressBar.Track>
                      <ProgressBar.Fill />
                    </ProgressBar.Track>
                  </ProgressBar>
                  <span className="text-right text-xs font-medium tabular-nums">{value(count)}</span>
                </div>
              ))}
            </Card.Content>
          </Card>
        </div>

        <Card className="border border-separator/70 bg-surface/75">
          <Card.Header className="p-5 pb-2">
            <Card.Title className="text-sm font-semibold">整理情况</Card.Title>
          </Card.Header>
          <Card.Content className="grid grid-cols-3 gap-4 p-5 pt-2">
            <div className="space-y-1">
              <dt className="text-xs text-muted">置顶条目</dt>
              <dd className="text-xl font-semibold tabular-nums">{value(pinned)}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted">已加标签</dt>
              <dd className="text-xl font-semibold tabular-nums">{value(tagged)}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted">标签种类</dt>
              <dd className="text-xl font-semibold tabular-nums">{value(activeTags)}</dd>
            </div>
          </Card.Content>
        </Card>
      </div>
    </div>
  );
}
