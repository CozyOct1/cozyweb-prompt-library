'use strict';

const types = { prompt: 'Prompt', skill: 'Skill', mcp: 'MCP' };
const variablePattern = /\{\{([^{}\r\n]+)\}\}/gu;
const acceptedImages = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const imageSizeLimit = 20 * 1024 * 1024;
const imageLimit = 8;
const imageModelLimit = 120;
const displayDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const displayShortDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });

const byId = id => document.getElementById(id);
const app = byId('app');
const search = byId('search');
const clearSearchButton = byId('clear-search');
const pinFilter = byId('pin-filter');
const pinEntryButton = byId('pin-entry');
const duplicateEntryButton = byId('duplicate-entry');
const shortcutsDialog = byId('shortcuts-dialog');
const tagFilter = byId('tag-filter');
const sortOrder = byId('sort-order');
const sidebarTags = byId('sidebar-tags');
const list = byId('entry-list');
const editor = byId('editor');
const form = byId('entry-form');
const fields = form.elements;
const confirmDialog = byId('confirm');
const manualCopy = byId('manual-copy');
const imageViewer = byId('image-viewer');
const viewerImage = byId('image-viewer-img');
const transferMenu = byId('transfer-menu');
const mobile = window.matchMedia('(max-width: 730px)');
const draftKey = 'prompt-library:draft:' + location.pathname.replace(/\/$/u, '');
const detailHashPrefix = '#entry=';

