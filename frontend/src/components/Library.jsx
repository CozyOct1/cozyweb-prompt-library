import {
  Button,
  ListBox,
  SearchField,
  Select,
  Skeleton,
} from "@heroui/react";
import {
  CloseIcon,
  PinIcon,
  SearchIcon,
} from "../icons.jsx";
import { formatShortDate, types } from "../lib.js";
import { CopyButton, EmptyState, TypeMark } from "./ui.jsx";
import EntryDetail, { DetailPlaceholder } from "./EntryDetail.jsx";

function EntryRow({ entry, index, visible, selected, onOpenEntry, onManualCopy, notify }) {
  const pinned = Boolean(entry.pinned_at);
  return (
    <li className="pl-entry-item">
      <div className="pl-entry-row" data-selected={entry.id === selected}>
        <span aria-hidden="true" className="pl-row-index">
          {String(index + 1).padStart(2, "0")}
        </span>
        <button
          aria-current={entry.id === selected ? "true" : undefined}
          className="pl-row-main"
          data-entry-id={entry.id}
          type="button"
          onClick={() => onOpenEntry(entry.id)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            const next = visible[index + (event.key === "ArrowUp" ? -1 : 1)];
            if (!next) return;
            event.preventDefault();
            onOpenEntry(next.id, { focus: true });
          }}
        >
          <TypeMark size={30} type={entry.type} />
          <span className="pl-row-body">
            <span className="pl-row-title-line">
              <span className="pl-row-title">{entry.title}</span>
              {pinned ? (
                <PinIcon className="shrink-0 text-[var(--pl-accent-ink)]" filled size={12} />
              ) : null}
            </span>
            {entry.purpose ? <span className="pl-row-purpose">{entry.purpose}</span> : null}
            <span className="pl-row-meta">
              {entry.tags.slice(0, 2).map((tag) => (
                <span className="pl-row-tag" key={tag}>
                  #{tag}
                </span>
              ))}
              {entry.updated_at ? <span>{formatShortDate(entry.updated_at)}</span> : null}
            </span>
          </span>
        </button>
        <CopyButton
          ariaLabel={`复制：${entry.title}`}
          className="pl-row-copy"
          iconOnly
          label="复制"
          size="sm"
          text={entry.body}
          variant="ghost"
          onCopied={() => notify?.("已复制原文")}
          onManual={onManualCopy}
        />
      </div>
    </li>
  );
}

export default function Library({
  entries,
  type,
  categoryCount,
  visible,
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
  loading,
  loadError,
  onRetry,
  selectedEntry,
  selectedId,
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
  const pinnedCount = visible.filter((entry) => entry.pinned_at).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="pl-library-grid">
        <section
          aria-labelledby="scope-title"
          className={`pl-list-panel ${mobileDetail ? "pl-mobile-hidden" : ""}`}
        >
      <div className="pl-toolbar">
        <div className="pl-search" ref={searchRef}>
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

        <div className="pl-toolbar-controls">
          <Select
            aria-label="排序"
            className="pl-sort-select"
            value={sort}
            variant="secondary"
            onChange={(key) => onSort(String(key))}
          >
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
              className="pl-tag-select"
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
                      #{label}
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
              className="pl-filter-btn"
              size="sm"
              variant={pinOnly ? "secondary" : "ghost"}
              onPress={onTogglePinOnly}
            >
              <PinIcon filled={pinOnly} size={14} />
              置顶
              {pinnedCount ? <span className="pl-mono text-[11px] text-muted">{pinnedCount}</span> : null}
            </Button>
          ) : null}

          {filtersActive ? (
            <Button
              aria-label="清除筛选"
              className="pl-icon-btn"
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={onClearFilters}
            >
              <CloseIcon size={15} />
            </Button>
          ) : null}
        </div>
      </div>

          <div className="pl-list-head">
            <h2 className="pl-list-title" id="scope-title">
              {(types[type] || type) + " 条目"}
            </h2>
            <span aria-live="polite" className="pl-list-count">
              {loading
                ? "正在载入…"
                : visible.length === categoryCount
                  ? `共 ${visible.length} 条记录`
                  : `${visible.length} / ${categoryCount} 条记录`}
            </span>
            {selectedTags.length ? (
              <div className="pl-filter-tags">
                {selectedTags.map(([key, label]) => (
                  <button
                    key={key}
                    aria-label={`移除筛选标签「${label}」`}
                    className="pl-filter-chip"
                    type="button"
                    onClick={() => onToggleTag(key)}
                  >
                    #{label}
                    <CloseIcon size={10} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="pl-list-scroll">
            {loading && !visible.length ? (
              <div className="space-y-2 p-1">
                {[0, 1, 2, 3, 4].map((index) => (
                  <Skeleton key={index} className="h-[64px] w-full rounded-[4px]" />
                ))}
              </div>
            ) : loadError && !entries.length ? (
              <EmptyState description={loadError} icon={<TypeMark type={type} size={44} />} title="无法读取提示词库">
                <Button size="sm" variant="secondary" onPress={onRetry}>
                  重试
                </Button>
              </EmptyState>
            ) : visible.length ? (
              <ul className="pl-entry-list" id="entry-list">
                {visible.map((entry, index) => (
                  <EntryRow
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
                icon={<TypeMark size={44} type={type} />}
                title="资料库还是空的"
              >
                <Button size="sm" onPress={onCreate}>
                  新建条目
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                description="清除筛选或换个关键词。"
                icon={<SearchIcon size={24} />}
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
          className={`pl-detail ${mobileDetail ? "" : "pl-mobile-hidden"}`}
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
