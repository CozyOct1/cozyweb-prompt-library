import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  Modal,
  TextArea,
  TextField,
} from "@heroui/react";
import { appPath, errorMessage, request } from "../api.js";
import {
  acceptedImages,
  bodyLabel,
  draftBaseKey,
  entryImages,
  imageBytes,
  imageLimit,
  imageModelLimit,
  imageSizeLimit,
  localDraftKey,
  randomToken,
  readStoredDraft,
  readTags,
  removeStoredDraft,
  thumbnailPath,
  types,
} from "../lib.js";
import { CloseIcon, ImageIcon, PlusIcon, TagIcon, UploadIcon } from "../icons.jsx";
import { TypeGlyph, TypeMark } from "./ui.jsx";

let preparationQueue = Promise.resolve();

function prepareImage(source, signal) {
  const pending = preparationQueue.then(() => {
    if (signal?.aborted) throw new DOMException("图片处理已取消", "AbortError");
    if (typeof source === "string") {
      return request(`/api/images/${encodeURIComponent(source)}/prepare`, {
        method: "POST",
        body: {},
        signal,
      });
    }
    return request("/api/images/prepare", { method: "POST", body: source, signal });
  });
  preparationQueue = pending.catch(() => {});
  return pending;
}

function imageRecord(row) {
  return { image_id: row.imageId || null, model: row.model.trim() || null };
}

function savedRecords(entry) {
  return entryImages(entry).map((image) => ({ image_id: image.image_id, model: image.model || null }));
}

function rowFromSaved(image, stored) {
  return {
    key: randomToken(),
    imageId: stored?.image_id || image?.image_id || "",
    imageUrl: image?.image_url || "",
    thumbnailUrl: image ? thumbnailPath(image) : "",
    legacyUnlabeled: Boolean(image && !image.model && !stored?.model),
    model: stored?.model ?? image?.model ?? "",
    needsFile: Boolean(stored?.needsFile || (stored?.image_id && !image)),
    source: null,
    prepared: null,
    comparison: null,
    checking: false,
    error: "",
    processing: "",
    controller: null,
  };
}

function buildRows(entry, draft) {
  const images = entryImages(entry);
  const limit = images.slice(0, imageLimit);
  if (Array.isArray(draft?.images)) {
    const rows = [];
    for (const stored of draft.images.slice(0, imageLimit)) {
      if (!stored || typeof stored.image_id !== "string") continue;
      if (!(stored.model === null || typeof stored.model === "string")) continue;
      const image = limit.find((item) => item.image_id === stored.image_id && item.model === stored.model) ||
        limit.find((item) => item.image_id === stored.image_id);
      rows.push(rowFromSaved(image, stored));
    }
    return rows;
  }
  if (draft?.imageRemoved) return [];
  const rows = limit.map((image, index) =>
    rowFromSaved(image, { ...image, needsFile: index === 0 && Boolean(draft?.imageNeedsSelection) }),
  );
  if (draft?.imageNeedsSelection && !rows.length) {
    rows.push(rowFromSaved(null, { needsFile: true }));
  }
  return rows;
}

function snapshotOf({ title, type, purpose, body, tagsText, textToImage, rows }) {
  return JSON.stringify([
    title,
    type,
    purpose,
    body,
    tagsText,
    Boolean(textToImage),
    rows.map((row) => ({ image_id: row.imageId || "", model: row.model, needsFile: row.needsFile })),
  ]);
}

function entrySnapshot(entry, defaultType, defaultTags) {
  return snapshotOf({
    title: entry?.title || "",
    type: entry?.type || defaultType,
    purpose: entry?.purpose || "",
    body: entry?.body || "",
    tagsText: entry?.tags.join("，") ?? defaultTags.join("，"),
    textToImage: Boolean(entry?.text_to_image),
    rows: entryImages(entry).map((image) => ({
      imageId: image.image_id,
      model: image.model || "",
      needsFile: false,
    })),
  });
}

function initialDraft(entry, providedDraft) {
  if (providedDraft) return providedDraft;
  const entryDraft = readStoredDraft("localStorage", localDraftKey(entry?.id || ""));
  if (entryDraft && entryDraft.entryId === (entry?.id || "")) return entryDraft;
  const base = readStoredDraft("localStorage", draftBaseKey());
  if (!base) return null;
  if (base.entryId === (entry?.id || "") && (!entry || base.type === entry.type)) return base;
  if (!entry && !base.entryId) return base;
  return null;
}