const state = {
  entries: [],
  selectedId: '',
  type: 'overview',
  lastCategory: '',
  tags: new Set(),
  sort: 'recent',
  pinOnly: false,
  mobileDetail: false,
  listScroll: 0,
  loading: true,
  loadError: '',
  writing: false,
  editing: null,
  originalBody: '',
  initialBodyValue: '',
  draftRevision: null,
  sessionDraftToken: '',
  localDraftToken: '',
  conflict: null,
  images: [],
  loadGeneration: 0,
  entryMutation: 0,
  entryAction: '',
};
const variableValues = new Map();
const gallerySignatures = new WeakMap();
const copyFeedback = new Map();
const entrySearchIndex = new WeakMap();
let statusTimeout;
let renderedTagEntries;
let renderedTagType;
let viewedImage;
let imagePreparationQueue = Promise.resolve();
let searchComposing = false;
let editorComposing = false;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function node(name, className, text) {
  const element = document.createElement(name);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(className, text, callback) {
  const element = node('button', className, text);
  element.type = 'button';
  element.addEventListener('click', callback);
  return element;
}

function normalized(text) {
  return String(text || '').trim().toLocaleLowerCase('zh-CN');
}

function bodyLabel(type) {
  return type === 'prompt' ? '提示词正文' : '安装提示词';
}

function selectedEntry() {
  return state.entries.find(entry => entry.id === state.selectedId);
}

function errorMessage(error) {
  if (error instanceof ApiError) return error.message;
  return '暂时无法连接服务器，请重试。';
}

function responseError(status, payload) {
  if (status === 409) return '这条记录已在其他页面或设备更新。';
  if (status === 401) return '登录已失效，请刷新页面重新登录。';
  if (status === 403) return '当前请求未获授权，请刷新页面后重试。';
  if (status === 404) return '记录已不存在，请刷新列表。';
  if (status === 413 && typeof payload?.detail !== 'string') return '上传内容超过服务器大小限制。';
  if (typeof payload?.detail === 'string' && payload.detail.trim()) return payload.detail;
  if (typeof payload?.message === 'string' && payload.message.trim()) return payload.message;
  if (Array.isArray(payload?.detail)) return '提交的数据格式有误，请检查已填写的字段。';
  return '服务器未能完成操作，请重试。';
}

function appPath(path) {
  return path.startsWith('/api/') ? '.' + path : path;
}

async function request(path, options = {}, responseType = 'json') {
  const { body, ...otherOptions } = options;
  const binary = body instanceof Blob;
  const response = await fetch(appPath(path), {
    cache: 'no-store',
    ...otherOptions,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': binary ? body.type : 'application/json' },
      body: binary ? body : JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new ApiError(response.status, responseError(response.status, payload));
  }
  if (response.status === 204) return undefined;
  if (responseType === 'response') return response;
  return response.json();
}

function announce(message, inline = false) {
  clearTimeout(statusTimeout);
  const status = byId('status');
  if (inline) status.dataset.presentation = 'inline';
  else delete status.dataset.presentation;
  status.textContent = message;
  statusTimeout = setTimeout(() => {
    status.textContent = '';
    delete status.dataset.presentation;
  }, 4400);
}

function getTags(entries = state.entries) {
  const knownTags = new Map();
  for (const entry of entries) {
    for (const tag of entry.tags) {
      const key = normalized(tag);
      if (!knownTags.has(key)) knownTags.set(key, tag);
    }
  }
  return [...knownTags.entries()].sort((left, right) => left[1].localeCompare(right[1], 'zh-CN'));
}

function searchIndex(entry) {
  let index = entrySearchIndex.get(entry);
  if (!index) {
    const models = entryImages(entry).map(image => image.model).filter(Boolean);
    index = {
      tags: new Set(entry.tags.map(normalized)),
      text: normalized([entry.title, entry.purpose, entry.body, ...entry.tags, ...models].join(' ')),
    };
    entrySearchIndex.set(entry, index);
  }
  return index;
}

function categoryEntries() {
  return state.entries.filter(entry => entry.type === state.type);
}

function matchingEntries(entries = categoryEntries()) {
  const terms = normalized(search.value).split(/\s+/u).filter(Boolean);
  const tags = [...state.tags];
  return entries.filter(entry => {
    if (!terms.length && !tags.length) return true;
    const index = searchIndex(entry);
    return tags.every(tag => index.tags.has(tag)) && terms.every(term => index.text.includes(term));
  });
}

function visibleEntries(matches = matchingEntries()) {
  const entries = state.pinOnly ? matches.filter(entry => entry.pinned_at) : [...matches];
  if (state.sort === 'title') entries.sort((left, right) => left.title.localeCompare(right.title, 'zh-CN', { numeric: true }));
  else if (state.sort === 'oldest') entries.reverse();
  else if (entries.some(entry => entry.pinned_at)) {
    entries.sort((left, right) => Number(Boolean(right.pinned_at)) - Number(Boolean(left.pinned_at))
      || (Date.parse(right.pinned_at) || 0) - (Date.parse(left.pinned_at) || 0));
  }
  return entries;
}

function filterByTag(tag) {
  const key = normalized(tag);
  if (state.tags.has(key)) state.tags.delete(key);
  else state.tags.add(key);
  if (state.mobileDetail) closeDetailLocation();
  state.mobileDetail = false;
  render();
  const sidebarTag = [...sidebarTags.querySelectorAll('[data-tag]')].find(item => item.dataset.tag === key);
  if (sidebarTag?.getClientRects().length) sidebarTag.focus({ preventScroll: true });
  else tagFilter.focus();
}

function tagPill(tag) {
  return node('span', 'tag-pill', tag);
}

function tagButton(tag, callback, asFilter = false) {
  const control = button('', undefined, callback);
  control.append(tagPill(tag));
  if (asFilter) control.setAttribute('aria-pressed', String(state.tags.has(normalized(tag))));
  return control;
}

function renderTags(target, tags, interactive = false) {
  target.replaceChildren(...tags.map(tag => interactive
    ? tagButton(tag, () => filterByTag(tag), true)
    : tagPill(tag)));
  target.hidden = tags.length === 0;
}

function renderTagFilter(entries) {
  if (renderedTagEntries !== state.entries || renderedTagType !== state.type) {
    const tags = getTags(entries);
    const keys = new Set(tags.map(([key]) => key));
    for (const key of state.tags) if (!keys.has(key)) state.tags.delete(key);
    tagFilter.replaceChildren(new Option('添加标签', ''), ...tags.map(([key, label]) => new Option(label, key)));
    tagFilter.disabled = tags.length === 0;
    const controls = tags.map(([key, label]) => {
      const control = tagButton(label, () => filterByTag(label), true);
      control.className = 'sidebar-tag';
      control.dataset.tag = key;
      return control;
    });
    sidebarTags.replaceChildren(...(controls.length ? controls : [node('p', 'sidebar-tags-empty', '暂无标签')]));
    renderedTagEntries = state.entries;
    renderedTagType = state.type;
  }
  tagFilter.value = '';
  const activeTags = byId('active-tags');
  const chips = [];
  for (const option of tagFilter.options) {
    option.disabled = option.value !== '' && state.tags.has(option.value);
    if (!option.disabled) continue;
    const control = tagButton(option.text + ' ×', () => filterByTag(option.text));
    control.setAttribute('aria-label', '移除筛选标签「' + option.text + '」');
    chips.push(control);
  }
  activeTags.replaceChildren(...chips);
  activeTags.hidden = chips.length === 0;
  for (const control of sidebarTags.querySelectorAll('[data-tag]')) {
    control.setAttribute('aria-pressed', String(state.tags.has(control.dataset.tag)));
  }
}

function resetCategoryFilters() {
  state.tags.clear();
  state.pinOnly = false;
  search.value = '';
}

function clearFilters() {
  resetCategoryFilters();
  state.mobileDetail = false;
  render();
  search.focus();
}

function selectView(type) {
  if (type !== state.type) {
    state.type = type;
    state.selectedId = '';
    resetCategoryFilters();
  }
  if (entryIdFromLocation()) removeDetailLocation();
  state.mobileDetail = false;
  render();
  if (mobile.matches) window.scrollTo(0, 0);
}

function clearSearch() {
  if (searchComposing) return;
  search.value = '';
  render();
  search.focus({ preventScroll: true });
}

function setListEmpty(message, help, actionType) {
  byId('list-empty').hidden = false;
  byId('list-empty-title').textContent = message;
  byId('list-empty-description').textContent = help;
  const action = byId('list-empty-action');
  action.hidden = !actionType;
  action.dataset.action = actionType || '';
  if (actionType) action.textContent = { retry: '重试', clear: '清除筛选' }[actionType];
}

function makeEntryRow(entry) {
  const row = node('li', entry.id === state.selectedId ? 'is-selected' : '');
  const open = button('entry-open', undefined, () => openEntry(entry.id));
  open.dataset.entryId = entry.id;
  open.setAttribute('aria-label', types[entry.type] + '，' + entry.title + (entry.pinned_at ? '，已置顶' : ''));
  if (entry.id === state.selectedId) open.setAttribute('aria-current', 'true');
  const symbol = node('span', 'entry-symbol');
  symbol.dataset.type = entry.type;
  symbol.setAttribute('aria-hidden', 'true');
  const text = node('span', 'entry-open-text');
  text.append(node('span', 'entry-title', entry.title));
  if (entry.purpose) text.append(node('span', 'entry-purpose', entry.purpose));
  open.append(symbol, text);
  if (entry.pinned_at) {
    const marker = node('span', 'entry-pin-marker icon icon-pin');
    marker.setAttribute('aria-hidden', 'true');
    open.append(marker);
  }
  const date = validDate(entry.updated_at);
  if (date) {
    const time = node('time', 'entry-updated', displayShortDate.format(date));
    time.dateTime = date.toISOString();
    open.append(time);
  }
  const copy = button('button button-text entry-copy', undefined, () => copyWithFeedback(copy, entry.body, '已复制原文'));
  const icon = node('span', 'icon icon-copy copy-glyph');
  icon.setAttribute('aria-hidden', 'true');
  copy.append(icon, node('span', 'copy-label'));
  prepareCopyControl(copy, 'list', entry, '复制', '复制：' + entry.title);
  row.append(open, copy);
  return row;
}

function renderList(entries, categoryCount, emptyLibrary) {
  list.replaceChildren(...entries.map(makeEntryRow));
  const count = byId('result-count');
  if (state.loading) {
    count.textContent = '正在载入…';
    setListEmpty('正在载入提示词库', '');
    return;
  }
  if (state.loadError && state.entries.length === 0) {
    count.textContent = '加载失败';
    setListEmpty('无法读取提示词库', state.loadError, 'retry');
    return;
  }
  count.textContent = entries.length === categoryCount
    ? '共 ' + entries.length + ' 条记录'
    : entries.length + ' / ' + categoryCount + ' 条记录';
  byId('list-empty').hidden = entries.length > 0 || emptyLibrary;
  if (!entries.length && !emptyLibrary) setListEmpty('没有匹配的条目', '清除筛选或换个关键词。', 'clear');
}

function variableNames(body) {
  return [...new Set([...body.matchAll(variablePattern)].map(match => match[1].trim()).filter(Boolean))];
}

function variableValue(values, name) {
  const value = values?.get(name.trim());
  return value === '' ? undefined : value;
}

function filledBody(entry) {
  const values = variableValues.get(entry.id);
  if (!values?.size) return entry.body;
  return entry.body.replace(variablePattern, (placeholder, inner) => variableValue(values, inner) ?? placeholder);
}

function renderPreview(entry) {
  const fragment = document.createDocumentFragment();
  const values = variableValues.get(entry.id);
  let cursor = 0;
  for (const match of entry.body.matchAll(variablePattern)) {
    const [placeholder, name] = match;
    fragment.append(entry.body.slice(cursor, match.index));
    const value = variableValue(values, name);
    if (value !== undefined) fragment.append(value);
    else if (name.trim()) fragment.append(node('span', 'preview-variable', placeholder));
    else fragment.append(placeholder);
    cursor = match.index + placeholder.length;
  }
  fragment.append(entry.body.slice(cursor));
  byId('body-preview').replaceChildren(fragment);
}

function renderVariables(entry) {
  const names = variableNames(entry.body);
  const inputs = byId('variable-fields');
  byId('variables-section').hidden = names.length === 0;
  byId('copy-raw').hidden = names.length === 0;
  inputs.replaceChildren();
  if (names.length === 0) return;
  if (!variableValues.has(entry.id)) variableValues.set(entry.id, new Map());
  const values = variableValues.get(entry.id);
  for (const name of names) {
    const label = node('label', 'field');
    const input = node('textarea');
    input.autocomplete = 'off';
    input.rows = 2;
    input.spellcheck = false;
    input.value = values.get(name) || '';
    input.addEventListener('input', () => {
      values.set(name, input.value);
      renderPreview(entry);
      renderVariableStatus(names, values);
    });
    label.append(node('span', '', name), input);
    inputs.append(label);
  }
  renderVariableStatus(names, values);
}

function renderVariableStatus(names, values) {
  const filled = names.filter(name => variableValue(values, name) !== undefined).length;
  const status = byId('variable-status');
  if (!status) return;
  status.textContent = filled === names.length
    ? '已填写全部变量。'
    : '已填 ' + filled + ' / ' + names.length + ' 个变量。未填项在复制时保留原占位符。';
}

function entryImages(entry) {
  if (Array.isArray(entry?.images)) return entry.images;
  if (!entry?.image_url) return [];
  return [{
    image_id: entry.image_id || entry.image_url.split('/').at(-1),
    image_url: entry.image_url,
    model: null,
  }];
}

function thumbnailPath(item) {
  if (item.thumbnail_url && item.thumbnail_url !== item.image_url) return item.thumbnail_url;
  const source = item.image_url?.split(/[?#]/u, 1)[0].replace(/\/$/u, '');
  return source ? source + '/thumbnail' : '';
}

function releaseViewedSource(viewed) {
  viewed.controller.abort();
  viewerImage.removeAttribute('src');
  viewerImage.hidden = true;
  if (viewed.objectUrl) URL.revokeObjectURL(viewed.objectUrl);
  viewed.objectUrl = '';
}

async function openImageViewer(item, entryTitle, index, trigger) {
  if (!item.image_url) return;
  if (viewedImage) releaseViewedSource(viewedImage);
  const viewed = { controller: new AbortController(), objectUrl: '', trigger };
  viewedImage = viewed;
  const model = item.model || '未标注模型';
  const status = byId('image-viewer-status');
  byId('image-viewer-title').textContent = (item.label || '示例大图') + ' ' + (index + 1) + ' · ' + model;
  viewerImage.alt = entryTitle + '的' + (item.label || '示例大图') + ' ' + (index + 1) + '，' + model;
  viewerImage.hidden = true;
  status.textContent = '正在载入大图…';
  if (!imageViewer.open) imageViewer.showModal();
  byId('close-image-viewer').focus();

  try {
    const response = await request(item.image_url, { signal: viewed.controller.signal }, 'response');
    const original = await response.blob();
    if (viewedImage !== viewed || !imageViewer.open) return;
    if (!acceptedImages.has(original.type)) throw new Error('Unexpected image response');
    viewed.objectUrl = URL.createObjectURL(original);
    viewerImage.src = viewed.objectUrl;
    await viewerImage.decode();
    if (viewedImage !== viewed || !imageViewer.open) return;
    viewerImage.hidden = false;
    status.textContent = '';
  } catch {
    if (viewedImage !== viewed || !imageViewer.open) return;
    releaseViewedSource(viewed);
    status.textContent = '大图未能载入。请关闭后重新打开。';
  }
}

function clearImageViewer() {
  if (imageViewer.open || !viewedImage) return;
  const viewed = viewedImage;
  viewedImage = null;
  releaseViewedSource(viewed);
  byId('image-viewer-status').textContent = '';
  if (viewed.trigger.isConnected) viewed.trigger.focus({ preventScroll: true });
}

function renderImageGallery(boxId, listId, countId, entry) {
  const box = byId(boxId);
  const container = byId(listId);
  const images = entry.type === 'prompt' && entry.text_to_image ? entryImages(entry) : [];
  const paths = images.map(thumbnailPath);
  const signature = JSON.stringify([
    entry.id, entry.title, images.map((item, index) => [item.image_id, paths[index], item.image_url, item.model]),
  ]);
  box.hidden = images.length === 0;
  const count = byId(countId);
  if (count) count.textContent = images.length + ' 张';
  if (gallerySignatures.get(container) === signature) return;
  gallerySignatures.set(container, signature);
  container.replaceChildren(...images.map((item, index) => {
    const card = node('figure', 'entry-image');
    const model = item.model || '未标注模型';
    const image = node('img');
    image.loading = 'lazy';
    image.decoding = 'async';
    const open = button('entry-image-open', undefined, () => openImageViewer(item, entry.title, index, open));
    const description = '查看示例图 ' + (index + 1) + '的大图，' + model;
    open.setAttribute('aria-label', description);
    image.alt = '';
    const expand = node('span', 'icon icon-expand');
    expand.setAttribute('aria-hidden', 'true');
    const placeholder = node('span', 'thumbnail-placeholder', '缩略图不可用，仍可查看大图');
    placeholder.hidden = true;
    const showError = () => {
      open.dataset.thumbnailError = 'true';
      open.setAttribute('aria-label', description + '。缩略图不可用。');
      image.hidden = true;
      placeholder.hidden = false;
    };
    image.addEventListener('error', showError, { once: true });
    if (paths[index]) image.src = appPath(paths[index]);
    else showError();
    open.append(image, expand, placeholder);
    card.append(open, node('figcaption', '', model));
    return card;
  }));
}

function updateDetailSummary() {
  const context = byId('detail-context');
  if (!context.getClientRects().length) return;
  const title = byId('detail-title');
  const more = byId('detail-summary-more');
  const clippedContext = context.scrollHeight > context.clientHeight + 1;
  const showMore = clippedContext || title.scrollHeight > title.clientHeight + 1;
  if (clippedContext && context.contains(document.activeElement)) {
    more.hidden = false;
    more.focus({ preventScroll: true });
  } else if (!showMore && document.activeElement === more) {
    title.focus({ preventScroll: true });
  }
  context.inert = clippedContext;
  more.hidden = !showMore;
}

const detailSummaryObserver = new ResizeObserver(updateDetailSummary);
detailSummaryObserver.observe(byId('detail-context'));

byId('detail-summary-more').addEventListener('click', () => {
  const entry = selectedEntry();
  if (!entry) return;
  const dialog = byId('entry-summary-dialog');
  byId('entry-summary-title').textContent = entry.title;
  const purpose = byId('entry-summary-purpose');
  purpose.textContent = entry.purpose;
  purpose.hidden = !entry.purpose;
  const tags = byId('entry-summary-tags');
  tags.replaceChildren(...entry.tags.map(tag => tagButton(tag, () => {
    dialog.close();
    filterByTag(tag);
  }, true)));
  tags.hidden = !entry.tags.length;
  const updated = byId('entry-summary-updated');
  const articleUpdated = byId('detail-updated');
  updated.textContent = articleUpdated.textContent;
  updated.hidden = articleUpdated.hidden;
  updated.dateTime = articleUpdated.dateTime;
  dialog.showModal();
});

function renderDetail(entry, emptyLibrary = false) {
  const article = byId('entry-detail');
  const previousId = article.dataset.entryId;
  article.hidden = !entry;
  byId('detail-empty').hidden = Boolean(entry);
  if (!entry) {
    const title = byId('detail-empty-title');
    const message = byId('detail-empty-message');
    byId('detail-empty-actions').hidden = !emptyLibrary;
    byId('empty-example').hidden = state.type !== 'prompt';
    if (state.loading) {
      title.textContent = '正在载入提示词库';
      message.textContent = '';
    } else if (state.loadError && state.entries.length === 0) {
      title.textContent = '无法读取提示词库';
      message.textContent = state.loadError;
    } else if (emptyLibrary) {
      title.textContent = '还没有 ' + types[state.type] + ' 条目';
      message.textContent = state.type === 'prompt' ? '收下常用的提示词，方便随时复制。' : '收下常用的安装提示词，方便随时复制。';
    } else {
      title.textContent = '没有匹配的条目';
      message.textContent = '清除筛选或换个关键词。';
    }
    return;
  }
  renderEntryActions(entry);
  const badge = byId('detail-type');
  badge.dataset.type = entry.type;
  badge.textContent = types[entry.type];
  byId('detail-title').textContent = entry.title;
  byId('detail-purpose').textContent = entry.purpose;
  byId('detail-purpose').hidden = !entry.purpose;
  renderTags(byId('detail-tags'), entry.tags, true);
  const updated = byId('detail-updated');
  const date = validDate(entry.updated_at);
  updated.hidden = !date;
  updated.textContent = date ? displayDate.format(date) : '';
  if (date) updated.dateTime = date.toISOString();
  else updated.removeAttribute('datetime');
  renderImageGallery('detail-image-box', 'detail-images', 'detail-image-count', entry);
  renderVariables(entry);
  byId('preview-title').textContent = bodyLabel(entry.type);
  renderPreview(entry);
  if (entry.id !== previousId) {
    article.dataset.entryId = entry.id;
    byId('preview-scroll').scrollTop = 0;
    byId('detail-images').scrollTop = 0;
  }
  prepareCopyControl(byId('copy-raw'), 'raw', entry, '复制原文');
  prepareCopyControl(
    byId('copy-filled'), 'filled', entry, variableNames(entry.body).length ? '复制填充结果' : '复制内容',
  );
  requestAnimationFrame(updateDetailSummary);
}

function renderOverview() {
  const totals = { total: state.entries.length, prompt: 0, skill: 0, mcp: 0 };
  const ready = state.entries.length > 0 || (!state.loading && !state.loadError);
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index),
    count: 0,
  }));
  const daysByTime = new Map(days.map(day => [day.date.getTime(), day]));
  const tags = new Set();
  let pinned = 0;
  let tagged = 0;
  for (const entry of state.entries) {
    totals[entry.type]++;
    if (entry.pinned_at) pinned++;
    if (entry.tags.length) tagged++;
    for (const tag of entry.tags) tags.add(normalized(tag));
    const date = validDate(entry.updated_at);
    if (date) {
      date.setHours(0, 0, 0, 0);
      const day = daysByTime.get(date.getTime());
      if (day) day.count++;
    }
  }

  const value = number => ready ? number.toLocaleString('zh-CN') : '—';
  for (const count of document.querySelectorAll('#overview [data-type-count]')) {
    count.textContent = value(totals[count.dataset.typeCount]);
  }
  byId('overview-pinned').textContent = value(pinned);
  byId('overview-tagged').textContent = value(tagged);
  byId('overview-tags').textContent = value(tags.size);
  const message = state.loading ? '正在载入统计…' : state.loadError;
  byId('overview-status').textContent = message;
  byId('overview-retry').hidden = !state.loadError;

  byId('overview-distribution').replaceChildren(...Object.entries(types).map(([type, label]) => {
    const line = node('li', 'overview-type-line');
    line.dataset.type = type;
    const track = node('div', 'overview-type-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = node('span', 'overview-type-fill');
    fill.style.setProperty('--bar-size', (totals[type] * 100 / (totals.total || 1)) + '%');
    track.append(fill);
    line.append(node('span', 'overview-type-name', label), node('strong', 'overview-type-total', value(totals[type])), track);
    return line;
  }));
  const peak = Math.max(1, ...days.map(day => day.count));
  byId('overview-updates').replaceChildren(...days.map(({ date, count }, index) => {
    const day = node('li', 'overview-day');
    if (index === days.length - 1) day.dataset.today = 'true';
    const track = node('span', 'overview-day-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = node('span', 'overview-day-bar');
    bar.style.setProperty('--bar-size', (count * 100 / peak) + '%');
    track.append(bar);
    day.append(node('strong', 'overview-day-count', value(count)), track, node('span', 'overview-day-label', displayShortDate.format(date)));
    return day;
  }));
}

function render({ preserveDetail = false } = {}) {
  byId('new-entry').disabled = state.loading && state.entries.length === 0;
  const overview = state.type === 'overview';
  app.dataset.view = overview ? 'overview' : 'library';
  byId('overview').hidden = !overview;
  byId('workspace-filters').hidden = overview;
  byId('library-view').hidden = overview;
  for (const control of document.querySelectorAll('[data-type-filter]')) {
    control.setAttribute('aria-pressed', String(control.dataset.typeFilter === state.type));
  }
  if (overview) {
    app.dataset.mobileDetail = 'false';
    renderOverview();
    return;
  }
  state.lastCategory = state.type;
  const category = categoryEntries();
  if (clearSearchButton) clearSearchButton.hidden = !search.value;
  renderTagFilter(category);
  const matches = matchingEntries(category);
  const entries = visibleEntries(matches);
  if (pinFilter) {
    pinFilter.hidden = !state.pinOnly && !category.some(entry => entry.pinned_at);
    pinFilter.setAttribute('aria-pressed', String(state.pinOnly));
    byId('pin-filter-count').textContent = String(matches.filter(entry => entry.pinned_at).length);
  }
  const emptyLibrary = !state.loading && !state.loadError && category.length === 0 && !search.value.trim();
  const previous = state.selectedId;
  if (!entries.some(entry => entry.id === state.selectedId)) state.selectedId = entries[0]?.id || '';
  if (!state.selectedId) state.mobileDetail = false;
  app.dataset.mobileDetail = String(state.mobileDetail);
  app.dataset.emptyLibrary = String(emptyLibrary);
  app.dataset.noMatch = String(!state.loading && !(state.loadError && !state.entries.length) && !emptyLibrary && !entries.length);
  byId('scope-title').textContent = types[state.type] + ' 条目';
  renderList(entries, category.length, emptyLibrary);
  const entry = selectedEntry();
  if (preserveDetail && entry?.id === previous) renderEntryActions(entry);
  else renderDetail(entry, emptyLibrary);
}

function focusEntry(id) {
  const control = [...list.querySelectorAll('[data-entry-id]')].find(item => item.dataset.entryId === id);
  (control || search).focus();
}

function entryIdFromLocation() {
  if (!location.hash.startsWith(detailHashPrefix)) return '';
  try {
    return decodeURIComponent(location.hash.slice(detailHashPrefix.length));
  } catch {
    return '';
  }
}

function showDetailInLocation(id) {
  const previous = entryIdFromLocation();
  if (previous === id) return;
  const url = detailHashPrefix + encodeURIComponent(id);
  if (previous) history.replaceState(history.state, '', url);
  else history.pushState({ ...history.state, promptLibraryFromList: true }, '', url);
}

function removeDetailLocation() {
  history.replaceState(null, '', location.pathname + location.search);
}

function closeDetailLocation() {
  if (!entryIdFromLocation()) return;
  if (history.state?.promptLibraryFromList) history.back();
  else removeDetailLocation();
}

function openEntry(id, focus = false, updateLocation = true) {
  const entry = state.entries.find(item => item.id === id);
  if (!entry || entry.type !== state.type) return;
  state.selectedId = id;
  if (mobile.matches) {
    if (!state.mobileDetail) state.listScroll = window.scrollY;
    state.mobileDetail = true;
    if (updateLocation) showDetailInLocation(id);
    app.dataset.mobileDetail = 'true';
    renderDetail(entry);
    window.scrollTo(0, 0);
    byId('detail-title').focus({ preventScroll: true });
  } else {
    state.mobileDetail = false;
    app.dataset.mobileDetail = 'false';
    for (const control of list.querySelectorAll('[data-entry-id]')) {
      const selected = control.dataset.entryId === id;
      control.parentElement.classList.toggle('is-selected', selected);
      if (selected) control.setAttribute('aria-current', 'true');
      else control.removeAttribute('aria-current');
    }
    renderDetail(entry);
    if (focus) focusEntry(id);
  }
}

function showLibrary() {
  state.mobileDetail = false;
  app.dataset.mobileDetail = 'false';
  render();
  window.scrollTo(0, state.listScroll);
  focusEntry(state.selectedId);
}

function returnToLibrary() {
  closeDetailLocation();
  showLibrary();
}

function syncEntryLocation() {
  const id = entryIdFromLocation();
  if (!id) {
    if (state.mobileDetail) showLibrary();
    return;
  }
  if (state.loading && !state.entries.length) return;
  const entry = state.entries.find(item => item.id === id);
  if (!entry) {
    if (!state.loadError) {
      removeDetailLocation();
      if (state.mobileDetail) showLibrary();
    }
    return;
  }
  if (entry.type !== state.type || !visibleEntries().some(item => item.id === id)) {
    state.type = entry.type;
    resetCategoryFilters();
    render();
  }
  if (id !== state.selectedId || (mobile.matches && !state.mobileDetail)) openEntry(id, false, false);
}

async function loadEntries() {
  const generation = ++state.loadGeneration;
  state.loading = true;
  state.loadError = '';
  if (!state.entries.length) render();
  try {
    let mutation;
    let result;
    do {
      mutation = state.entryMutation;
      result = await request('/api/entries');
    } while (state.loadGeneration === generation && mutation !== state.entryMutation);
    if (state.loadGeneration !== generation) return false;
    state.entries = result.entries;
    return true;
  } catch (error) {
    if (state.loadGeneration === generation) {
      state.loadError = errorMessage(error);
      if (state.entries.length) announce(state.loadError);
    }
    return false;
  } finally {
    if (state.loadGeneration === generation) {
      state.loading = false;
      render();
      syncEntryLocation();
    }
  }
}

function renderCopyFeedback(control) {
  const copied = copyFeedback.has(control.dataset.copyKey);
  if (copied) control.dataset.copyState = 'copied';
  else delete control.dataset.copyState;
  const label = control.querySelector('.copy-label') || control;
  const text = copied ? '已复制' : control.dataset.copyLabel;
  if (label.textContent !== text) label.textContent = text;
  if (control.dataset.copyAriaLabel) {
    control.setAttribute('aria-label', (copied ? '已' : '') + control.dataset.copyAriaLabel);
  }
}

function prepareCopyControl(control, action, entry, label, accessibleLabel) {
  control.dataset.copyKey = [action, entry.id, entry.revision].join(':');
  control.dataset.copyLabel = label;
  if (accessibleLabel) control.dataset.copyAriaLabel = accessibleLabel;
  renderCopyFeedback(control);
}

async function copyWithFeedback(control, text, message) {
  const key = control.dataset.copyKey;
  if (!await copyText(text, message, null, true)) return;
  const sync = () => {
    for (const target of document.querySelectorAll('[data-copy-key="' + CSS.escape(key) + '"]')) {
      renderCopyFeedback(target);
    }
  };
  clearTimeout(copyFeedback.get(key));
  copyFeedback.set(key, setTimeout(() => {
    copyFeedback.delete(key);
    sync();
  }, 1600));
  sync();
}

async function copyText(text, message, statusTarget, inline = false) {
  const reportSuccess = () => {
    if (statusTarget) statusTarget.textContent = message;
    else announce(message, inline);
  };
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      reportSuccess();
      return true;
    }
  } catch {
    // Plain HTTP, restrictive clipboard providers and denied permissions use the fallback.
  }
  const active = document.activeElement;
  const activeDialog = active?.closest('dialog[open]');
  const fallback = node('textarea', 'sr-only');
  fallback.value = text;
  fallback.setAttribute('aria-label', '待复制的正文');
  (activeDialog || document.body).append(fallback);
  fallback.focus({ preventScroll: true });
  fallback.select();
  const setClipboard = event => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', text);
  };
  document.addEventListener('copy', setClipboard, { once: true });
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  document.removeEventListener('copy', setClipboard);
  fallback.remove();
  active?.focus({ preventScroll: true });
  if (copied) {
    reportSuccess();
    return true;
  }
  const textBox = byId('manual-copy-text');
  textBox.value = text;
  if (!manualCopy.open) manualCopy.showModal();
  textBox.focus();
  textBox.select();
  return false;
}

