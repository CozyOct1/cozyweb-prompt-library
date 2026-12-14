import { useMemo, useReducer, useRef } from "react";
import { Button, Card, Chip, Label, ScrollShadow, Separator, TextArea, TextField } from "@heroui/react";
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
import { CopyButton, EmptyState, TagPill, TypeChip, TypeMark } from "./ui.jsx";

function Thumb({ item, index, entry, onViewImage }) {
  const path = thumbnailPath(item);
  const [failed, setFailed] = useReducer(() => true, false);
  const model = item.model || "未标注模型";
  return (
    <figure className="group min-w-0">
      <button
        aria-label={`查看示例图 ${index + 1} 的大图，${model}`}
        className="image-thumb block aspect-[4/3] w-full"
        type="button"
        onClick={() => onViewImage(item, entry.title, index)}
      >
        {path && !failed ? (
          <img alt="" decoding="async" loading="lazy" src={path} onError={setFailed} />
        ) : (
          <span className="grid h-full place-items-center px-3 text-center text-xs text-muted">
            缩略图不可用，仍可查看大图
          </span>
        )}
        <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
          <span className="grid size-9 place-items-center rounded-full bg-black/40 backdrop-blur">
            <ExpandIcon size={16} />
          </span>
        </span>
      </button>
      <figcaption className="mt-1.5 truncate px-0.5 text-xs text-muted">{model}</figcaption>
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

  const updateVariable = (name, value) => {
    values.set(name, value);
    bump();
  };

  return (
    <div className="detail-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-4 p-4 pb-16 md:p-6">
        <Button className="md:hidden" size="sm" variant="ghost" onPress={onBack}>
          <ArrowLeftIcon size={16} />
          返回列表
        </Button>

        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <TypeChip type={entry.type} />
            {entry.pinned_at ? (
              <Chip color="accent" size="sm" variant="soft">
                <PinIcon filled size={12} />
                <Chip.Label>置顶</Chip.Label>
              </Chip>
            ) : null}
            <span className="ms-auto text-xs text-muted">
              {formatDate(entry.updated_at) ? `更新于 ${formatDate(entry.updated_at)}` : ""}
            </span>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="min-w-0 text-2xl font-semibold leading-tight tracking-tight md:text-[28px]">
              {entry.title}
            </h2>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant={entry.pinned_at ? "secondary" : "ghost"}
                onPress={() => onPin(entry)}
              >
                <PinIcon filled={Boolean(entry.pinned_at)} size={15} />
                {entry.pinned_at ? "取消置顶" : "置顶"}
              </Button>
              <Button size="sm" variant="ghost" onPress={() => onDuplicate(entry)}>
                <CopyIcon size={15} />
                副本
              </Button>
              <Button size="sm" variant="secondary" onPress={() => onEdit(entry)}>
                <EditIcon size={15} />
                编辑
              </Button>
            </div>
          </div>

          {entry.purpose ? (
            <p className="text-sm leading-6 text-muted">{entry.purpose}</p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            {entry.tags.map((tag) => {
              const active = tagFilters.has(tag.toLocaleLowerCase("zh-CN"));
              return (
                <Button
                  key={tag}
                  aria-pressed={active}
                  className="h-auto min-w-0 rounded-full px-1 py-0.5"
                  size="sm"
                  variant="ghost"
                  onPress={() => onToggleTag(tag)}
                >
                  <Chip color={active ? "accent" : "default"} size="sm" variant="soft">
                    <Chip.Label>#{tag}</Chip.Label>
                  </Chip>
                </Button>
              );
            })}
            {entry.tags.length ? (
              <Button size="sm" variant="ghost" onPress={() => onShowSummary(entry)}>
                <SparklesIcon size={14} />
                完整信息
              </Button>
            ) : null}
          </div>
        </header>

        <Separator />

        {names.length ? (
          <Card className="border border-separator/70 bg-surface/75">
            <Card.Header className="p-4 pb-2">
              <Card.Title className="flex items-center gap-2 text-sm font-semibold">
                <SparklesIcon size={15} />
                填入变量
              </Card.Title>
              <Card.Description className="mt-0.5 text-xs">
                未填写的变量在复制时保留原占位符。
              </Card.Description>
            </Card.Header>
            <Card.Content className="grid gap-3 p-4 pt-2 sm:grid-cols-2">
              {names.map((name) => (
                <TextField
                  key={name}
                  className="min-w-0"
                  value={values.get(name) ?? ""}
                  variant="secondary"
                  onChange={(value) => updateVariable(name, value)}
                >
                  <Label className="truncate text-xs">{name}</Label>
                  <TextArea aria-label={name} className="min-h-16" placeholder={`填写 {{${name}}}`} rows={2} spellCheck={false} />
                </TextField>
              ))}
            </Card.Content>
            <Card.Footer className="px-4 pb-4 pt-0">
              <p className="text-xs text-muted" aria-live="polite">
                {filledCount === names.length
                  ? "已填写全部变量。"
                  : `已填 ${filledCount} / ${names.length} 个变量。`}
              </p>
            </Card.Footer>
          </Card>
        ) : null}

        <Card className="border border-separator/70 bg-surface/75">
          <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-2 p-4 pb-2">
            <Card.Title className="text-sm font-semibold">{bodyLabel(entry.type)}</Card.Title>
            <div className="flex items-center gap-1.5">
              {names.length ? (
                <CopyButton
                  label="复制原文"
                  size="sm"
                  text={entry.body}
                  variant="ghost"
                  onCopied={() => notify?.("已复制原文")}
                  onManual={onManualCopy}
                />
              ) : null}
              <CopyButton
                label={names.length ? "复制内容" : "复制"}
                size="sm"
                text={filledBody(entry.body, values)}
                variant="primary"
                onCopied={() => notify?.("已复制内容")}
                onManual={onManualCopy}
              />
            </div>
          </Card.Header>
          <Card.Content className="p-4 pt-1">
            <ScrollShadow className="max-h-[52vh] rounded-xl bg-surface-secondary/60 p-4" size={60}>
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
          </Card.Content>
        </Card>

        {imagesCount ? (
          <section aria-labelledby="detail-image-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold" id="detail-image-heading">
                <ImageIcon size={15} />
                示例图片
              </h3>
              <span className="text-xs text-muted">{imagesCount} 张</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {images.map((item, index) => (
                <Thumb key={`${item.image_id}-${index}`} entry={entry} index={index} item={item} onViewImage={onViewImage} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export function DetailPlaceholder({ loading, loadError, hasEntries, type, onCreate, onExample, onRetry }) {
  if (loading) {
    return <EmptyState description="正在读取条目…" icon={<TypeMark type={type} />} title="正在载入提示词库" />;
  }
  if (loadError && !hasEntries) {
    return (
      <EmptyState description={loadError} icon={<TypeMark type="prompt" />} title="无法读取提示词库">
        <Button variant="secondary" onPress={onRetry}>
          重试
        </Button>
      </EmptyState>
    );
  }
  return (
    <EmptyState
      description={type === "prompt" ? "收下常用的提示词，方便随时复制。" : "收下常用的安装提示词，方便随时复制。"}
      icon={<TypeMark type={type} />}
      title={`还没有 ${types[type] || type} 条目`}
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button onPress={onCreate}>新建条目</Button>
        {type === "prompt" ? (
          <Button variant="secondary" onPress={onExample}>
            试用示例
          </Button>
        ) : null}
      </div>
    </EmptyState>
  );
}
