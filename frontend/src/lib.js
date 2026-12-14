export const types = { prompt: "Prompt", skill: "Skill", mcp: "MCP" };
export const typeList = ["prompt", "skill", "mcp"];
export const variablePattern = /\{\{([^{}\r\n]+)\}\}/gu;
export const acceptedImages = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export const imageSizeLimit = 20 * 1024 * 1024;
export const imageLimit = 8;
export const imageModelLimit = 120;

const dateFormatter = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
const shortDateFormatter = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" });

export function normalized(text) {
  return String(text || "").trim().toLocaleLowerCase("zh-CN");
}

export function bodyLabel(type) {
  return type === "prompt" ? "提示词正文" : "安装提示词";
}

export function getTags(entries) {
  const known = new Map();
  for (const entry of entries) {
    for (const tag of entry.tags) {
      const key = normalized(tag);
      if (!known.has(key)) known.set(key, tag);
    }
  }
  return [...known.entries()].sort((left, right) => left[1].localeCompare(right[1], "zh-CN"));
}

export function readTags(value) {
  const tags = new Map();
  for (const raw of value.split(/[,，、]/u)) {
    const tag = raw.trim().replace(/^#\s*/u, "").trim();
    if (tag && !tags.has(normalized(tag))) tags.set(normalized(tag), tag);
  }
  return [...tags.values()];
}

export function variableNames(body) {
  return [...new Set([...body.matchAll(variablePattern)].map((match) => match[1].trim()).filter(Boolean))];
}

export function partList(value) {
  return value === "" ? undefined : value;
}

export function filledBody(body, values) {
  if (!values?.size) return body;
  return body.replace(variablePattern, (placeholder, inner) => partList(values.get(inner.trim())) ?? placeholder);
}

export function bodyParts(body, values) {
  const parts = [];
  let cursor = 0;
  for (const match of body.matchAll(variablePattern)) {
    const [placeholder, name] = match;
    if (match.index > cursor) parts.push({ text: body.slice(cursor, match.index) });
    const value = partList(values?.get(name.trim()));
    if (value !== undefined) parts.push({ text: value });
    else if (name.trim()) parts.push({ text: placeholder, variable: true });
    else parts.push({ text: placeholder });
    cursor = match.index + placeholder.length;
  }
  if (cursor < body.length) parts.push({ text: body.slice(cursor) });
  return parts;
}

export function validDate(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatDate(value) {
  const date = validDate(value);
  return date ? dateFormatter.format(date) : "";
}

export function formatShortDate(value) {
  const date = validDate(value);
  return date ? shortDateFormatter.format(date) : "";
}

export function entryImages(entry) {
  if (Array.isArray(entry?.images)) return entry.images;
  if (!entry?.image_url) return [];
  return [
    {
      image_id: entry.image_id || entry.image_url.split("/").at(-1),
      image_url: entry.image_url,
      model: null,
    },
  ];
}

export function thumbnailPath(item) {
  if (item.thumbnail_url && item.thumbnail_url !== item.image_url) return item.thumbnail_url;
  const source = item.image_url?.split(/[?#]/u, 1)[0].replace(/\/$/u, "");
  return source ? source + "/thumbnail" : "";
}

export function imageBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KiB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MiB";
}

export function randomToken() {
  return crypto.randomUUID?.() || Date.now() + "-" + Math.random();
}

export function shortcutPrefix() {
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  return /mac|iphone|ipad|ipod/iu.test(platform) ? "⌘" : "Ctrl";
}

export function entryIdFromHash() {
  const prefix = "#entry=";
  if (!location.hash.startsWith(prefix)) return "";
  try {
    return decodeURIComponent(location.hash.slice(prefix.length));
  } catch {
    return "";
  }
}

export function draftBaseKey() {
  return "prompt-library:draft:" + location.pathname.replace(/\/$/u, "");
}

export function localDraftKey(entryId) {
  return draftBaseKey() + ":entry:" + entryId;
}

export function readStoredDraft(storage, key) {
  try {
    const draft = JSON.parse(window[storage].getItem(key));
    return draft && Object.hasOwn(types, draft.type) && typeof draft.body === "string" ? draft : null;
  } catch {
    return null;
  }
}

export function removeStoredDraft(storage, key) {
  try {
    window[storage].removeItem(key);
  } catch {
    /* storage may be unavailable */
  }
}

export async function copyText(text, onManual) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Plain HTTP or denied permissions fall back to a selection copy. */
  }
  const active = document.activeElement;
  const activeDialog = active?.closest("dialog[open]");
  const fallback = document.createElement("textarea");
  fallback.className = "sr-only";
  fallback.value = text;
  fallback.setAttribute("aria-label", "待复制的正文");
  (activeDialog || document.body).append(fallback);
  fallback.focus({ preventScroll: true });
  fallback.select();
  const setClipboard = (event) => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", text);
  };
  document.addEventListener("copy", setClipboard, { once: true });
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  document.removeEventListener("copy", setClipboard);
  fallback.remove();
  active?.focus({ preventScroll: true });
  if (copied) return true;
  onManual?.(text);
  return false;
}
