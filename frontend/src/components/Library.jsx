import {
  Button,
  Chip,
  ListBox,
  SearchField,
  Select,
  Skeleton,
} from "@heroui/react";
import {
  CloseIcon,
  PinIcon,
  SearchIcon,
  TagIcon,
} from "../icons.jsx";
import { formatShortDate, types } from "../lib.js";
import { CopyButton, EmptyState, TypeMark } from "./ui.jsx";
import EntryDetail, { DetailPlaceholder } from "./EntryDetail.jsx";

function StatRow({ entry, index, visible, selected, onOpenEntry, onManualCopy, notify }) {
  const pinned = Boolean(entry.pinned_at);
  return (
    <li>
      <div className="list-row" data-selected={entry.id === selected}>
        <Button
          aria-current={entry.id === selected ? "true" : undefined}
          className="h-auto min-w-0 justify-start rounded-[var(--radius)] px-3 py-2.5 text-left"
          data-entry-id={entry.id}
          fullWidth
          variant="ghost"
          onPress={() => onOpenEntry(entry.id)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            const next = visible[index + (event.key === "ArrowUp" ? -1 : 1)];
            if (!next) return;
            event.preventDefault();
            onOpenEntry(next.id, { focus: true });
          }}
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <TypeMark size={34} type={entry.type} />
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium text-foreground">{entry.title}</span>
                {pinned ? <PinIcon className="shrink-0 text-accent" filled size={13} /> : null}
              </span>
              {entry.purpose ? (
                <span className="block truncate text-xs text-muted">{entry.purpose}</span>
              ) : null}
              <span className="block text-[11px] text-muted">{formatShortDate(entry.updated_at)}</span>
            </span>
          </span>
        </Button>
        <div className="flex items-center pe-1.5">
          <CopyButton
            ariaLabel={`复制：${entry.title}`}
            className="rounded-lg"
            iconOnly
            label="复制"
            size="sm"
            text={entry.body}
            variant="ghost"
            onCopied={() => notify?.("已复制原文")}
            onManual={onManualCopy}
          />
        </div>
      </div>
    </li>
  );
}