function readTags(value) {
  const tags = new Map();
  for (const raw of value.split(/[,，、]/u)) {
    const tag = raw.trim().replace(/^#\s*/u, '').trim();
    if (tag && !tags.has(normalized(tag))) tags.set(normalized(tag), tag);
  }
  return [...tags.values()];
}

function editorHasImage() {
  return fields.type.value === 'prompt' && fields.text_to_image.checked;
}

function editorImagesAreChecking() {
  return editorHasImage() && state.images.some(image => image.checking);
}

function modelLabel(image) {
  return image.model?.trim() || null;
}

function imageDraftRecords() {
  return state.images.map(image => ({
    image_id: image.imageId,
    model: modelLabel(image),
    needsFile: image.needsFile || Boolean(image.source),
  }));
}

function savedImageRecords(entry) {
  return entryImages(entry).map(image => ({ image_id: image.image_id, model: image.model, needsFile: false }));
}

function newImageRow(image, stored = image) {
  return {
    imageId: stored?.image_id || '',
    imageUrl: image?.image_url || '',
    thumbnailUrl: image ? thumbnailPath(image) : '',
    legacyUnlabeled: Boolean(image && !image.model && !stored?.model),
    model: stored?.model || '',
    needsFile: Boolean(stored?.needsFile || (stored?.image_id && !image)),
    source: null,
    prepared: null,
    comparison: null,
    controller: null,
    checking: false,
    controls: null,
  };
}

function releaseRowImage(image) {
  image.controller?.abort();
  image.controller = null;
}

function releaseImageDraft() {
  for (const image of state.images) releaseRowImage(image);
  state.images = [];
  byId('editor-images').replaceChildren();
}

function renderImageRow(image) {
  const { preview, open, model, compare, comparison, currentPreview, optimizedPreview, currentSize, optimizedSize, apply, dismiss } = image.controls;
  const path = image.prepared?.thumbnail_url || image.prepared?.preview_url || image.thumbnailUrl;
  preview.hidden = !path;
  open.hidden = !path || !(image.prepared?.preview_url || image.imageUrl);
  if (path && preview.getAttribute('src') !== appPath(path)) preview.src = appPath(path);
  if (!path) preview.removeAttribute('src');
  model.placeholder = image.legacyUnlabeled && !image.source ? '未标注模型' : image.controls.modelPlaceholder;
  compare.hidden = !image.imageId || !image.imageUrl || Boolean(image.source || image.comparison);
  compare.disabled = state.writing || image.checking;
  apply.disabled = dismiss.disabled = state.writing || image.checking;
  comparison.hidden = !image.comparison;
  if (image.comparison) {
    currentPreview.src = appPath(image.thumbnailUrl || image.imageUrl);
    optimizedPreview.src = appPath(image.comparison.thumbnail_url || image.comparison.preview_url);
    currentSize.textContent = '当前 · ' + imageBytes(image.comparison.original_bytes);
    optimizedSize.textContent = '处理后 · ' + imageBytes(image.comparison.stored_bytes);
    apply.hidden = image.comparison.stored_bytes >= image.comparison.original_bytes;
  } else {
    currentPreview.removeAttribute('src');
    optimizedPreview.removeAttribute('src');
  }
}

function updateImageRowOrder() {
  for (const [index, image] of state.images.entries()) {
    const label = '示例图 ' + (index + 1);
    image.controls.number.textContent = label;
    image.controls.preview.alt = label;
    image.controls.open.setAttribute('aria-label', '查看' + label + '的大图');
    image.controls.remove.setAttribute('aria-label', '移除' + label);
  }
  byId('add-image').disabled = state.writing || state.images.length >= imageLimit;
}

function appendImageRow(image) {
  state.images.push(image);
  const row = byId('image-row-template').content.firstElementChild.cloneNode(true);
  const control = name => row.querySelector('[data-image-' + name + ']');
  image.controls = {
    row,
    number: control('number'),
    preview: control('preview'),
    open: control('open'),
    model: control('model'),
    modelPlaceholder: control('model').placeholder,
    file: control('file'),
    remove: control('remove'),
    error: control('error'),
    processing: control('processing'),
    compare: control('compare'),
    comparison: control('comparison'),
    currentOpen: control('current-open'),
    currentPreview: control('current-preview'),
    currentSize: control('current-size'),
    optimizedOpen: control('optimized-open'),
    optimizedPreview: control('optimized-preview'),
    optimizedSize: control('optimized-size'),
    dismiss: control('dismiss'),
    apply: control('apply'),
  };
  const { model, open, file, remove, error, processing, compare, currentOpen, optimizedOpen, dismiss, apply } = image.controls;
  model.value = image.model;
  function view(path, label, trigger) {
    const index = state.images.indexOf(image);
    if (index === -1) return;
    openImageViewer(
      { image_url: path, model: modelLabel(image), label },
      fields.title.value.trim() || '未命名条目',
      index,
      trigger,
    );
  }
  open.addEventListener('click', () => view(image.prepared?.preview_url || image.imageUrl, undefined, open));
  currentOpen.addEventListener('click', () => view(image.imageUrl, '当前大图', currentOpen));
  optimizedOpen.addEventListener('click', () => view(image.comparison?.preview_url, '压缩预览', optimizedOpen));
  compare.addEventListener('click', () => prepareImageRow(image, image.imageId, true));
  dismiss.addEventListener('click', () => {
    image.comparison = null;
    processing.textContent = '';
    renderImageRow(image);
    compare.focus();
  });
  apply.addEventListener('click', () => {
    if (!image.comparison) return;
    usePreparedImage(image, image.imageId, image.comparison);
    (modelLabel(image) ? open : model).focus();
  });
  if (image.needsFile) error.textContent = '请重新选择这张图片，或移除这一行。';
  model.addEventListener('input', () => {
    image.model = model.value;
    if (!image.needsFile) error.textContent = '';
  });
  file.addEventListener('change', () => pickImage(image));
  remove.addEventListener('click', () => {
    const index = state.images.indexOf(image);
    if (index < 0) return;
    releaseRowImage(image);
    state.images.splice(index, 1);
    row.remove();
    updateImageRowOrder();
    if (image.needsFile && !state.images.some(item => item.needsFile)) byId('editor-draft-note').textContent = '';
    updateRetainedEditor();
    if (!editorImagesAreChecking() && !state.conflict) byId('save-entry').disabled = state.writing;
    (state.images[index]?.controls.model || byId('add-image')).focus();
  });
  byId('editor-images').append(row);
  renderImageRow(image);
  updateImageRowOrder();
}

function restoreDraftImages(entry, draft) {
  const images = entryImages(entry);
  releaseImageDraft();
  if (Array.isArray(draft?.images)) {
    for (const stored of draft.images.slice(0, imageLimit)) {
      if (!stored || typeof stored.image_id !== 'string' || !(stored.model === null || typeof stored.model === 'string')) continue;
      const source = images.find(image => image.image_id === stored.image_id && image.model === stored.model)
        || images.find(image => image.image_id === stored.image_id);
      appendImageRow(newImageRow(source, stored));
    }
    return;
  }
  if (!draft?.imageRemoved) {
    for (const [index, image] of images.entries()) {
      appendImageRow(newImageRow(image, { ...image, needsFile: index === 0 && draft?.imageNeedsSelection }));
    }
  }
  if (draft?.imageNeedsSelection && !state.images.length) {
    appendImageRow(newImageRow(null, { needsFile: true }));
  }
}

function updateEditorImage() {
  const isPrompt = fields.type.value === 'prompt';
  const allowed = editorHasImage();
  byId('editor-body-label').textContent = bodyLabel(fields.type.value);
  fields.body.placeholder = isPrompt
    ? '粘贴可直接复制的正文，用 {{变量名}} 保留待填内容'
    : '粘贴可直接复制的安装提示词';
  byId('image-toggle').hidden = !isPrompt;
  byId('editor-image-section').hidden = !allowed;
  byId('image-replace-hint').hidden = !entryImages(state.editing).length;
  byId('save-entry').disabled = state.writing || editorImagesAreChecking() || Boolean(state.conflict);
}

function addKnownTag(tag) {
  const tags = readTags(fields.tags.value);
  if (!tags.some(existing => normalized(existing) === normalized(tag))) tags.push(tag);
  fields.tags.value = tags.join('，');
  updateRetainedEditor();
  fields.tags.focus();
}

function draftSnapshot() {
  return JSON.stringify([
    fields.title.value, fields.type.value, fields.purpose.value, fields.body.value,
    fields.tags.value, fields.text_to_image.checked, imageDraftRecords(),
  ]);
}

function editorBody() {
  return fields.body.value === state.initialBodyValue ? state.originalBody : fields.body.value;
}

function localDraftKey(entryId) {
  return draftKey + ':entry:' + entryId;
}

function readBrowserDraft(storage, key = draftKey) {
  try {
    const draft = JSON.parse(window[storage].getItem(key));
    return draft && Object.hasOwn(types, draft.type) && typeof draft.body === 'string' ? draft : null;
  } catch {
    return null;
  }
}

function clearBrowserDraft() {
  try {
    if (state.sessionDraftToken && readBrowserDraft('sessionStorage')?.token === state.sessionDraftToken) {
      sessionStorage.removeItem(draftKey);
    }
  } catch {}
  try {
    if (state.localDraftToken) {
      for (const key of [localDraftKey(state.editing?.id || ''), draftKey]) {
        if (readBrowserDraft('localStorage', key)?.token === state.localDraftToken) localStorage.removeItem(key);
      }
    }
  } catch {}
  state.sessionDraftToken = '';
  state.localDraftToken = '';
}

function retainBrowserDraft() {
  if (!editor.open) return;
  if (form.dataset.initial === draftSnapshot() && !state.conflict) {
    clearBrowserDraft();
    return;
  }
  const decoded = {
    token: crypto.randomUUID?.() || Date.now() + '-' + Math.random(),
    entryId: state.editing?.id || '',
    revision: state.draftRevision,
    title: fields.title.value,
    type: fields.type.value,
    purpose: fields.purpose.value,
    body: editorBody(),
    tags: fields.tags.value,
    textToImage: fields.text_to_image.checked,
    images: imageDraftRecords(),
  };
  const payload = JSON.stringify(decoded);
  let stored = false;
  try {
    sessionStorage.setItem(draftKey, payload);
    state.sessionDraftToken = decoded.token;
    stored = true;
  } catch {}
  try {
    localStorage.setItem(localDraftKey(decoded.entryId), payload);
    if (state.localDraftToken && readBrowserDraft('localStorage')?.token === state.localDraftToken) {
      localStorage.removeItem(draftKey);
    }
    state.localDraftToken = decoded.token;
    stored = true;
  } catch {}
  if (!stored) byId('editor-draft-note').textContent = '当前浏览器无法保留草稿。刷新页面会清空未保存的修改。';
}

function snapshotFromEntry(entry) {
  return JSON.stringify([
    entry.title, entry.type, entry.purpose, entry.body.replace(/\r\n?/gu, '\n'),
    entry.tags.join('，'), Boolean(entry.text_to_image), savedImageRecords(entry),
  ]);
}

function markEditorBusy(busy) {
  state.writing = busy;
  for (const control of form.querySelectorAll('button,input,select,textarea')) control.disabled = busy;
  byId('save-entry').disabled = busy || editorImagesAreChecking() || Boolean(state.conflict);
  byId('delete-entry').disabled = busy || Boolean(state.conflict);
  byId('add-image').disabled = busy || state.images.length >= imageLimit;
  byId('save-entry').textContent = busy ? '处理中…' : '保存';
  form.setAttribute('aria-busy', String(busy));
}

function openEditor(entry, savedDraft) {
  if (editor.open) return;
  const recent = savedDraft || readBrowserDraft('localStorage', localDraftKey(entry?.id || ''))
    || readBrowserDraft('localStorage');
  const isMatchingDraft = recent?.entryId === (entry?.id || '')
    && (entry || state.type === 'overview' || state.type === recent.type || savedDraft);
  const draft = isMatchingDraft ? recent : null;
  state.editing = entry || null;
  state.draftRevision = entry?.revision ?? null;
  state.sessionDraftToken = '';
  state.localDraftToken = draft?.token || '';
  state.conflict = null;
  byId('editor-conflict').hidden = true;
  byId('editor-draft-note').textContent = '';
  form.reset();
  fields.title.setCustomValidity('');
  fields.body.setCustomValidity('');
  fields.type.value = entry?.type || (types[state.type] ? state.type : 'prompt');
  fields.title.value = entry?.title || '';
  fields.purpose.value = entry?.purpose || '';
  fields.body.value = entry?.body || '';
  state.originalBody = entry?.body ?? '';
  state.initialBodyValue = fields.body.value;
  fields.tags.value = entry?.tags.join('，') ?? [...tagFilter.options]
    .filter(option => state.tags.has(option.value)).map(option => option.text).join('，');
  fields.text_to_image.checked = Boolean(entry?.text_to_image);
  byId('editor-title').textContent = entry ? '编辑条目' : '新建条目';
  byId('editor-error').textContent = '';
  byId('reload-editor').hidden = true;
  byId('tags-error').textContent = '';
  byId('image-error').textContent = '';
  byId('delete-entry').hidden = !entry;
  const existingTags = byId('existing-tags');
  const tags = getTags();
  existingTags.replaceChildren(...tags.map(([, tag]) => tagButton(tag, () => addKnownTag(tag))));
  existingTags.hidden = tags.length === 0;
  restoreDraftImages(entry);
  form.dataset.initial = draftSnapshot();
  if (draft) {
    fields.title.value = draft.title;
    fields.type.value = draft.type;
    fields.purpose.value = draft.purpose;
    fields.body.value = draft.body;
    state.originalBody = draft.body;
    state.initialBodyValue = fields.body.value;
    fields.tags.value = draft.tags;
    fields.text_to_image.checked = Boolean(draft.textToImage);
    restoreDraftImages(entry, draft);
    state.draftRevision = draft.revision;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
      state.sessionDraftToken = draft.token;
    } catch {}
    showRestoredDraftNote();
    if (entry && draft.revision !== entry.revision) {
      state.conflict = { latest: entry };
      renderEditorConflict();
    }
  }
  updateEditorImage();
  markEditorBusy(false);
  editor.showModal();
  if (!mobile.matches) fields.title.focus();
}