export default function EntryEditor({
  entry,
  open,
  draft: providedDraft,
  allTags,
  defaultTags,
  defaultType,
  requestConfirm,
  onClose,
  onDeleted,
  onManualCopy,
  onSaved,
  onViewImage,
}) {
  const [chosenDraft] = useState(() => initialDraft(entry, providedDraft));
  const [title, setTitle] = useState(chosenDraft?.title ?? entry?.title ?? "");
  const [type, setType] = useState(chosenDraft?.type ?? entry?.type ?? defaultType);
  const [purpose, setPurpose] = useState(chosenDraft?.purpose ?? entry?.purpose ?? "");
  const [body, setBody] = useState(chosenDraft?.body ?? entry?.body ?? "");
  const [tagsText, setTagsText] = useState(
    chosenDraft?.tags ?? entry?.tags.join("，") ?? defaultTags.join("，"),
  );
  const [textToImage, setTextToImage] = useState(
    Boolean(chosenDraft?.textToImage ?? entry?.text_to_image),
  );
  const [rows, setRows] = useState(() => buildRows(entry, chosenDraft));
  const [editingEntry, setEditingEntry] = useState(entry || null);
  const [editingRevision, setEditingRevision] = useState(chosenDraft?.revision ?? entry?.revision ?? null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [tagsError, setTagsError] = useState("");
  const [draftNote, setDraftNote] = useState(() => {
    if (!chosenDraft) return "";
    return chosenDraft.images?.some?.((image) => image.needsFile)
      ? "文字草稿已恢复。未保存的示例图片需要重新选择。"
      : "已恢复上次未保存的草稿。";
  });
  const [conflict, setConflict] = useState(() => {
    if (!chosenDraft || !entry || !chosenDraft.revision) return null;
    return chosenDraft.revision !== entry.revision ? { latest: entry } : null;
  });
  const [reloadBusy, setReloadBusy] = useState(false);

  const baseline = useRef(entrySnapshot(entry, defaultType, defaultTags));
  const tokenRef = useRef(chosenDraft?.token || "");
  const hydrated = useRef(false);
  const openRef = useRef(open);
  const rowsRef = useRef(rows);
  const titleRef = useRef(null);
  const bodyRef = useRef(null);
  const tagsRef = useRef(null);
  const formRef = useRef(null);
  openRef.current = open;
  rowsRef.current = rows;

  const editorHasImage = type === "prompt" && textToImage;

  useEffect(
    () => () => {
      for (const row of rowsRef.current) row.controller?.abort();
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      if (typeof window !== "undefined" && window.innerWidth > 767) titleRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [open]);

  const clearDraft = () => {
    try {
      if (tokenRef.current && readStoredDraft("sessionStorage", draftBaseKey())?.token === tokenRef.current) {
        removeStoredDraft("sessionStorage", draftBaseKey());
      }
    } catch {
      /* ignore */
    }
    try {
      const keys = [localDraftKey(editingEntry?.id || ""), draftBaseKey()];
      for (const key of keys) {
        if (tokenRef.current && readStoredDraft("localStorage", key)?.token === tokenRef.current) {
          removeStoredDraft("localStorage", key);
        }
      }
    } catch {
      /* ignore */
    }
    tokenRef.current = "";
  };

  const currentSnapshot = () => snapshotOf({ title, type, purpose, body, tagsText, textToImage, rows });

  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    if (busy) return;
    if (currentSnapshot() === baseline.current && !conflict) {
      clearDraft();
      return;
    }
    const decoded = {
      token: randomToken(),
      entryId: editingEntry?.id || "",
      revision: editingRevision,
      title,
      type,
      purpose,
      body,
      tags: tagsText,
      textToImage,
      images: rows.map((row) => ({ image_id: row.imageId, model: row.model || null, needsFile: row.needsFile })),
    };
    const payload = JSON.stringify(decoded);
    let stored = false;
    try {
      sessionStorage.setItem(draftBaseKey(), payload);
      tokenRef.current = decoded.token;
      stored = true;
    } catch {
      /* ignore */
    }
    try {
      localStorage.setItem(localDraftKey(decoded.entryId), payload);
      tokenRef.current = decoded.token;
      stored = true;
    } catch {
      /* ignore */
    }
    if (!stored) setDraftNote("当前浏览器无法保留草稿。刷新页面会清空未保存的修改。");
  }, [title, type, purpose, body, tagsText, textToImage, rows, conflict, busy, editingEntry, editingRevision]);

  const patchRow = (key, patch) => {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const addRow = () => {
    if (busy || !editorHasImage || rows.length >= imageLimit) return;
    const row = rowFromSaved(null, null);
    setRows((previous) => [...previous, row]);
    setFormError("");
  };

  const removeRow = (key) => {
    setRows((previous) => {
      const row = previous.find((item) => item.key === key);
      row?.controller?.abort();
      return previous.filter((item) => item.key !== key);
    });
  };

  const prepareRow = async (key, source, compare = false) => {
    const controller = new AbortController();
    patchRow(key, {
      controller,
      checking: true,
      error: "",
      processing: compare ? "正在生成压缩预览…" : "正在处理图片…",
    });
    try {
      const prepared = await prepareImage(source, controller.signal);
      if (!openRef.current || controller.signal.aborted) return;
      if (compare) {
        patchRow(key, {
          comparison: prepared,
          checking: false,
          controller: null,
          processing:
            prepared.stored_bytes < prepared.original_bytes
              ? "采用后，保存条目才会替换当前图片。"
              : "体积未缩小，可保留当前图片。",
        });
      } else {
        patchRow(key, {
          source,
          prepared,
          comparison: null,
          needsFile: false,
          checking: false,
          controller: null,
          processing:
            "待保存 · " +
            imageBytes(prepared.stored_bytes) +
            (prepared.stored_bytes === prepared.original_bytes
              ? ""
              : "，处理前 " + imageBytes(prepared.original_bytes)),
        });
      }
      if (!rowsRef.current.some((row) => row.needsFile)) setDraftNote("");
    } catch (error) {
      if (!openRef.current || controller.signal.aborted) return;
      patchRow(key, {
        checking: false,
        controller: null,
        processing: "",
        error: errorMessage(error),
      });
    }
  };

  const pickFile = (key, file) => {
    if (!file) return;
    if (!acceptedImages.has(file.type) || file.size > imageSizeLimit) {
      patchRow(key, { error: "请选择不超过 20 MiB 的 PNG、JPEG、WebP 或 GIF 图片。" });
      return;
    }
    prepareRow(key, file);
  };

  const validateImages = () => {
    if (!editorHasImage) return true;
    const available = new Map();
    for (const image of entryImages(editingEntry)) {
      if (!image.model) available.set(image.image_id, (available.get(image.image_id) || 0) + 1);
    }
    let firstInvalid = null;
    for (const row of rows) {
      const missing = row.needsFile || !(row.imageId || row.source);
      const model = row.model.trim();
      if (missing) {
        patchRow(row.key, {
          error: row.needsFile ? "请重新选择这张图片，或移除这一行。" : "请选择一张图片，或移除这一行。",
        });
        firstInvalid ||= document.getElementById("image-file-" + row.key);
        continue;
      }
      const allowedUnlabeled = !model && !row.source && (available.get(row.imageId) || 0) > 0;
      if ((!model && !allowedUnlabeled) || (model && [...model].length > imageModelLimit)) {
        patchRow(row.key, { error: model ? "模型名称最多 120 个字符。" : "请填写这张图片的生成模型。" });
        firstInvalid ||= document.getElementById("image-model-" + row.key);
        continue;
      }
      if (allowedUnlabeled) available.set(row.imageId, available.get(row.imageId) - 1);
      patchRow(row.key, { error: "" });
    }
    firstInvalid?.focus();
    return !firstInvalid;
  };

  const imagesPayload = async (renew) => {
    const original = savedRecords(editingEntry);
    const current = editorHasImage ? rows.map(imageRecord) : [];
    if (JSON.stringify(original) === JSON.stringify(current)) return undefined;
    const payload = [];
    for (const row of rows) {
      const model = row.model.trim() || null;
      if (!row.source) {
        payload.push({ model, image_id: row.imageId });
        continue;
      }
      let prepared = row.prepared;
      if (!prepared || renew) {
        prepared = await prepareImage(row.source);
        patchRow(row.key, { prepared });
      }
      payload.push({ model, upload_id: prepared.upload_id });
    }
    return payload;
  };

  const handleSubmit = async (event) => {
    event?.preventDefault?.();
    if (busy || conflict) return;
    if (!title.trim() || !body.trim()) {
      setFormError("请输入标题和正文。");
      if (!title.trim()) titleRef.current?.focus();
      else bodyRef.current?.focus();
      return;
    }
    const tags = readTags(tagsText);
    if (tags.length > 32 || tags.some((tag) => [...tag].length > 40)) {
      setTagsError("最多添加 32 个标签，每个标签最多 40 个字符。");
      tagsRef.current?.focus();
      return;
    }
    setTagsError("");
    if (!validateImages()) return;
    const payload = {
      type,
      title: title.trim(),
      purpose: purpose.trim(),
      body,
      tags,
      text_to_image: editorHasImage,
    };
    if (editingEntry) payload.revision = editingRevision;
    setFormError("");
    setBusy(true);
    try {
      const path = editingEntry ? `/api/entries/${encodeURIComponent(editingEntry.id)}` : "/api/entries";
      const submit = async (renew) => {
        const images = await imagesPayload(renew);
        if (images !== undefined) payload.images = images;
        return request(path, { method: editingEntry ? "PUT" : "POST", body: payload });
      };
      let saved;
      try {
        saved = await submit(false);
      } catch (error) {
        if (!(error?.status === 410 && rowsRef.current.some((row) => row.source))) throw error;
        saved = await submit(true);
      }
      clearDraft();
      onSaved(saved, !editingEntry);
    } catch (error) {
      if (error?.status === 409) {
        setConflict({ latest: null });
        setFormError(error.message + " 当前修改已保留。");
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    if (busy) return;
    if (currentSnapshot() !== baseline.current || conflict) {
      const discard = await requestConfirm({
        title: "放弃修改？",
        message: "当前修改还未保存。",
        confirmLabel: "放弃修改",
        destructive: true,
      });
      if (!discard) return;
    }
    clearDraft();
    onClose();
  };

  const handleDelete = async () => {
    if (busy || conflict || !editingEntry) return;
    const confirmed = await requestConfirm({
      title: "移到回收站？",
      message: `「${editingEntry.title}」可以从回收站恢复。`,
      confirmLabel: "移到回收站",
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await request(`/api/entries/${encodeURIComponent(editingEntry.id)}?revision=${editingRevision}`, {
        method: "DELETE",
      });
      clearDraft();
      onDeleted(editingEntry);
    } catch (error) {
      if (error?.status === 409) {
        setConflict({ latest: null });
        setFormError(error.message + " 当前修改已保留。");
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const refreshEditingRevision = async () => {
    if (!editingEntry) return;
    setReloadBusy(true);
    try {
      const latest = await request(`/api/entries/${encodeURIComponent(editingEntry.id)}`);
      setConflict({ latest });
      setFormError("请选择保留草稿或载入当前内容。");
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setReloadBusy(false);
    }
  };

  const resolveConflict = (keepDraft) => {
    const latest = conflict?.latest;
    if (!latest) return;
    setEditingEntry(latest);
    setEditingRevision(latest.revision);
    setConflict(null);
    baseline.current = entrySnapshot(latest, defaultType, defaultTags);
    if (keepDraft) {
      setRows((previous) =>
        previous.map((row) => {
          if (!row.imageId) return row;
          const latestImages = entryImages(latest);
          const retained =
            latestImages.find((item) => item.image_id === row.imageId && item.model === (row.model.trim() || null)) ||
            latestImages.find((item) => item.image_id === row.imageId);
          if (retained) {
            return {
              ...row,
              imageUrl: retained.image_url || "",
              thumbnailUrl: thumbnailPath(retained),
              legacyUnlabeled: Boolean(!retained.model && !row.model),
            };
          }
          return {
            ...row,
            imageId: "",
            needsFile: true,
            error: row.source ? row.error : "图片已从条目移除。请重新选择，或移除这一行。",
          };
        }),
      );
      setDraftNote(
        rowsRef.current.some((row) => row.needsFile)
          ? "已保留草稿，未保存的示例图片需要重新选择。"
          : "已保留草稿。",
      );
    } else {
      clearDraft();
      setTitle(latest.title);
      setType(latest.type);
      setPurpose(latest.purpose);
      setBody(latest.body);
      setTagsText(latest.tags.join("，"));
      setTextToImage(Boolean(latest.text_to_image));
      setRows(buildRows(latest, null));
      setDraftNote("已载入当前内容。");
    }
    setFormError("");
    setTagsError("");
  };

  const addKnownTag = (tag) => {
    const tags = readTags(tagsText);
    if (!tags.some((item) => item.toLocaleLowerCase("zh-CN") === tag.toLocaleLowerCase("zh-CN"))) {
      tags.push(tag);
    }
    setTagsText(tags.join("，"));
    tagsRef.current?.focus();
  };

  const bodyPlaceholder =
    type === "prompt" ? "粘贴可直接复制的正文，用 {{变量名}} 保留待填内容" : "粘贴可直接复制的安装提示词";

  return (
    <Modal>
      <Modal.Backdrop isDismissable isOpen={open} variant="blur" onOpenChange={(next) => (!next ? handleClose() : undefined)}>
        <Modal.Container placement="center" scroll="inside" size="lg">
          <Modal.Dialog className="sm:max-w-3xl">
            <form
              className="flex min-h-0 flex-col"
              ref={formRef}
              onKeyDown={(event) => {
                if (
                  (event.metaKey || event.ctrlKey) &&
                  !event.shiftKey &&
                  !event.altKey &&
                  event.key.toLowerCase() === "s"
                ) {
                  event.preventDefault();
                  if (!busy && !conflict) formRef.current?.requestSubmit();
                }
              }}
              onSubmit={handleSubmit}
            >
              <Modal.Header className="flex-row items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Modal.Icon className="bg-accent-soft text-accent-soft-foreground">
                    <TypeGlyph size={18} type={type} />
                  </Modal.Icon>
                  <div className="min-w-0">
                    <Modal.Heading>{editingEntry ? "编辑条目" : "新建条目"}</Modal.Heading>
                    <p className="truncate text-xs text-muted">
                      {editingEntry ? editingEntry.title : "Prompt、Skill 与 MCP 安装提示词"}
                    </p>
                  </div>
                </div>
                <Button isIconOnly aria-label="关闭编辑" size="sm" variant="ghost" onPress={handleClose}>
                  <CloseIcon size={18} />
                </Button>
              </Modal.Header>

              <Modal.Body className="space-y-4">
                {conflict?.latest ? (
                  <Card className="border border-warning/40 bg-warning-soft/40">
                    <Card.Header className="p-4 pb-2">
                      <Card.Title className="text-sm font-semibold">查看当前内容与草稿</Card.Title>
                      <Card.Description className="text-xs">
                        这个条目已在其他页面更新。选择载入当前内容，或继续编辑你的草稿。
                      </Card.Description>
                    </Card.Header>
                    <Card.Content className="grid gap-3 p-4 pt-2 md:grid-cols-2">
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-xs font-medium text-muted">当前内容</p>
                        <pre className="prompt-body max-h-48 overflow-auto rounded-lg bg-surface p-3 text-xs">
                          {latestText(conflict.latest)}
                        </pre>
                      </div>
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-xs font-medium text-muted">你的草稿</p>
                        <pre className="prompt-body max-h-48 overflow-auto rounded-lg bg-surface p-3 text-xs">
                          {draftText({ type, title, purpose, tagsText, body, editorHasImage, rows })}
                        </pre>
                      </div>
                    </Card.Content>
                    <Card.Footer className="flex flex-wrap justify-end gap-2 p-4 pt-0">
                      <Button size="sm" variant="secondary" onPress={() => resolveConflict(false)}>
                        载入当前内容
                      </Button>
                      <Button size="sm" onPress={() => resolveConflict(true)}>
                        继续编辑草稿
                      </Button>
                    </Card.Footer>
                  </Card>
                ) : conflict ? (
                  <Card className="border border-warning/40 bg-warning-soft/40">
                    <Card.Content className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                      <span>请重新读取最新内容后再保存。</span>
                      <Button isPending={reloadBusy} size="sm" variant="secondary" onPress={refreshEditingRevision}>
                        读取最新内容
                      </Button>
                    </Card.Content>
                  </Card>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_228px]">
                  <TextField
                    isRequired
                    className="min-w-0"
                    isDisabled={busy}
                    value={title}
                    variant="secondary"
                    onChange={(value) => {
                      setTitle(value);
                      setFormError("");
                    }}
                  >
                    <Label>标题</Label>
                    <Input maxLength={200} placeholder="例如：论文摘要润色" ref={titleRef} />
                  </TextField>
                  <div className="min-w-0">
                    <span className="pl-field-label" id="editor-type-label">
                      类型
                    </span>
                    <div
                      aria-labelledby="editor-type-label"
                      className="pl-segmented pl-segmented--type"
                      role="radiogroup"
                    >
                      {Object.entries(types).map(([value, label]) => (
                        <label
                          key={value}
                          className={`pl-segment pl-segment--radio ${type === value ? "is-selected" : ""}`}
                        >
                          <input
                            checked={type === value}
                            disabled={busy}
                            name="entry-type"
                            type="radio"
                            value={value}
                            onChange={() => {
                              setType(value);
                              setFormError("");
                              if (value !== "prompt") setTextToImage(false);
                            }}
                          />
                          <TypeGlyph size={13} type={value} />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                <TextField className="min-w-0" isDisabled={busy} value={purpose} variant="secondary" onChange={setPurpose}>
                  <Label>作用</Label>
                  <TextArea maxLength={4000} placeholder="写一句这条提示词用来做什么" rows={2} />
                </TextField>

                <TextField className="min-w-0" isDisabled={busy} isRequired value={body} variant="secondary" onChange={setBody}>
                  <Label>{bodyLabel(type)}</Label>
                  <TextArea
                    className="prompt-body min-h-44"
                    maxLength={65536}
                    placeholder={bodyPlaceholder}
                    ref={bodyRef}
                    rows={9}
                    spellCheck={false}
                  />
                </TextField>

                <TextField className="min-w-0" isDisabled={busy} value={tagsText} variant="secondary" onChange={(value) => {
                  setTagsText(value);
                  setTagsError("");
                }}>
                  <Label>标签</Label>
                  <Input placeholder="用逗号分隔，例如：写作，论文" ref={tagsRef} />
                  {tagsError ? <FieldError>{tagsError}</FieldError> : null}
                  <Description>最多 32 个标签，每个标签最多 40 个字符。</Description>
                </TextField>

                {allTags.length ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="me-1 flex items-center gap-1 text-xs text-muted">
                      <TagIcon size={13} />
                      已有标签
                    </span>
                    {allTags.slice(0, 18).map(([, tag]) => {
                      const selected = readTags(tagsText).some(
                        (item) => item.toLocaleLowerCase("zh-CN") === tag.toLocaleLowerCase("zh-CN"),
                      );
                      return (
                        <Button
                          key={tag}
                          className="h-auto rounded-full px-0.5 py-0"
                          size="sm"
                          variant="ghost"
                          onPress={() => addKnownTag(tag)}
                        >
                          <Chip color={selected ? "accent" : "default"} size="sm" variant="soft">
                            <Chip.Label>{tag}</Chip.Label>
                          </Chip>
                        </Button>
                      );
                    })}
                  </div>
                ) : null}

                {type === "prompt" ? (
                  <Checkbox isDisabled={busy} isSelected={textToImage} name="text_to_image" onChange={setTextToImage}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      这是文生图提示词
                    </Checkbox.Content>
                  </Checkbox>
                ) : null}

                {editorHasImage ? (
                  <section className="space-y-3" aria-labelledby="editor-image-label">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h3 className="flex items-center gap-2 text-sm font-semibold" id="editor-image-label">
                          <ImageIcon size={15} />
                          示例图片
                        </h3>
                        <p className="mt-1 text-xs text-muted">
                          最多 8 张，单张可上传 20 MiB，处理后最多 5 MiB。支持 PNG、JPEG、WebP 和 GIF。
                        </p>
                        {entryImages(editingEntry).length ? (
                          <p className="mt-0.5 text-xs text-muted">保存替换或移除后，会删除无其他引用的旧图。</p>
                        ) : null}
                      </div>
                      <Button
                        isDisabled={busy || rows.length >= imageLimit}
                        size="sm"
                        variant="secondary"
                        onPress={addRow}
                      >
                        <PlusIcon size={15} />
                        添加示例图
                      </Button>
                    </div>

                    <div className="space-y-3">
                      {rows.map((row, index) => (
                        <ImageRow
                          busy={busy}
                          entryTitle={title.trim() || "未命名条目"}
                          index={index}
                          key={row.key}
                          row={row}
                          onViewImage={onViewImage}
                          onApplyComparison={() => {
                            if (!row.comparison) return;
                            patchRow(row.key, {
                              source: row.imageId,
                              prepared: row.comparison,
                              comparison: null,
                              needsFile: false,
                              processing:
                                "待保存 · " +
                                imageBytes(row.comparison.stored_bytes) +
                                (row.comparison.stored_bytes === row.comparison.original_bytes
                                  ? ""
                                  : "，处理前 " + imageBytes(row.comparison.original_bytes)),
                            });
                          }}
                          onCompare={() => prepareRow(row.key, row.imageId, true)}
                          onDismissComparison={() => patchRow(row.key, { comparison: null, processing: "" })}
                          onFile={(file) => pickFile(row.key, file)}
                          onModel={(value) => patchRow(row.key, { model: value, error: "" })}
                          onRemove={() => removeRow(row.key)}
                        />
                      ))}
                      {!rows.length ? (
                        <div className="rounded-xl border border-dashed border-separator p-6 text-center text-xs text-muted">
                          还没有示例图。点击「添加示例图」上传第一张。
                        </div>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                <div className="space-y-1">
                  {draftNote ? <p className="text-xs text-muted">{draftNote}</p> : null}
                  {formError ? (
                    <p className="text-sm text-danger" role="alert">
                      {formError}
                    </p>
                  ) : null}
                </div>
              </Modal.Body>

              <Modal.Footer className="flex-wrap items-center justify-between gap-2">
                <div>
                  {editingEntry ? (
                    <Button isDisabled={busy || Boolean(conflict)} size="sm" variant="danger-soft" onPress={handleDelete}>
                      删除条目
                    </Button>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button isDisabled={busy} variant="tertiary" onPress={handleClose}>
                    取消
                  </Button>
                  <Button
                    aria-keyshortcuts="Meta+S Control+S"
                    isDisabled={Boolean(conflict)}
                    isPending={busy}
                    type="submit"
                  >
                    保存
                  </Button>
                </div>
              </Modal.Footer>
            </form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

function latestText(entry) {
  return [
    "类型　" + (types[entry.type] || entry.type),
    "标题　" + entry.title,
    "作用　" + (entry.purpose || "—"),
    "标签　" + (entry.tags.join("、") || "—"),
    "示例图片　" + (entryImages(entry).map((image) => image.model || "未标注模型").join("、") || "—"),
    "",
    bodyLabel(entry.type),
    entry.body,
  ].join("\n");
}

function draftText({ type, title, purpose, tagsText, body, editorHasImage, rows }) {
  return [
    "类型　" + (types[type] || type),
    "标题　" + (title || "—"),
    "作用　" + (purpose || "—"),
    "标签　" + (readTags(tagsText).join("、") || "—"),
    "示例图片　" +
      (editorHasImage
        ? rows.map((row) => (row.model.trim() || "未标注模型") + (row.needsFile ? "（待重新选择）" : row.source ? "（待保存图片）" : "")).join("、") || "—"
        : "—"),
    "",
    bodyLabel(type),
    body,
  ].join("\n");
}

function ImageRow({
  row,
  index,
  entryTitle,
  busy,
  onModel,
  onFile,
  onRemove,
  onCompare,
  onDismissComparison,
  onApplyComparison,
  onViewImage,
}) {
  const previewPath = row.prepared?.thumbnail_url || row.prepared?.preview_url || row.thumbnailUrl;
  const viewPath = row.prepared?.preview_url || row.imageUrl;
  const canCompare = Boolean(row.imageId && row.imageUrl) && !row.source && !row.comparison;
  const modelPlaceholder = row.legacyUnlabeled && !row.source ? "未标注模型" : "输入模型名称";

  return (
    <div className="space-y-3 rounded-xl border border-separator bg-surface-secondary/35 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">示例图 {index + 1}</h4>
        <div className="flex items-center gap-1.5">
          {canCompare ? (
            <Button isDisabled={busy || row.checking} size="sm" variant="ghost" onPress={onCompare}>
              压缩预览
            </Button>
          ) : null}
          <Button isDisabled={busy} size="sm" variant="danger-soft" onPress={onRemove}>
            移除图片
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[168px_minmax(0,1fr)]">
        <div className="space-y-2">
          <button
            aria-label={`查看示例图 ${index + 1} 的大图`}
            className="editor-image-frame w-full"
            disabled={!viewPath}
            type="button"
            onClick={() =>
              viewPath &&
              onViewImage(
                { image_url: viewPath, model: row.model.trim() || null },
                entryTitle,
                index,
              )
            }
          >
            {previewPath ? (
              <img alt="" src={appPath(previewPath)} />
            ) : (
              <span className="px-3 text-center text-xs text-muted">尚未选择图片</span>
            )}
          </button>
        </div>

        <div className="space-y-2.5">
          <TextField
            className="min-w-0"
            isDisabled={busy}
            value={row.model}
            variant="secondary"
            onChange={onModel}
          >
            <Label>生成模型</Label>
            <Input
              id={"image-model-" + row.key}
              maxLength={imageModelLimit}
              placeholder={modelPlaceholder}
              spellCheck={false}
            />
          </TextField>
          <label className="block space-y-1.5 text-sm">
            <span>图片文件</span>
            <span className="flex items-center gap-2 rounded-[var(--field-radius)] bg-surface px-3 py-2 text-sm">
              <UploadIcon size={15} />
              <input
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="min-w-0 flex-1 cursor-pointer text-xs file:me-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-surface-secondary file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
                disabled={busy}
                id={"image-file-" + row.key}
                type="file"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  onFile(file);
                }}
              />
            </span>
          </label>
        </div>
      </div>

      {row.checking ? (
        <p className="flex items-center gap-2 text-xs text-muted">
          <span className="inline-block size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
          {row.processing}
        </p>
      ) : row.processing ? (
        <p className="text-xs text-muted">{row.processing}</p>
      ) : null}
      {row.error ? (
        <p className="text-xs text-danger" role="alert">
          {row.error}
        </p>
      ) : null}

      {row.comparison ? (
        <div className="space-y-2.5 rounded-lg border border-separator bg-surface p-3">
          <div className="comparison-grid">
            <figure className="space-y-1">
              <button
                className="editor-image-frame w-full"
                type="button"
                onClick={() =>
                  onViewImage(
                    { image_url: row.thumbnailUrl || row.imageUrl, model: row.model.trim() || null, label: "当前大图" },
                    entryTitle,
                    index,
                  )
                }
              >
                <img alt="" src={appPath(row.thumbnailUrl || row.imageUrl)} />
              </button>
              <figcaption className="text-xs text-muted">
                当前 · {imageBytes(row.comparison.original_bytes)}
              </figcaption>
            </figure>
            <figure className="space-y-1">
              <button
                className="editor-image-frame w-full"
                type="button"
                onClick={() =>
                  onViewImage(
                    {
                      image_url: row.comparison.thumbnail_url || row.comparison.preview_url,
                      model: row.model.trim() || null,
                      label: "压缩预览",
                    },
                    entryTitle,
                    index,
                  )
                }
              >
                <img alt="" src={appPath(row.comparison.thumbnail_url || row.comparison.preview_url)} />
              </button>
              <figcaption className="text-xs text-muted">
                处理后 · {imageBytes(row.comparison.stored_bytes)}
              </figcaption>
            </figure>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="secondary" onPress={onDismissComparison}>
              关闭预览
            </Button>
            {row.comparison.stored_bytes < row.comparison.original_bytes ? (
              <Button size="sm" onPress={onApplyComparison}>
                采用压缩图
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
