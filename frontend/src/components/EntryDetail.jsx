import { useMemo, useReducer, useRef } from "react";
import { Button, Label, ScrollShadow, TextArea, TextField } from "@heroui/react";
import {
  ArrowLeftIcon,
  CopyIcon,
  EditIcon,
  ExpandIcon,
  ImageIcon,
  PinIcon,
  SparklesIcon,
} from "../icons.jsx";
import {
  bodyLabel,
  bodyParts,
  entryImages,
  filledBody,
  formatDate,
  thumbnailPath,
  types,
  variableNames,
} from "../lib.js";
import { CopyButton, EmptyState, TypeChip, TypeMark } from "./ui.jsx";

function SampleThumb({ item, index, entry, onViewImage, moreCount }) {
  const path = thumbnailPath(item);
  const [failed, onFail] = useReducer(() => true, false);
  const model = item.model || "未标注模型";
  return (
    <button
      aria-label={`查看示例图 ${index + 1} 的大图，${model}`}
      className="pl-sample-thumb"
      type="button"
      onClick={() => onViewImage(item, entry.title, index)}
    >
      {path && !failed ? (
        <img alt="" decoding="async" loading="lazy" src={path} onError={onFail} />
      ) : (
        <span aria-hidden="true" className="pl-sample-fallback">
          <ImageIcon size={15} />
        </span>
      )}
      {moreCount ? <span className="pl-sample-more">+{moreCount}</span> : null}
    </button>
  );
}

function Thumb({ item, index, entry, onViewImage }) {
  const path = thumbnailPath(item);
  const [failed, onFail] = useReducer(() => true, false);
  const model = item.model || "未标注模型";
  return (
    <figure className="pl-thumb">
      <button
        aria-label={`查看示例图 ${index + 1} 的大图，${model}`}
        className="pl-thumb-btn"
        type="button"
        onClick={() => onViewImage(item, entry.title, index)}
      >
        {path && !failed ? (
          <img alt="" decoding="async" loading="lazy" src={path} onError={onFail} />
        ) : (
          <span className="grid h-full place-items-center px-3 text-center text-xs text-muted">
            缩略图不可用，仍可查看大图
          </span>
        )}
        <span aria-hidden="true" className="pl-thumb-veil">
          <span>
            <ExpandIcon size={15} />
          </span>
        </span>
      </button>
      <figcaption className="pl-thumb-caption">{model}</figcaption>
    </figure>
  );
}