function showRestoredDraftNote() {
  byId('editor-draft-note').textContent = editorHasImage() && state.images.some(image => image.needsFile)
    ? '文字草稿已恢复。未保存的示例图片需要重新选择。'
    : '已恢复上次未保存的草稿。';
}

function resumeSessionDraft() {
  const draft = readBrowserDraft('sessionStorage');
  if (!draft || editor.open) return;
  const entry = draft.entryId ? state.entries.find(item => item.id === draft.entryId) : undefined;
  if (draft.entryId && !entry) {
    announce('有一份未保存的草稿。原条目不在当前列表中，恢复条目后可继续编辑。');
    return;
  }
  openEditor(entry, draft);
}

function askConfirmation(title, message, yes, destructive = false) {
  byId('confirm-title').textContent = title;
  byId('confirm-message').textContent = message;
  const action = byId('confirm-action');
  action.textContent = yes;
  action.className = 'button ' + (destructive ? 'button-danger' : 'button-primary');
  confirmDialog.returnValue = 'cancel';
  const response = new Promise(resolve => {
    confirmDialog.addEventListener('close', () => resolve(confirmDialog.returnValue === 'confirm'), { once: true });
  });
  confirmDialog.showModal();
  return response;
}

async function closeEditor() {
  if (state.writing || confirmDialog.open) return;
  if (draftSnapshot() !== form.dataset.initial || state.conflict) {
    const discard = await askConfirmation('放弃修改？', '当前修改还未保存。', '放弃修改', true);
    if (!discard) return;
  }
  clearBrowserDraft();
  editor.close();
}

function imageBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KiB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
}

function prepareImage(source, signal) {
  const pending = imagePreparationQueue.then(() => {
    if (signal?.aborted) throw new DOMException('终止图片处理', 'AbortError');
    if (typeof source === 'string') {
      return request('/api/images/' + encodeURIComponent(source) + '/prepare', { method: 'POST', body: {}, signal });
    }
    return request('/api/images/prepare', { method: 'POST', body: source, signal });
  });
  imagePreparationQueue = pending.catch(() => {});
  return pending;
}

function usePreparedImage(row, source, prepared) {
  row.source = source;
  row.prepared = prepared;
  row.comparison = null;
  row.needsFile = false;
  row.controls.processing.textContent = '待保存 · ' + imageBytes(prepared.stored_bytes)
    + (prepared.stored_bytes === prepared.original_bytes ? '' : '，处理前 ' + imageBytes(prepared.original_bytes));
  renderImageRow(row);
  if (!state.images.some(item => item.needsFile)) byId('editor-draft-note').textContent = '';
  updateRetainedEditor();
}

async function prepareImageRow(row, source, compare = false) {
  row.controller?.abort();
  const controller = new AbortController();
  row.controller = controller;
  const { compare: compareButton, processing, error, optimizedOpen } = row.controls;
  const focusedCompare = compare && document.activeElement === compareButton;
  error.textContent = '';
  processing.textContent = compare ? '正在生成压缩预览…' : '正在处理图片…';
  row.checking = true;
  updateEditorImage();
  renderImageRow(row);
  try {
    const prepared = await prepareImage(source, controller.signal);
    if (row.controller !== controller || !editor.open) return;
    if (compare) {
      row.comparison = prepared;
      processing.textContent = prepared.stored_bytes < prepared.original_bytes
        ? '采用后，保存条目才会替换当前图片。'
        : '体积未缩小，可保留当前图片。';
      renderImageRow(row);
      if (focusedCompare && document.activeElement === document.body) optimizedOpen.focus();
    } else {
      usePreparedImage(row, source, prepared);
    }
  } catch (failure) {
    if (row.controller !== controller || !editor.open) return;
    processing.textContent = row.prepared ? '待保存 · ' + imageBytes(row.prepared.stored_bytes) : '';
    error.textContent = errorMessage(failure);
  } finally {
    if (row.controller === controller) {
      row.controller = null;
      row.checking = false;
      updateEditorImage();
      renderImageRow(row);
    }
  }
}

