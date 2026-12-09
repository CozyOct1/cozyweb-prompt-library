'use strict';

const tagsDialog = byId('tags-dialog');
const trashDialog = byId('trash-dialog');
const exampleDialog = byId('example-dialog');
const tagSource = byId('tag-source');
const tagTarget = byId('tag-target');
const tagsStatus = byId('tags-status');
const trashList = byId('trash-list');
const trashStatus = byId('trash-status');
let trashGeneration = 0;
let trashBusy = false;
let updatingTag = false;

function openLibraryTool(dialog) {
  transferMenu.open = false;
  transferMenu.querySelector('summary').focus();
  dialog.showModal();
}

for (const control of document.querySelectorAll('[data-close]')) {
  control.addEventListener('click', () => byId(control.dataset.close).close());
}

function renderTagOptions() {
  const tags = getTags();
  tagSource.replaceChildren(...tags.map(([key, name]) => new Option(name, key)));
  byId('save-tag').disabled = !tags.length;
  tagTarget.disabled = !tags.length;
  tagsStatus.textContent = tags.length ? '' : '有条目使用标签后，即可在这里管理。';
  return tags;
}

byId('open-tags').addEventListener('click', () => {
  byId('tags-form').reset();
  renderTagOptions();
  openLibraryTool(tagsDialog);
});

tagsDialog.addEventListener('cancel', event => {
  if (updatingTag) event.preventDefault();
});

byId('tags-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (updatingTag) return;
  const tags = getTags();
  const from = tags.find(([key]) => key === tagSource.value)?.[1];
  const to = tagTarget.value.trim().replace(/^#/u, '').trim();
  if (!from || !to || from === to) {
    tagsStatus.textContent = '请输入一个不同的标签名称。';
    return;
  }
  if (/[,，、\n]/u.test(to)) {
    tagsStatus.textContent = '标签名称不能包含逗号、顿号或换行。';
    return;
  }
  updatingTag = true;
  try {
    const merging = tags.some(([key]) => key === normalized(to) && key !== normalized(from));
    if (merging && !await askConfirmation('合并标签？', '带有「' + from + '」的条目将改用「' + to + '」。', '合并标签')) return;
    tagsStatus.textContent = '正在更新标签…';
    for (const control of byId('tags-form').querySelectorAll('input,select,button')) control.disabled = true;
    const result = await request('/api/tags/rename', { method: 'POST', body: { from_tag: from, to_tag: to } });
    if (state.tags.delete(normalized(from))) state.tags.add(normalized(to));
    await loadEntries();
    tagTarget.value = '';
    const availableTags = renderTagOptions();
    if (availableTags.some(([key]) => key === normalized(to))) tagSource.value = normalized(to);
    tagsStatus.textContent = '已更新 ' + result.updated + ' 条记录。';
  } catch (error) {
    tagsStatus.textContent = errorMessage(error);
  } finally {
    updatingTag = false;
    tagSource.disabled = false;
    tagTarget.disabled = tagSource.options.length === 0;
    byId('save-tag').disabled = tagTarget.disabled;
    tagsDialog.querySelector('[data-close]').disabled = false;
  }
});

function trashRow(entry) {
  const row = node('li');
  const title = node('div');
  title.append(node('strong', '', entry.title));
  const date = dateLabel(entry.deleted_at);
  title.append(node('p', 'field-status', types[entry.type] + (date ? ' · ' + date : '')));
  const actions = node('div', 'inline-actions');
  const restore = button('button button-neutral', '恢复', () => changeTrashEntry(entry, false));
  restore.setAttribute('aria-label', '恢复「' + entry.title + '」');
  const remove = button('button button-danger-text', '永久删除', () => changeTrashEntry(entry, true));
  remove.setAttribute('aria-label', '永久删除「' + entry.title + '」');
  actions.append(restore, remove);
  row.append(title, actions);
  return row;
}

async function loadTrash() {
  const generation = ++trashGeneration;
  trashStatus.textContent = '正在加载…';
  try {
    const result = await request('/api/trash');
    if (!trashDialog.open || generation !== trashGeneration) return;
    trashList.replaceChildren(...result.entries.map(trashRow));
    trashStatus.textContent = result.entries.length ? '' : '回收站为空。';
  } catch (error) {
    if (trashDialog.open && generation === trashGeneration) trashStatus.textContent = errorMessage(error);
  }
}

async function changeTrashEntry(entry, remove) {
  if (trashBusy) return;
  trashBusy = true;
  try {
    if (remove && !await askConfirmation('永久删除条目？', '「' + entry.title + '」将被永久删除。', '永久删除', true)) return;
    for (const control of trashDialog.querySelectorAll('button')) control.disabled = true;
    trashStatus.textContent = remove ? '正在删除…' : '正在恢复…';
    const path = '/api/trash/' + encodeURIComponent(entry.id);
    if (remove) {
      await request(path + '?revision=' + entry.revision, { method: 'DELETE' });
    } else {
      await request(path + '/restore', { method: 'POST', body: { revision: entry.revision } });
      await loadEntries();
    }
    await loadTrash();
    trashStatus.textContent = (remove ? '已永久删除。' : '已恢复条目。') + (trashList.children.length ? '' : '回收站为空。');
    (trashList.querySelector('button') || trashDialog.querySelector('[data-close]')).focus();
  } catch (error) {
    trashStatus.textContent = errorMessage(error);
  } finally {
    trashBusy = false;
    for (const control of trashDialog.querySelectorAll('button')) control.disabled = false;
    if (trashDialog.open && !trashDialog.contains(document.activeElement)) trashDialog.querySelector('[data-close]').focus();
  }
}

byId('open-trash').addEventListener('click', () => {
  trashList.replaceChildren();
  openLibraryTool(trashDialog);
  loadTrash();
});
trashDialog.addEventListener('cancel', event => {
  if (trashBusy) event.preventDefault();
});

function renderExample() {
  const subject = byId('example-subject').value.trim() || '{{主题}}';
  byId('example-preview').textContent = '请用三句话介绍' + subject + '。\n\n第一句说明它是什么，第二句写一个具体细节，第三句邀请读者进一步了解。';
}

byId('empty-example').addEventListener('click', () => {
  renderExample();
  byId('example-status').textContent = '';
  exampleDialog.showModal();
});
byId('example-subject').addEventListener('input', renderExample);
byId('copy-example').addEventListener('click', () => {
  copyText(byId('example-preview').textContent, '已复制示例。', byId('example-status'));
});