export default function EntryDetail({
  entry,
  tagFilters,
  onToggleTag,
  onPin,
  onDuplicate,
  onEdit,
  onBack,
  onViewImage,
  onManualCopy,
  onShowSummary,
  notify,
}) {
  const valuesByEntry = useRef(new Map());
  const [, bump] = useReducer((value) => value + 1, 0);
  const values = useMemo(() => {
    if (!valuesByEntry.current.has(entry.id)) valuesByEntry.current.set(entry.id, new Map());
    return valuesByEntry.current.get(entry.id);
  }, [entry.id]);

  const names = useMemo(() => variableNames(entry.body), [entry.body]);
  const images = entry.type === "prompt" && entry.text_to_image ? entryImages(entry) : [];
  const imagesCount = images.length;
  const filledCount = names.filter((name) => (values.get(name) ?? "") !== "").length;
  const copyLabel = names.length ? "复制内容" : "复制";

  const updateVariable = (name, value) => {
    values.set(name, value);
    bump();
  };

  return (
    <div key={entry.id} className="pl-detail-inner pl-sheet-enter">
      <Button className="pl-back-btn" size="sm" variant="ghost" onPress={onBack}>
        <ArrowLeftIcon size={15} />
        返回列表
      </Button>

      <header className="flex flex-col gap-3.5">
        <div className="pl-detail-topline">
          <TypeChip type={entry.type} />
          {entry.pinned_at ? (
            <span className="pl-pin-badge">
              <PinIcon filled size={11} />
              置顶
            </span>
          ) : null}
          <span className="pl-updated">
            {formatDate(entry.updated_at) ? `更新于 ${formatDate(entry.updated_at)}` : ""}
          </span>
        </div>

        <div className="pl-detail-head">
          <h2 className="pl-detail-title">{entry.title}</h2>
          <div className="pl-detail-actions">
            <CopyButton
              className="pl-copy-main"
              label={copyLabel}
              size="md"
              text={filledBody(entry.body, values)}
              variant="primary"
              onCopied={() => notify?.("已复制内容")}
              onManual={onManualCopy}
            />
            <Button className="pl-detail-btn" size="sm" variant="secondary" onPress={() => onEdit(entry)}>
              <EditIcon size={15} />
              编辑
            </Button>
            <Button className="pl-detail-btn" size="sm" variant="ghost" onPress={() => onPin(entry)}>
              <PinIcon filled={Boolean(entry.pinned_at)} size={15} />
              {entry.pinned_at ? "取消置顶" : "置顶"}
            </Button>
            <Button className="pl-detail-btn" size="sm" variant="ghost" onPress={() => onDuplicate(entry)}>
              <CopyIcon size={15} />
              副本
            </Button>
          </div>
        </div>

        {entry.purpose ? <p className="pl-detail-purpose">{entry.purpose}</p> : null}

        <div className="pl-tag-row">
          {entry.tags.map((tag) => {
            const active = tagFilters.has(tag.toLocaleLowerCase("zh-CN"));
            return (
              <button
                key={tag}
                aria-pressed={active}
                className="pl-tag"
                type="button"
                onClick={() => onToggleTag(tag)}
              >
                #{tag}
              </button>
            );
          })}
          {entry.tags.length ? (
            <Button className="pl-text-btn" size="sm" variant="ghost" onPress={() => onShowSummary(entry)}>
              <SparklesIcon size={13} />
              完整信息
            </Button>
          ) : null}
        </div>

        {imagesCount ? (
          <div aria-label="示例图预览" className="pl-sample-strip">
            <div className="pl-sample-strip-head">
              <span className="pl-eyebrow">Samples · 示例图</span>
              <span className="pl-sample-strip-count">{imagesCount} 张</span>
            </div>
            <div className="pl-sample-strip-track">
              {images.slice(0, 5).map((item, index) => (
                <SampleThumb
                  key={`${item.image_id}-${index}`}
                  entry={entry}
                  index={index}
                  item={item}
                  moreCount={index === 4 && imagesCount > 5 ? imagesCount - 5 : 0}
                  onViewImage={onViewImage}
                />
              ))}
            </div>
          </div>
        ) : null}
      </header>

      <hr className="pl-hr" />

      {names.length ? (
        <section aria-label="填入变量" className="pl-vars">
          <div className="pl-vars-head">
            <h3 className="pl-vars-title">
              <SparklesIcon size={15} />
              填入变量
            </h3>
            <span className="pl-vars-count" data-complete={filledCount === names.length}>
              {filledCount} / {names.length}
            </span>
          </div>
          <p className="pl-vars-desc">未填写的变量在复制时保留原占位符。</p>
          <div className="pl-vars-grid">
            {names.map((name) => (
              <TextField
                key={name}
                className="min-w-0"
                value={values.get(name) ?? ""}
                variant="secondary"
                onChange={(value) => updateVariable(name, value)}
              >
                <Label className="pl-var-label">
                  <span className="pl-var-brace">{"{{"}</span>
                  {name}
                  <span className="pl-var-brace">{"}}"}</span>
                </Label>
                <TextArea
                  aria-label={name}
                  className="pl-var-input min-h-16"
                  placeholder={`填写 {{${name}}}`}
                  rows={2}
                  spellCheck={false}
                />
              </TextField>
            ))}
          </div>
          <p className="pl-vars-foot" aria-live="polite">
            {filledCount === names.length
              ? "已填写全部变量。"
              : `已填 ${filledCount} / ${names.length} 个变量。`}
          </p>
        </section>
      ) : null}

      <section aria-label={bodyLabel(entry.type)} className="pl-prompt">
        <div className="pl-prompt-head">
          <div className="pl-prompt-meta">
            <span className="pl-eyebrow">{entry.type.toUpperCase()}</span>
            <span className="pl-prompt-kind">{bodyLabel(entry.type)}</span>
            <span className="pl-prompt-len">{entry.body.length.toLocaleString("zh-CN")} 字符</span>
          </div>
          <div className="flex items-center gap-1.5">
            {names.length ? (
              <CopyButton
                className="pl-detail-btn"
                label="复制原文"
                size="sm"
                text={entry.body}
                variant="ghost"
                onCopied={() => notify?.("已复制原文")}
                onManual={onManualCopy}
              />
            ) : null}
          </div>
        </div>
        <ScrollShadow className="pl-prompt-scroll" size={46}>
          <pre className="prompt-body" tabIndex={0}>
            {bodyParts(entry.body, values).map((part, index) =>
              part.variable ? (
                <span key={index} className="preview-variable">
                  {part.text}
                </span>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          </pre>
        </ScrollShadow>
      </section>

      {imagesCount ? (
        <section aria-labelledby="detail-image-heading" className="pl-gallery">
          <div className="pl-gallery-head">
            <h3 className="pl-gallery-title" id="detail-image-heading">
              <ImageIcon size={15} />
              示例图片
            </h3>
            <span className="pl-gallery-count">{imagesCount} 张</span>
          </div>
          <div className="pl-gallery-grid">
            {images.map((item, index) => (
              <Thumb
                key={`${item.image_id}-${index}`}
                entry={entry}
                index={index}
                item={item}
                onViewImage={onViewImage}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function DetailPlaceholder({ loading, loadError, hasEntries, type, onCreate, onExample, onRetry }) {
  if (loading) {
    return (
      <EmptyState
        description="正在读取条目…"
        icon={<TypeMark size={48} type={type} />}
        title="正在载入提示词库"
      />
    );
  }
  if (loadError && !hasEntries) {
    return (
      <EmptyState
        description={loadError}
        icon={<TypeMark size={48} type="prompt" />}
        title="无法读取提示词库"
      >
        <Button variant="secondary" onPress={onRetry}>
          重试
        </Button>
      </EmptyState>
    );
  }
  return (
    <EmptyState
      description={type === "prompt" ? "收下常用的提示词，方便随时复制。" : "收下常用的安装提示词，方便随时复制。"}
      icon={<TypeMark size={48} type={type} />}
      title={`还没有 ${types[type] || type} 条目`}
    >
      <Button onPress={onCreate}>新建条目</Button>
      {type === "prompt" ? (
        <Button variant="secondary" onPress={onExample}>
          试用示例
        </Button>
      ) : null}
    </EmptyState>
  );
}