function pickImage(row) {
  const input = row.controls.file;
  const file = input.files[0];
  if (!file) return;
  input.value = '';
  if (!acceptedImages.has(file.type) || file.size > imageSizeLimit) {
    row.controls.error.textContent = '请选择不超过 20 MiB 的 PNG、JPEG、WebP 或 GIF 图片。';
    return;
  }
  prepareImageRow(row, file);
}

function validateEditorImages() {
  if (!editorHasImage()) return true;
  const availableUnlabeled = new Map();
  for (const image of entryImages(state.editing)) {
    if (!image.model) availableUnlabeled.set(image.image_id, (availableUnlabeled.get(image.image_id) || 0) + 1);
  }
  for (const image of state.images) {
    const missing = image.needsFile || !(image.imageId || image.source);
    const model = modelLabel(image);
    if (missing) {
      image.controls.error.textContent = image.needsFile ? '请重新选择这张图片，或移除这一行。' : '请选择一张图片，或移除这一行。';
      image.controls.file.focus();
      return false;
    }
    const allowedUnlabeled = !model && !image.source && (availableUnlabeled.get(image.imageId) || 0) > 0;
    if ((!model && !allowedUnlabeled) || (model && [...model].length > imageModelLimit)) {
      image.controls.error.textContent = model ? '模型名称最多 120 个字符。' : '请填写这张图片的生成模型。';
      image.controls.model.focus();
      return false;
    }
    if (allowedUnlabeled) availableUnlabeled.set(image.imageId, availableUnlabeled.get(image.imageId) - 1);
  }
  return true;
}

async function editorImagesPayload(entry, renewUploads) {
  const images = editorHasImage() ? state.images : [];
  const original = savedImageRecords(entry);
  const current = editorHasImage() ? imageDraftRecords() : [];
  if (JSON.stringify(original) === JSON.stringify(current)) return undefined;
  const payload = [];
  for (const image of images) {
    const model = modelLabel(image);
    if (!image.source) {
      payload.push({ model, image_id: image.imageId });
    } else {
      if (!image.prepared || renewUploads) {
        usePreparedImage(image, image.source, await prepareImage(image.source));
      }
      payload.push({ model, upload_id: image.prepared.upload_id });
    }
  }
  return payload;
}

