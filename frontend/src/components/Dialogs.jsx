import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  Input,
  Kbd,
  Label,
  ListBox,
  Modal,
  Select,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { errorMessage, request } from "../api.js";
import {
  acceptedImages,
  formatDate,
  getTags,
  normalized,
  shortcutPrefix,
  types,
} from "../lib.js";
import { CloseIcon, MergeIcon, RestoreIcon, TrashIcon } from "../icons.jsx";
import { CopyButton, TypeChip } from "./ui.jsx";

function CloseButton({ label, onPress }) {
  return (
    <Button isIconOnly aria-label={label} size="sm" variant="ghost" onPress={onPress}>
      <CloseIcon size={18} />
    </Button>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel, destructive, onOpenChange, onCancel, onConfirm }) {
  return (
    <AlertDialog>
      <AlertDialog.Backdrop isOpen={open} onOpenChange={onOpenChange}>
        <AlertDialog.Container placement="center">
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status={destructive ? "danger" : "accent"} />
              <AlertDialog.Heading>{title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm text-muted">{message}</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button variant="tertiary" onPress={onCancel}>
                取消
              </Button>
              <Button variant={destructive ? "danger" : "primary"} onPress={onConfirm}>
                {confirmLabel || "确定"}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}

export function TrashDialog({ open, onClose, onChanged, requestConfirm, notify }) {
  const [entries, setEntries] = useState([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  const loadTrash = async () => {
    const current = ++generation.current;
    setStatus("正在加载…");
    try {
      const result = await request("/api/trash");
      if (generation.current !== current || !open) return;
      setEntries(result.entries);
      setStatus(result.entries.length ? "" : "回收站为空。");
    } catch (error) {
      if (generation.current === current && open) setStatus(errorMessage(error));
    }
  };

  useEffect(() => {
    if (open) loadTrash();
    else {
      setEntries([]);
      setStatus("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const changeEntry = async (entry, purge) => {
    if (busy) return;
    if (purge) {
      const confirmed = await requestConfirm({
        title: "永久删除条目？",
        message: `「${entry.title}」将被永久删除。`,
        confirmLabel: "永久删除",
        destructive: true,
      });
      if (!confirmed) return;
    }
    setBusy(true);
    setStatus(purge ? "正在删除…" : "正在恢复…");
    try {
      const path = `/api/trash/${encodeURIComponent(entry.id)}`;
      if (purge) await request(`${path}?revision=${entry.revision}`, { method: "DELETE" });
      else {
        await request(`${path}/restore`, { method: "POST", body: { revision: entry.revision } });
        await onChanged();
      }
      await loadTrash();
      notify?.(purge ? "已永久删除" : "已恢复条目");
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="md">
          <Modal.Dialog>
            <Modal.Header className="flex-row items-center justify-between gap-3">
              <div>
                <Modal.Heading>回收站</Modal.Heading>
                <p className="mt-0.5 text-xs text-muted">可恢复已删除的条目。</p>
              </div>
              <CloseButton label="关闭回收站" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="space-y-2">
              <p aria-live="polite" className="min-h-4 text-xs text-muted">
                {status}
              </p>
              {entries.length ? (
                <ul className="space-y-2">
                  {entries.map((entry) => (
                    <li
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator bg-surface-secondary/40 p-3"
                      key={entry.id}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{entry.title}</p>
                        <p className="text-xs text-muted">
                          {types[entry.type] || entry.type}
                          {formatDate(entry.deleted_at) ? ` · ${formatDate(entry.deleted_at)}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          isDisabled={busy}
                          size="sm"
                          variant="secondary"
                          onPress={() => changeEntry(entry, false)}
                        >
                          <RestoreIcon size={15} />
                          恢复
                        </Button>
                        <Button
                          isDisabled={busy}
                          size="sm"
                          variant="danger-soft"
                          onPress={() => changeEntry(entry, true)}
                        >
                          永久删除
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : !status || status === "回收站为空。" ? (
                <div className="grid place-items-center gap-2 py-10 text-center text-sm text-muted">
                  <TrashIcon size={22} />
                  回收站为空
                </div>
              ) : null}
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function TagsDialog({ entries, open, onClose, onRenamed, requestConfirm, notify }) {
  const tags = getTags(entries);
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSource(tags[0]?.[0] || "");
    setTarget("");
    setStatus(tags.length ? "" : "有条目使用标签后，即可在这里管理。");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const from = tags.find(([key]) => key === source)?.[1];
    const to = target.trim().replace(/^#/u, "").trim();
    if (!from || !to || from === to) {
      setStatus("请输入一个不同的标签名称。");
      return;
    }
    if (/[,，、\n]/u.test(to)) {
      setStatus("标签名称不能包含逗号、顿号或换行。");
      return;
    }
    const merging = tags.some(([key]) => key === normalized(to) && key !== normalized(from));
    if (
      merging &&
      !(await requestConfirm({
        title: "合并标签？",
        message: `带有「${from}」的条目将改用「${to}」。`,
        confirmLabel: "合并标签",
      }))
    ) {
      return;
    }
    setBusy(true);
    setStatus("正在更新标签…");
    try {
      const result = await request("/api/tags/rename", {
        method: "POST",
        body: { from_tag: from, to_tag: to },
      });
      await onRenamed();
      setTarget("");
      setStatus(`已更新 ${result.updated} 条记录。`);
      notify?.(`已更新 ${result.updated} 条记录`);
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog>
            <Modal.Header className="flex-row items-center justify-between gap-3">
              <div>
                <Modal.Heading>管理标签</Modal.Heading>
                <p className="mt-0.5 text-xs text-muted">输入一个已有标签可以合并。</p>
              </div>
              <CloseButton label="关闭标签管理" onPress={onClose} />
            </Modal.Header>
            <form onSubmit={submit}>
              <Modal.Body className="space-y-3">
                <Select
                  aria-label="当前标签"
                  className="w-full"
                  isDisabled={busy || !tags.length}
                  placeholder="选择标签"
                  value={source || null}
                  variant="secondary"
                  onChange={(key) => setSource(String(key))}
                >
                  <Label>当前标签</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {tags.map(([key, label]) => (
                        <ListBox.Item id={key} key={key} textValue={label}>
                          {label}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
                <TextField
                  className="w-full"
                  isDisabled={busy || !tags.length}
                  isRequired
                  value={target}
                  variant="secondary"
                  onChange={setTarget}
                >
                  <Label>新名称</Label>
                  <Input maxLength={40} placeholder="输入新的标签名称" />
                  <Description>最多 40 个字符，不能包含逗号、顿号或换行。</Description>
                </TextField>
                <p aria-live="polite" className="min-h-4 text-xs text-muted">
                  {status}
                </p>
              </Modal.Body>
              <Modal.Footer>
                <Button isDisabled={busy || !tags.length} isPending={busy} type="submit">
                  <MergeIcon size={15} />
                  更新标签
                </Button>
              </Modal.Footer>
            </form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function ShortcutsDialog({ open, onClose }) {
  const modifier = shortcutPrefix() === "⌘" ? "command" : "ctrl";
  const shortcut = (key) => (
    <Kbd>
      <Kbd.Abbr keyValue={modifier} />
      <Kbd.Content>{key}</Kbd.Content>
    </Kbd>
  );
  const rows = [
    ["跳到搜索框", shortcut("K")],
    ["打开第一条搜索结果", <Kbd key="enter"><Kbd.Content>Enter</Kbd.Content></Kbd>],
    ["在列表中移动", <span className="flex gap-1" key="arrows"><Kbd><Kbd.Content>↑</Kbd.Content></Kbd><Kbd><Kbd.Content>↓</Kbd.Content></Kbd></span>],
    ["保存正在编辑的条目", <span key="s">{shortcut("S")}</span>],
    ["关闭弹窗或清除搜索词", <Kbd key="esc"><Kbd.Content>Esc</Kbd.Content></Kbd>],
  ];
  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog>
            <Modal.Header className="flex-row items-center justify-between gap-3">
              <Modal.Heading>键盘快捷键</Modal.Heading>
              <CloseButton label="关闭键盘快捷键" onPress={onClose} />
            </Modal.Header>
            <Modal.Body>
              <dl className="divide-y divide-separator">
                {rows.map(([label, keys]) => (
                  <div className="flex items-center justify-between gap-3 py-2.5" key={label}>
                    <dt className="text-sm">{label}</dt>
                    <dd>{keys}</dd>
                  </div>
                ))}
              </dl>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function ExampleDialog({ open, onClose, onManualCopy, notify }) {
  const [subject, setSubject] = useState("一间书店");
  const preview =
    "请用三句话介绍" +
    (subject.trim() || "{{主题}}") +
    "。\n\n第一句说明它是什么，第二句写一个具体细节，第三句邀请读者进一步了解。";
  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="md">
          <Modal.Dialog>
            <Modal.Header className="flex-row items-center justify-between gap-3">
              <div>
                <Modal.Heading>示例模板</Modal.Heading>
                <p className="mt-0.5 text-xs text-muted">填入一个主题，预览再复制。</p>
              </div>
              <CloseButton label="关闭示例" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="space-y-3">
              <TextField className="w-full" value={subject} variant="secondary" onChange={setSubject}>
                <Label>主题</Label>
                <Input autoComplete="off" />
              </TextField>
              <pre className="prompt-body rounded-xl bg-surface-secondary/60 p-4 text-sm" tabIndex={0}>
                {preview}
              </pre>
            </Modal.Body>
            <Modal.Footer>
              <CopyButton
                label="复制示例"
                size="md"
                text={preview}
                variant="primary"
                onCopied={() => notify?.("已复制示例")}
                onManual={onManualCopy}
              />
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function SummaryDialog({ entry, open, onClose, onToggleTag }) {
  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog>{entry ? (
            <>
              <Modal.Header className="flex-row items-start justify-between gap-3">
                <div className="min-w-0">
                  <Modal.Heading className="truncate">{entry.title}</Modal.Heading>
                  <div className="mt-1.5 flex items-center gap-2">
                    <TypeChip type={entry.type} />
                    {entry.updated_at ? (
                      <span className="text-xs text-muted">更新于 {formatDate(entry.updated_at)}</span>
                    ) : null}
                  </div>
                </div>
                <CloseButton label="关闭条目信息" onPress={onClose} />
              </Modal.Header>
              <Modal.Body className="space-y-3">
                {entry.purpose ? <p className="text-sm leading-6 text-muted">{entry.purpose}</p> : null}
                {entry.tags.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {entry.tags.map((tag) => (
                      <Button
                        className="h-auto rounded-full px-0.5 py-0"
                        key={tag}
                        size="sm"
                        variant="ghost"
                        onPress={() => {
                          onToggleTag(tag);
                          onClose();
                        }}
                      >
                        <Chip size="sm" variant="soft">
                          <Chip.Label>#{tag}</Chip.Label>
                        </Chip>
                      </Button>
                    ))}
                  </div>
                ) : null}
                {entry.images?.length ? (
                  <div className="rounded-lg bg-surface-secondary/60 p-3 text-xs text-muted">
                    示例图片：{entry.images.map((image) => image.model || "未标注模型").join("、")}
                  </div>
                ) : null}
              </Modal.Body>
            </>
          ) : null}</Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function ImageViewer({ viewer, onClose }) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const objectUrl = useRef("");

  useEffect(() => {
    if (!viewer) {
      setUrl("");
      setStatus("");
      return;
    }
    let active = true;
    const controller = new AbortController();
    setUrl("");
    setStatus("正在载入大图…");
    request(viewer.item.image_url, { signal: controller.signal }, "response")
      .then((response) => response.blob())
      .then((blob) => {
        if (!active) return;
        if (!acceptedImages.has(blob.type)) throw new Error("Unexpected image response");
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = URL.createObjectURL(blob);
        setUrl(objectUrl.current);
        setStatus("");
      })
      .catch(() => {
        if (active) setStatus("大图未能载入。请关闭后重新打开。");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [viewer]);

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );

  const model = viewer?.item.model || "未标注模型";
  const label = viewer?.item.label || "示例大图";
  return (
    <Modal>
      <Modal.Backdrop isOpen={Boolean(viewer)} variant="blur" onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="cover">
          <Modal.Dialog className="sm:max-w-5xl">
            <Modal.Header className="flex-row items-center justify-between gap-3">
              <div className="min-w-0">
                <Modal.Heading className="truncate">
                  {label} {(viewer?.index ?? 0) + 1}
                </Modal.Heading>
                <p className="truncate text-xs text-muted">{model}</p>
              </div>
              <CloseButton label="关闭大图" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="min-h-[40vh] items-center justify-center">
              <p aria-live="polite" className="flex items-center gap-2 text-sm text-muted">
                {status ? (
                  <>
                    {url ? null : <Spinner color="current" size="sm" />}
                    {status}
                  </>
                ) : null}
              </p>
              {url ? (
                <img
                  alt={`${viewer?.title || "条目"}的${label}`}
                  className="max-h-[72vh] w-auto max-w-full rounded-xl object-contain"
                  src={url}
                />
              ) : null}
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function ManualCopyDialog({ text, open, onClose }) {
  const areaRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      areaRef.current?.focus();
      areaRef.current?.select();
    }, 50);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog>
            <Modal.Header className="flex-row items-center justify-between gap-3">
              <Modal.Heading>手动复制</Modal.Heading>
              <CloseButton label="关闭复制" onPress={onClose} />
            </Modal.Header>
            <Modal.Body>
              <TextField className="w-full" isReadOnly value={text} variant="secondary">
                <Label>浏览器无法自动复制，请复制以下选中的内容。</Label>
                <TextArea className="prompt-body" ref={areaRef} rows={8} spellCheck={false} />
              </TextField>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
