import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  Button,
  Description,
  Input,
  Kbd,
  Label,
  Modal,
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
import {
  CloseIcon,
  KeyboardIcon,
  MergeIcon,
  RefreshIcon,
  RestoreIcon,
  SignOutIcon,
  TagIcon,
  TrashIcon,
} from "../icons.jsx";
import { CopyButton, SpinnerBlock, TypeChip, TypeMark } from "./ui.jsx";

function CloseButton({ label, onPress }) {
  return (
    <Button
      isIconOnly
      aria-label={label}
      className="pl-dialog-close"
      size="sm"
      variant="ghost"
      onPress={onPress}
    >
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
              <p className="pl-dialog-message">{message}</p>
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

export function ManageDialog({ open, onClose, onAction }) {
  const actions = [
    { id: "tags", label: "管理标签", desc: "重命名或合并已有标签", icon: TagIcon },
    { id: "trash", label: "回收站", desc: "恢复或永久删除已删除条目", icon: TrashIcon },
    { id: "refresh", label: "刷新列表", desc: "重新读取服务器上的最新条目", icon: RefreshIcon },
    { id: "shortcuts", label: "键盘快捷键", desc: "查看搜索、切换与保存快捷键", icon: KeyboardIcon },
  ];
  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
        <Modal.Container placement="center" size="sm">
          <Modal.Dialog>
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div>
                <Modal.Heading>资料库管理</Modal.Heading>
                <p className="pl-dialog-desc">整理标签、回收站与界面设置。</p>
              </div>
              <CloseButton label="关闭资料库管理" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="pl-dialog-body">
              <div className="pl-manage-list">
                {actions.map(({ id, label, desc, icon: Icon }) => (
                  <button
                    key={id}
                    className="pl-manage-row"
                    type="button"
                    onClick={() => onAction(id)}
                  >
                    <span className="pl-manage-icon">
                      <Icon size={17} />
                    </span>
                    <span className="pl-manage-text">
                      <strong>{label}</strong>
                      <span>{desc}</span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="pl-dialog-divider" />
              <button
                className="pl-manage-row pl-manage-row--danger"
                type="button"
                onClick={() => onAction("signout")}
              >
                <span className="pl-manage-icon">
                  <SignOutIcon size={17} />
                </span>
                <span className="pl-manage-text">
                  <strong>退出登录</strong>
                  <span>结束当前会话，返回登录页</span>
                </span>
              </button>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function TrashDialog({ open, onClose, onChanged, requestConfirm, notify }) {
  const [entries, setEntries] = useState([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  const loadTrash = async () => {
    const current = ++generation.current;
    setLoading(true);
    try {
      const result = await request("/api/trash");
      if (generation.current !== current || !open) return;
      setEntries(result.entries);
      setStatus("");
    } catch (error) {
      if (generation.current === current && open) setStatus(errorMessage(error));
    } finally {
      if (generation.current === current && open) setLoading(false);
    }
  };

  useEffect(() => {
    if (open) loadTrash();
    else {
      generation.current += 1;
      setEntries([]);
      setStatus("");
      setLoading(false);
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
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div>
                <Modal.Heading>回收站</Modal.Heading>
                <p className="pl-dialog-desc">恢复误删条目，或永久清除。</p>
              </div>
              <CloseButton label="关闭回收站" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="pl-dialog-body">
              {status ? (
                <p aria-live="polite" className="pl-dialog-status">
                  {status}
                </p>
              ) : null}
              {loading && !entries.length ? (
                <SpinnerBlock label="正在读取回收站…" />
              ) : entries.length ? (
                <ul className="pl-dialog-list">
                  {entries.map((entry) => (
                    <li className="pl-dialog-row" key={entry.id}>
                      <div className="pl-dialog-row-main">
                        <TypeMark size={30} type={entry.type} />
                        <div className="min-w-0">
                          <p className="pl-dialog-row-title">{entry.title}</p>
                          <p className="pl-dialog-row-meta">
                            <span translate="no">{types[entry.type] || entry.type}</span>
                            {formatDate(entry.deleted_at) ? (
                              <span>删除于 {formatDate(entry.deleted_at)}</span>
                            ) : null}
                          </p>
                        </div>
                      </div>
                      <div className="pl-dialog-row-actions">
                        <Button
                          isDisabled={busy}
                          size="sm"
                          variant="secondary"
                          onPress={() => changeEntry(entry, false)}
                        >
                          <RestoreIcon size={14} />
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
              ) : !status ? (
                <div className="pl-dialog-empty">
                  <span className="pl-dialog-empty-icon">
                    <TrashIcon size={22} />
                  </span>
                  <p className="pl-dialog-empty-title">回收站为空</p>
                  <p className="pl-dialog-empty-desc">删除的条目会先放在这里，可随时恢复。</p>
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
    setStatus("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!tags.length) {
      if (source) setSource("");
      return;
    }
    if (!tags.some(([key]) => key === source)) setSource(tags[0][0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entries, source]);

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
      setSource(normalized(to));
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
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div>
                <Modal.Heading>管理标签</Modal.Heading>
                <p className="pl-dialog-desc">选择一个已有标签，重命名或合并为新名称。</p>
              </div>
              <CloseButton label="关闭标签管理" onPress={onClose} />
            </Modal.Header>
            {tags.length ? (
              <form onSubmit={submit}>
                <Modal.Body className="pl-dialog-body">
                  <div>
                    <p className="pl-eyebrow" id="tag-picker-label">
                      Current Tag · 当前标签
                    </p>
                    <div
                      aria-labelledby="tag-picker-label"
                      className="pl-tag-picker"
                      role="radiogroup"
                    >
                      {tags.map(([key, label]) => (
                        <button
                          key={key}
                          aria-checked={source === key}
                          className="pl-tag pl-tag--picker"
                          disabled={busy}
                          role="radio"
                          type="button"
                          onClick={() => setSource(key)}
                        >
                          #{label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <TextField
                    className="w-full"
                    isDisabled={busy}
                    isRequired
                    value={target}
                    variant="secondary"
                    onChange={(value) => {
                      setTarget(value);
                      setStatus("");
                    }}
                  >
                    <Label>新名称</Label>
                    <Input maxLength={40} placeholder="输入新的标签名称" />
                    <Description>最多 40 个字符，不能包含逗号、顿号或换行。</Description>
                  </TextField>
                  {status ? (
                    <p
                      aria-live="polite"
                      className="pl-dialog-status"
                      data-state={status.startsWith("已更新") ? "ok" : undefined}
                    >
                      {status}
                    </p>
                  ) : null}
                </Modal.Body>
                <Modal.Footer className="justify-end">
                  <Button isDisabled={busy || !tags.length} isPending={busy} type="submit">
                    <MergeIcon size={15} />
                    更新标签
                  </Button>
                </Modal.Footer>
              </form>
            ) : (
              <Modal.Body className="pl-dialog-body">
                <div className="pl-dialog-empty">
                  <span className="pl-dialog-empty-icon">
                    <TagIcon size={22} />
                  </span>
                  <p className="pl-dialog-empty-title">还没有标签</p>
                  <p className="pl-dialog-empty-desc">给条目加上标签后，可在这里重命名或合并。</p>
                </div>
              </Modal.Body>
            )}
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
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div>
                <Modal.Heading>键盘快捷键</Modal.Heading>
                <p className="pl-dialog-desc">在资料库页面中直接使用。</p>
              </div>
              <CloseButton label="关闭键盘快捷键" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="pl-dialog-body">
              <dl className="pl-shortcut-list">
                {rows.map(([label, keys]) => (
                  <div className="pl-shortcut-row" key={label}>
                    <dt>{label}</dt>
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
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div>
                <Modal.Heading>示例模板</Modal.Heading>
                <p className="pl-dialog-desc">填入一个主题，预览后再复制。</p>
              </div>
              <CloseButton label="关闭示例" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="pl-dialog-body">
              <TextField className="w-full" value={subject} variant="secondary" onChange={setSubject}>
                <Label>主题</Label>
                <Input autoComplete="off" />
              </TextField>
              <pre className="prompt-body pl-dialog-pre" tabIndex={0}>
                {preview}
              </pre>
            </Modal.Body>
            <Modal.Footer className="justify-end">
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
                  <div className="pl-dialog-meta">
                    <TypeChip type={entry.type} />
                    {entry.updated_at ? (
                      <span>更新于 {formatDate(entry.updated_at)}</span>
                    ) : null}
                  </div>
                </div>
                <CloseButton label="关闭条目信息" onPress={onClose} />
              </Modal.Header>
              <Modal.Body className="pl-dialog-body">
                {entry.purpose ? (
                  <section className="pl-dialog-section">
                    <p className="pl-eyebrow">Purpose · 作用</p>
                    <p className="pl-dialog-purpose">{entry.purpose}</p>
                  </section>
                ) : null}
                {entry.tags.length ? (
                  <section className="pl-dialog-section">
                    <p className="pl-eyebrow">Tags · 标签</p>
                    <div className="pl-tag-row">
                      {entry.tags.map((tag) => (
                        <button
                          className="pl-tag"
                          key={tag}
                          type="button"
                          onClick={() => {
                            onToggleTag(tag);
                            onClose();
                          }}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}
                {entry.images?.length ? (
                  <section className="pl-dialog-section">
                    <p className="pl-eyebrow">Images · 示例图模型</p>
                    <p className="pl-dialog-note">
                      {entry.images.map((image) => image.model || "未标注模型").join("、")}
                    </p>
                  </section>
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
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div className="min-w-0">
                <Modal.Heading className="truncate">
                  {label} {(viewer?.index ?? 0) + 1}
                </Modal.Heading>
                <p className="pl-dialog-desc truncate">{model}</p>
              </div>
              <CloseButton label="关闭大图" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="pl-dialog-body min-h-[40vh] items-center justify-center">
              <p aria-live="polite" className="pl-viewer-status">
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
                  className="pl-viewer-image"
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
            <Modal.Header className="flex-row items-start justify-between gap-3">
              <div>
                <Modal.Heading>手动复制</Modal.Heading>
                <p className="pl-dialog-desc">浏览器无法自动复制，请复制以下选中的内容。</p>
              </div>
              <CloseButton label="关闭复制" onPress={onClose} />
            </Modal.Header>
            <Modal.Body className="pl-dialog-body">
              <TextField className="w-full" isReadOnly value={text} variant="secondary">
                <Label className="sr-only">待复制内容</Label>
                <TextArea className="prompt-body pl-manual-copy" ref={areaRef} rows={8} spellCheck={false} />
              </TextField>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