function upsertEntry(entry) {
  state.entryMutation++;
  const rest = state.entries.filter(item => item.id !== entry.id);
  state.entries = [entry, ...rest];
}

function revealEntry(entry) {
  if (!entry.pinned_at) state.pinOnly = false;
  if (matchingEntries().some(item => item.id === entry.id)) return;
  state.type = entry.type;
  resetCategoryFilters();
}

function renderEntryActions(entry) {
  if (!pinEntryButton || !duplicateEntryButton) return;
  const pinned = Boolean(entry?.pinned_at);
  pinEntryButton.setAttribute('aria-pressed', String(pinned));
  byId('pin-entry-label').textContent = pinned ? '取消置顶' : '置顶';
  for (const [button, action] of [[pinEntryButton, 'pin'], [duplicateEntryButton, 'duplicate']]) {
    button.setAttribute('aria-disabled', String(Boolean(state.entryAction)));
    if (state.entryAction === action) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }
}

function startEntryAction(action) {
  if (state.entryAction || document.querySelector('dialog[open]')) return;
  const entry = selectedEntry();
  if (!entry) return;
  state.entryAction = action;
  renderEntryActions(entry);
  return entry;
}

function finishEntryAction() {
  state.entryAction = '';
  renderEntryActions(selectedEntry());
}

async function toggleEntryPin() {
  const entry = startEntryAction('pin');
  if (!entry) return;
  const focused = document.activeElement === pinEntryButton;
  try {
    const updated = await request('/api/entries/' + encodeURIComponent(entry.id) + '/pin', {
      method: 'PUT',
      body: { pinned: !entry.pinned_at },
    });
    state.entryMutation++;
    const current = state.entries.find(item => item.id === entry.id);
    // Pinning is independent of content edits that may finish during this request.
    if (current) current.pinned_at = updated.pinned_at;
    const leavesPinned = state.pinOnly && !updated.pinned_at && state.selectedId === entry.id;
    if (leavesPinned && state.mobileDetail) returnToLibrary();
    else {
      render({ preserveDetail: true });
      if (leavesPinned && focused && document.activeElement === document.body) focusEntry(state.selectedId);
    }
    announce(updated.pinned_at ? '已置顶条目' : '已取消置顶');
  } catch (error) {
    announce(errorMessage(error));
  } finally {
    finishEntryAction();
  }
}

async function duplicateSelectedEntry() {
  const source = startEntryAction('duplicate');
  if (!source) return;
  try {
    const entry = await request('/api/entries/' + encodeURIComponent(source.id) + '/duplicate', {
      method: 'POST',
      body: { revision: source.revision },
    });
    upsertEntry(entry);
    if (state.selectedId !== source.id || document.querySelector('dialog[open]')) {
      render({ preserveDetail: true });
    } else {
      revealEntry(entry);
      state.selectedId = entry.id;
      render();
      openEntry(entry.id, true);
      openEditor(entry);
    }
    announce('已创建副本');
  } catch (error) {
    announce(error instanceof ApiError && error.status === 409
      ? error.message + ' 请刷新列表后重试。'
      : errorMessage(error));
  } finally {
    finishEntryAction();
  }
}

function comparisonText(entry) {
  return [
    '类型　' + types[entry.type],
    '标题　' + entry.title,
    '作用　' + (entry.purpose || '—'),
    '标签　' + (entry.tags.join('、') || '—'),
    '示例图片　' + (entry.image || '—'),
    '',
    bodyLabel(entry.type),
    entry.body,
  ].join('\n');
}

function renderEditorConflict() {
  const latest = state.conflict?.latest;
  byId('editor-conflict').hidden = !latest;
  byId('reload-editor').hidden = !state.conflict || Boolean(latest);
  byId('save-entry').disabled = state.writing || editorImagesAreChecking() || Boolean(state.conflict);
  byId('delete-entry').disabled = state.writing || Boolean(state.conflict);
  if (!latest) return;
  byId('conflict-current').textContent = comparisonText({
    ...latest, image: entryImages(latest).map(image => image.model || '未标注模型').join('、'),
  });
  byId('conflict-draft').textContent = comparisonText({
    type: fields.type.value,
    title: fields.title.value,
    purpose: fields.purpose.value,
    tags: readTags(fields.tags.value),
    body: editorBody(),
    image: editorHasImage() ? state.images.map(image => {
      const model = modelLabel(image) || '未标注模型';
      if (image.needsFile || (!image.source && !entryImages(latest).some(item => item.image_id === image.imageId))) {
        return model + '（待重新选择）';
      }
      return image.source ? model + '（待保存图片）' : model;
    }).join('、') : '',
  });
}

function updateRetainedEditor() {
  retainBrowserDraft();
  if (state.conflict?.latest) renderEditorConflict();
}

function resolveEditorConflict(keepDraft) {
  const latest = state.conflict?.latest;
  if (!latest) return;
  state.editing = latest;
  state.draftRevision = latest.revision;
  state.conflict = null;
  form.dataset.initial = snapshotFromEntry(latest);
  if (keepDraft) {
    for (const image of state.images) {
      if (!image.imageId) continue;
      const latestImages = entryImages(latest);
      const retained = latestImages.find(item => item.image_id === image.imageId && item.model === modelLabel(image))
        || latestImages.find(item => item.image_id === image.imageId);
      image.imageUrl = retained?.image_url || '';
      image.thumbnailUrl = retained ? thumbnailPath(retained) : '';
      image.legacyUnlabeled = Boolean(retained && !retained.model && !modelLabel(image));
      if (!retained) {
        image.imageId = '';
        if (!image.source) {
          image.needsFile = true;
          image.controls.error.textContent = '图片已从条目移除。请重新选择，或移除这一行。';
        }
      }
      renderImageRow(image);
    }
    retainBrowserDraft();
    byId('editor-draft-note').textContent = editorHasImage() && state.images.some(image => image.needsFile)
      ? '已保留草稿，未保存的示例图片需要重新选择。'
      : '已保留草稿。';
  } else {
    clearBrowserDraft();
    restoreDraftImages(latest);
    fields.type.value = latest.type;
    fields.title.value = latest.title;
    fields.purpose.value = latest.purpose;
    fields.body.value = latest.body;
    state.originalBody = latest.body;
    state.initialBodyValue = fields.body.value;
    fields.tags.value = latest.tags.join('，');
    fields.text_to_image.checked = Boolean(latest.text_to_image);
    byId('editor-draft-note').textContent = '已载入当前内容。';
  }
  fields.title.setCustomValidity('');
  fields.body.setCustomValidity('');
  byId('editor-error').textContent = '';
  byId('tags-error').textContent = '';
  byId('image-error').textContent = '';
  updateEditorImage();
  renderEditorConflict();
  fields.title.focus();
}

async function refreshEditingRevision() {
  const previous = state.editing;
  if (!previous) return;
  try {
    const latest = await request('/api/entries/' + encodeURIComponent(previous.id));
    if (state.editing?.id !== previous.id || !editor.open) return;
    state.conflict = { latest };
    upsertEntry(latest);
    render();
    renderEditorConflict();
    byId('editor-error').textContent = '请选择保留草稿或载入当前内容。';
    byId('keep-draft').focus();
  } catch (error) {
    byId('editor-error').textContent = errorMessage(error);
  } finally {
    byId('reload-editor').disabled = false;
  }
}

function showEditorError(error) {
  const conflict = error instanceof ApiError && error.status === 409;
  byId('editor-error').textContent = conflict
    ? error.message + ' 当前修改已保留。'
    : errorMessage(error);
  if (conflict) {
    state.conflict = { latest: null };
    renderEditorConflict();
    retainBrowserDraft();
  }
}

async function saveEntry(event) {
  event.preventDefault();
  if (state.writing || editorImagesAreChecking() || state.conflict) return;
  if (!fields.title.value.trim() || !fields.body.value.trim()) {
    const field = fields.title.value.trim() ? fields.body : fields.title;
    field.setCustomValidity('请输入内容。');
    field.reportValidity();
    return;
  }

  const editing = state.editing;
  const tags = readTags(fields.tags.value);
  const tagsError = byId('tags-error');
  if (tags.length > 32 || tags.some(tag => [...tag].length > 40)) {
    tagsError.textContent = '最多添加 32 个标签，每个标签最多 40 个字符。';
    fields.tags.focus();
    return;
  }
  tagsError.textContent = '';
  if (!validateEditorImages()) return;
  const payload = {
    type: fields.type.value,
    title: fields.title.value.trim(),
    purpose: fields.purpose.value.trim(),
    body: editorBody(),
    tags,
    text_to_image: editorHasImage(),
  };
  if (editing) payload.revision = editing.revision;
  byId('editor-error').textContent = '';
  byId('reload-editor').hidden = true;
  markEditorBusy(true);
  try {
    const path = editing ? '/api/entries/' + encodeURIComponent(editing.id) : '/api/entries';
    async function submit(renewUploads = false) {
      const images = await editorImagesPayload(editing, renewUploads);
      if (images !== undefined) payload.images = images;
      return request(path, { method: editing ? 'PUT' : 'POST', body: payload });
    }
    let entry;
    try {
      entry = await submit();
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 410 && state.images.some(image => image.source))) throw error;
      entry = await submit(true);
    }
    upsertEntry(entry);
    state.selectedId = entry.id;
    revealEntry(entry);
    clearBrowserDraft();
    editor.close();
    render();
    openEntry(entry.id, true);
    announce(editing ? '修改已保存' : '条目已创建');
  } catch (error) {
    showEditorError(error);
  } finally {
    markEditorBusy(false);
  }
}