export default function Library({
  entries,
  type,
  categoryCount,
  visible,
  matches,
  tags,
  tagFilters,
  search,
  onSearch,
  searchRef,
  sort,
  onSort,
  pinOnly,
  onTogglePinOnly,
  onToggleTag,
  onClearFilters,
  onClearSearch,
  loading,
  loadError,
  onRetry,
  selectedEntry,
  selectedId,
  isMobile,
  mobileDetail,
  onOpenEntry,
  onBack,
  onEdit,
  onPin,
  onDuplicate,
  onViewImage,
  onManualCopy,
  onShowSummary,
  onShowExample,
  onCreate,
  onSearchKeyDown,
  notify,
}) {
  const hasPinned = entries.some((entry) => entry.pinned_at);
  const filtersActive = Boolean(search) || tagFilters.size > 0 || pinOnly;
  const availableTags = tags.filter(([key]) => !tagFilters.has(key));
  const selectedTags = tags.filter(([key]) => tagFilters.has(key));
  const emptyLibrary = !loading && !loadError && categoryCount === 0 && !search.trim() && !tagFilters.size;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={`${mobileDetail ? "hidden md:flex" : "flex"} flex-wrap items-center gap-2 border-b border-separator bg-background/55 px-3 py-2.5 md:px-4`}>
        <div className="min-w-[170px] max-w-sm flex-1" ref={searchRef}>
          <SearchField aria-label="搜索条目" value={search} variant="secondary" onChange={onSearch}>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                aria-keyshortcuts="Meta+K Control+K"
                placeholder="搜索条目、标签或模型"
                onKeyDown={onSearchKeyDown}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
        </div>

        <div className="flex items-center gap-1.5">
          <Select aria-label="排序" className="w-[136px]" value={sort} variant="secondary" onChange={(key) => onSort(String(key))}>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="recent" textValue="最近更新">
                  最近更新
                  <ListBox.ItemIndicator />
                </ListBox.Item>
                <ListBox.Item id="oldest" textValue="最早更新">
                  最早更新
                  <ListBox.ItemIndicator />
                </ListBox.Item>
                <ListBox.Item id="title" textValue="按标题">
                  按标题
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>

          {tags.length ? (
            <Select
              aria-label="按标签筛选"
              className="w-[132px]"
              isDisabled={!availableTags.length}
              placeholder="添加标签"
              value={null}
              variant="secondary"
              onChange={(key) => key && onToggleTag(String(key))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {availableTags.map(([key, label]) => (
                    <ListBox.Item id={key} key={key} textValue={label}>
                      <TagIcon size={14} />
                      {label}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : null}

          {hasPinned || pinOnly ? (
            <Button
              aria-pressed={pinOnly}
              size="sm"
              variant={pinOnly ? "secondary" : "ghost"}
              onPress={onTogglePinOnly}
            >
              <PinIcon filled={pinOnly} size={15} />
              置顶
              {matches.filter((entry) => entry.pinned_at).length ? (
                <span className="text-[11px] tabular-nums text-muted">
                  {matches.filter((entry) => entry.pinned_at).length}
                </span>
              ) : null}
            </Button>
          ) : null}

          {filtersActive ? (
            <Button aria-label="清除筛选" isIconOnly size="sm" variant="ghost" onPress={onClearFilters}>
              <CloseIcon size={15} />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
        <section
          aria-labelledby="scope-title"
          className={`${mobileDetail ? "hidden" : "flex"} min-h-0 flex-col border-r border-separator bg-surface/25 md:flex`}
        >
          <div className="shrink-0 space-y-2 border-b border-separator/70 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold" id="scope-title">
                {(types[type] || type) + " 条目"}
              </h2>
              <span className="text-[11px] text-muted" aria-live="polite">
                {loading ? "正在载入…" : visible.length === categoryCount ? `共 ${visible.length} 条记录` : `${visible.length} / ${categoryCount} 条记录`}
              </span>
            </div>
            {selectedTags.length ? (
              <div className="flex flex-wrap items-center gap-1">
                {selectedTags.map(([key, label]) => (
                  <Button
                    key={key}
                    aria-label={`移除筛选标签「${label}」`}
                    className="h-auto rounded-full px-0.5 py-0"
                    size="sm"
                    variant="ghost"
                    onPress={() => onToggleTag(key)}
                  >
                    <Chip color="accent" size="sm" variant="soft">
                      <Chip.Label>{label}</Chip.Label>
                      <CloseIcon size={11} />
                    </Chip>
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {loading && !visible.length ? (
              <div className="space-y-2 p-1">
                {[0, 1, 2, 3, 4].map((index) => (
                  <Skeleton key={index} className="h-[62px] w-full rounded-[var(--radius)]" />
                ))}
              </div>
            ) : loadError && !entries.length ? (
              <EmptyState description={loadError} title="无法读取提示词库">
                <Button size="sm" variant="secondary" onPress={onRetry}>
                  重试
                </Button>
              </EmptyState>
            ) : visible.length ? (
              <ul className="space-y-0.5" id="entry-list">
                {visible.map((entry, index) => (
                  <StatRow
                    key={entry.id}
                    entry={entry}
                    index={index}
                    notify={notify}
                    selected={entry.id === selectedId}
                    visible={visible}
                    onManualCopy={onManualCopy}
                    onOpenEntry={onOpenEntry}
                  />
                ))}
              </ul>
            ) : emptyLibrary ? (
              <EmptyState
                description={entries[0] ? "建立第一条记录，随时复制取用。" : "先从新建一个条目开始。"}
                icon={<TypeMark type={type} />}
                title="资料库还是空的"
              >
                <Button size="sm" onPress={onCreate}>
                  新建条目
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                description="清除筛选或换个关键词。"
                icon={<SearchIcon size={22} />}
                title="没有匹配的条目"
              >
                <Button size="sm" variant="secondary" onPress={onClearFilters}>
                  清除筛选
                </Button>
              </EmptyState>
            )}
          </div>
        </section>

        <section
          aria-label="条目详情"
          className={`${mobileDetail ? "flex" : "hidden"} min-h-0 flex-col md:flex`}
        >
          {selectedEntry ? (
            <EntryDetail
              entry={selectedEntry}
              notify={notify}
              onBack={onBack}
              onDuplicate={onDuplicate}
              onEdit={onEdit}
              onManualCopy={onManualCopy}
              onPin={onPin}
              onShowSummary={onShowSummary}
              onToggleTag={onToggleTag}
              onViewImage={onViewImage}
              tagFilters={tagFilters}
            />
          ) : (
            <DetailPlaceholder
              hasEntries={entries.length > 0}
              loadError={loadError}
              loading={loading && !entries.length}
              type={type}
              onCreate={onCreate}
              onExample={onShowExample}
              onRetry={onRetry}
            />
          )}
        </section>
      </div>
    </div>
  );
}