async function deleteEntry() {
  if (state.writing || state.conflict || !state.editing) return;
  const entry = state.editing;
  if (!await askConfirmation('移到回收站？', '「' + entry.title + '」可以从回收站恢复。', '移到回收站', true)) return;
  markEditorBusy(true);
  try {
    const path = '/api/entries/' + encodeURIComponent(entry.id) + '?revision=' + entry.revision;
    await request(path, { method: 'DELETE' });
    state.entryMutation++;
    state.entries = state.entries.filter(item => item.id !== entry.id);
    variableValues.delete(entry.id);
    clearBrowserDraft();
    editor.close();
    if (entryIdFromLocation() === entry.id) closeDetailLocation();
    state.mobileDetail = false;
    render();
    focusEntry(state.selectedId);
    announce('条目已移到回收站');
  } catch (error) {
    showEditorError(error);
  } finally {
    markEditorBusy(false);
  }
}

function validDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function dateLabel(value) {
  const date = validDate(value);
  return date ? displayDate.format(date) : '';
}

byId('new-entry').addEventListener('click', () => openEditor());
byId('empty-create').addEventListener('click', () => openEditor());
byId('edit-entry').addEventListener('click', () => openEditor(selectedEntry()));
pinEntryButton?.addEventListener('click', toggleEntryPin);
duplicateEntryButton?.addEventListener('click', duplicateSelectedEntry);
pinFilter?.addEventListener('click', () => {
  state.pinOnly = !state.pinOnly;
  render();
  if (pinFilter.hidden) search.focus({ preventScroll: true });
});
byId('mobile-back').addEventListener('click', returnToLibrary);
byId('copy-raw').addEventListener('click', event => {
  const entry = selectedEntry();
  if (entry) copyWithFeedback(event.currentTarget, entry.body, '已复制原文');
});
byId('copy-filled').addEventListener('click', event => {
  const entry = selectedEntry();
  if (entry) copyWithFeedback(event.currentTarget, filledBody(entry), '已复制内容');
});
byId('close-manual-copy').addEventListener('click', () => manualCopy.close());
byId('close-image-viewer').addEventListener('click', () => imageViewer.close());
imageViewer.addEventListener('close', clearImageViewer);
byId('close-editor').addEventListener('click', closeEditor);
byId('cancel-editor').addEventListener('click', closeEditor);
editor.addEventListener('cancel', event => {
  event.preventDefault();
  closeEditor();
});
editor.addEventListener('close', () => {
  if (!editor.open) {
    editorComposing = false;
    releaseImageDraft();
  }
});
form.addEventListener('submit', saveEntry);
form.addEventListener('input', updateRetainedEditor);
form.addEventListener('compositionstart', () => { editorComposing = true; });
form.addEventListener('compositionend', () => { editorComposing = false; });
byId('save-entry').setAttribute('aria-keyshortcuts', 'Meta+S Control+S');
fields.title.addEventListener('input', () => fields.title.setCustomValidity(''));
fields.body.addEventListener('input', () => fields.body.setCustomValidity(''));
fields.tags.addEventListener('input', () => { byId('tags-error').textContent = ''; });
fields.type.addEventListener('change', updateEditorImage);
fields.text_to_image.addEventListener('change', updateEditorImage);
byId('add-image').addEventListener('click', () => {
  if (state.writing || !editorHasImage() || state.images.length >= imageLimit) return;
  const image = newImageRow();
  appendImageRow(image);
  updateRetainedEditor();
  image.controls.model.focus();
});
byId('delete-entry').addEventListener('click', deleteEntry);
byId('reload-editor').addEventListener('click', () => {
  byId('reload-editor').disabled = true;
  refreshEditingRevision();
});
byId('use-current').addEventListener('click', () => resolveEditorConflict(false));
byId('keep-draft').addEventListener('click', () => resolveEditorConflict(true));
byId('list-empty-action').addEventListener('click', event => {
  const action = event.currentTarget.dataset.action;
  if (action === 'retry') loadEntries();
  else if (action === 'clear') clearFilters();
});
byId('overview-retry').addEventListener('click', () => {
  if (!state.loading) loadEntries();
});
search.addEventListener('input', render);
search.addEventListener('compositionstart', () => { searchComposing = true; });
search.addEventListener('compositionend', () => { searchComposing = false; });
clearSearchButton?.addEventListener('pointerdown', event => {
  if (searchComposing) event.preventDefault();
});
clearSearchButton?.addEventListener('click', clearSearch);
const searchShortcut = byId('search-shortcut');
const platform = navigator.userAgentData?.platform || navigator.platform || '';
const shortcutPrefix = /mac|iphone|ipad|ipod/iu.test(platform) ? '⌘ ' : 'Ctrl ';
if (searchShortcut) searchShortcut.textContent = shortcutPrefix + 'K';
for (const hint of document.querySelectorAll('[data-shortcut-key]')) {
  hint.textContent = shortcutPrefix + hint.dataset.shortcutKey;
}
search.setAttribute('aria-keyshortcuts', 'Meta+K Control+K');
tagFilter.addEventListener('change', () => {
  if (tagFilter.value) filterByTag(tagFilter.selectedOptions[0].text);
});
sortOrder.addEventListener('change', () => {
  state.sort = sortOrder.value;
  render();
});
for (const control of document.querySelectorAll('[data-type-filter]')) {
  control.addEventListener('click', () => {
    const type = control.dataset.typeFilter;
    selectView(type);
    if (control.closest('#overview')) document.querySelector('.type-nav [data-type-filter="' + type + '"]')?.focus();
  });
}
list.addEventListener('keydown', event => {
  const current = event.target.closest('.entry-open');
  if (!current || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const row = event.key === 'ArrowUp' ? current.parentElement.previousElementSibling : current.parentElement.nextElementSibling;
  const next = row?.querySelector('.entry-open');
  if (!next) return;
  event.preventDefault();
  if (mobile.matches) next.focus();
  else openEntry(next.dataset.entryId, true);
});
byId('reload-list').addEventListener('click', async () => {
  transferMenu.open = false;
  transferMenu.querySelector('summary').focus();
  if (!state.loading && await loadEntries()) {
    resumeSessionDraft();
    announce('列表已刷新');
  }
});
byId('open-shortcuts')?.addEventListener('click', () => {
  transferMenu.open = false;
  shortcutsDialog.showModal();
  byId('close-shortcuts').focus();
});
byId('close-shortcuts')?.addEventListener('click', () => shortcutsDialog.close());
shortcutsDialog?.addEventListener('close', () => transferMenu.querySelector('summary').focus());
document.addEventListener('click', event => {
  if (transferMenu.open && !transferMenu.contains(event.target)) transferMenu.open = false;
});
document.addEventListener('keydown', event => {
  if (searchComposing || editorComposing || event.isComposing || event.keyCode === 229) return;
  const shortcut = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
    ? event.key.toLowerCase() : '';
  if (shortcut === 's' && editor.open && document.activeElement?.closest('dialog') === editor) {
    event.preventDefault();
    const save = byId('save-entry');
    if (!event.repeat && !save.disabled) form.requestSubmit(save);
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape' && document.activeElement === search && search.value) {
    event.preventDefault();
    clearSearch();
    return;
  }
  if (event.key === 'Escape' && transferMenu.open) {
    transferMenu.open = false;
    transferMenu.querySelector('summary').focus();
  }
  if (event.key === 'Enter' && document.activeElement === search && search.value.trim()
      && !event.repeat && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    const first = visibleEntries()[0];
    if (first) {
      event.preventDefault();
      openEntry(first.id, true);
    }
  }
  if (shortcut === 'k') {
    event.preventDefault();
    if (state.type === 'overview') selectView(state.lastCategory || state.entries[0]?.type || 'prompt');
    if (mobile.matches && state.mobileDetail) returnToLibrary();
    search.focus();
    search.select();
  }
});
mobile.addEventListener('change', event => {
  if (!event.matches && state.mobileDetail) {
    state.mobileDetail = false;
    app.dataset.mobileDetail = 'false';
  }
  if (event.matches) syncEntryLocation();
});

addEventListener('popstate', syncEntryLocation);
addEventListener('hashchange', syncEntryLocation);
loadEntries().then(loaded => {
  if (loaded) resumeSessionDraft();
});
