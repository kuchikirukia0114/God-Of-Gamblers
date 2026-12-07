/**
 * world-book-settings.js —— 世界书板块（四级视图 + 酒馆/JSON导入 + 拖拽排序）
 *
 * 【模块职责】
 * 1. books 视图：展示 IndexedDB 中的所有世界书，支持从酒馆导入、本地多选 JSON 导入、
 *    新建世界书与删除世界书。
 * 2. entries 视图：展示指定世界书内的条目列表，支持常驻蓝灯（#73b7ff）/ 关键词绿灯（#8fd98f）
 *    一键切换、启用开关与长按 120ms 拖拽调整条目顺序。
 * 3. entry 视图：编辑单个条目的名称、触发模式、触发关键词（支持「文本 / 标签」双模式切换）
 *    与正文内容。
 * 4. preview 视图：按顺序预览当前世界书中所有已启用常驻条目的合并结果。
 */

import { settingsStore } from '../settings-store.js';
import { showSaveFeedback } from '../save-feedback.mjs';
import { worldBookStore } from '../worldbook-store.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;
window.Casino2dWorldBookStore = worldBookStore;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const LOCAL_WORLD_BOOKS = [];
const MODES = ['books', 'entries', 'entry', 'preview'];

const state = {
  loading: false,
  loaded: false,
  books: [],
  storedBooks: [],
  localBooks: [],
  keywordViewMode: 'text',
  editingKeywordIndex: -1,
  entryDraft: null,
  previewReturnMode: 'entries',
  previewScope: 'book',
  importModalOpen: false,
  importOptions: [],
  importOptionsLoaded: false,
  importOptionsLoading: false,
  importMessage: '',
  importingIds: new Set(),
};
let dragState = null;

function getStore() {
  return window.Casino2dWorldBookStore || null;
}

async function loadStoredBooks() {
  const store = getStore();
  if (!store?.getAll) return [];
  const rows = await store.getAll().catch(() => []);
  return rows.map((row) => normalizeBookPayload({ id: row.id, name: row.name, scope: 'import', raw: row.raw, source: 'import' }));
}

function persistBook(book) {
  const store = getStore();
  if (!store?.put || book?.source !== 'import') return Promise.resolve(false);
  return store.put({ id: book.id, name: book.name, raw: book.rawPayload || book.rawBook || null }).catch(() => false);
}

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function getWorldBookApi() {
  return window.Casino2dSillyTavern?.worldBook || window.SillyAssistantSillyTavern?.worldBook || null;
}

function getRequestHeaders() {
  try {
    const context = getWorldBookApi()?.getSillyTavernContext?.();
    return typeof context?.getRequestHeaders === 'function' ? context.getRequestHeaders() || {} : {};
  } catch {
    return {};
  }
}

function getScopeLabel(scope = '') {
  const value = String(scope || '').trim().toLowerCase();
  if (value === 'chat') return '聊天绑定';
  if (value === 'character') return '角色绑定';
  return '全局世界书';
}

function makeImportedSillyBookId(option = {}) {
  const id = String(option?.id || '').trim();
  const scope = String(option?.scope || 'global').trim() || 'global';
  const ownerId = String(option?.ownerId || '').trim();
  const name = String(option?.name || '').trim();
  return `import:sillytavern:${id || `${scope}:${ownerId}:${name}`}`;
}

function normalizeSillyImportOption(option, index = 0) {
  const name = String(option?.name || '').trim();
  if (!name) return null;
  const scope = String(option?.scope || 'global').trim() || 'global';
  const ownerId = String(option?.ownerId || '').trim();
  const id = String(option?.id || `${scope}:${ownerId}:${name || index}`).trim();
  return {
    id,
    importedId: makeImportedSillyBookId({ ...option, id, name, scope, ownerId }),
    name,
    scope,
    ownerId,
    source: String(option?.source || 'sillytavern').trim() || 'sillytavern',
  };
}

function getEntryName(entry, fallback = '') {
  return String(entry?.comment || entry?.name || entry?.memo || entry?.key?.[0] || fallback || `条目 ${entry?.uid ?? ''}`).trim() || `条目 ${entry?.uid ?? ''}`;
}

function normalizeKeywords(values) {
  return Array.isArray(values)
    ? values.map((value) => String(value || '').trim()).filter(Boolean)
    : [];
}

function getEntryColor(entry) {
  return entry?.constant === true ? 'blue' : 'green';
}

function sortEntries(entries) {
  return entries.slice().sort((left, right) => {
    const leftOrder = toNumber(left.order, 100);
    const rightOrder = toNumber(right.order, 100);
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    const leftDisplay = toNumber(left.displayIndex, Number.MAX_SAFE_INTEGER);
    const rightDisplay = toNumber(right.displayIndex, Number.MAX_SAFE_INTEGER);
    if (leftDisplay !== rightDisplay) return leftDisplay - rightDisplay;
    return toNumber(left.uid, 0) - toNumber(right.uid, 0);
  });
}

function normalizeTavernEntries(rawBook) {
  const rawEntries = rawBook?.entries;
  if (!rawEntries) return [];
  const sourceEntries = Array.isArray(rawEntries)
    ? rawEntries
    : Object.keys(rawEntries).map((key) => {
        const entry = rawEntries[key] || {};
        entry.index = Number(key);
        entry.__worldBookSourceKey = key;
        return entry;
      });

  return sortEntries(
    sourceEntries
      .filter((entry) => entry && entry.disable !== true)
      .filter((entry) => entry.constant === true || entry.constant === false)
      .map((entry, index) => {
        const uid = Number.isFinite(Number(entry.uid)) ? Number(entry.uid) : (Number.isFinite(Number(entry.index)) ? Number(entry.index) : index);
        const color = getEntryColor(entry);
        const role = ['system', 'user', 'assistant'].includes(String(entry.role || '').trim())
          ? String(entry.role).trim()
          : (toNumber(entry.position, 0) === 1 ? 'user' : 'system');
        return {
          uid,
          id: String(uid),
          color,
          role,
          name: getEntryName(entry, `条目 ${uid}`),
          content: String(entry.content || '').trim(),
          key: normalizeKeywords(entry.key),
          keysecondary: normalizeKeywords(entry.keysecondary || entry.secondaryKey || entry.secondary_keys),
          order: toNumber(entry.order, 100),
          displayIndex: toNumber(entry.displayIndex, index),
          sourceKey: entry.__worldBookSourceKey,
          raw: entry,
        };
      })
  );
}

function normalizeRpgLikeEntries(rawBook) {
  const constants = Array.isArray(rawBook?.constantEntries) ? rawBook.constantEntries : [];
  const dynamics = Array.isArray(rawBook?.dynamicEntries) ? rawBook.dynamicEntries : [];
  return [...constants.map((entry, index) => ({ entry, index, color: 'blue' })), ...dynamics.map((entry, index) => ({ entry, index, color: 'green' }))]
    .map(({ entry, index, color }) => ({
      uid: index,
      id: `${color}:${entry?.id || index}`,
      color,
      role: 'system',
      name: String(entry?.name || `条目 ${index + 1}`).trim(),
      content: Array.isArray(entry?.blocks) ? entry.blocks.map((block) => String(block?.text || '').trim()).filter(Boolean).join('\n\n') : '',
      key: [],
      keysecondary: [],
      order: 100,
      displayIndex: index,
      raw: entry,
    }));
}

function normalizeBookPayload({ id = '', name = '', scope = '', raw = null, source = '' } = {}) {
  const rawBook = raw?.worldBook && typeof raw.worldBook === 'object' ? raw.worldBook : raw;
  const entries = normalizeTavernEntries(rawBook);
  const fallbackEntries = entries.length ? entries : normalizeRpgLikeEntries(rawBook);
  return {
    id: String(id || `${scope || 'worldbook'}:${name}`).trim(),
    name: String(rawBook?.name || name || '未命名世界书').trim(),
    scope: String(scope || raw?.scope || 'global').trim() || 'global',
    source: String(source || scope || 'unknown').trim() || 'unknown',
    rawPayload: raw,
    rawBook,
    entries: fallbackEntries,
  };
}

async function loadLocalBooks() {
  const books = [];
  for (const item of LOCAL_WORLD_BOOKS) {
    try {
      const response = await fetch(item.path, { headers: { Accept: 'application/json' } });
      if (!response.ok) continue;
      const raw = await response.json();
      books.push(normalizeBookPayload({ ...item, raw, source: 'local' }));
    } catch {}
  }
  return books;
}

async function fetchSillyTavernWorldBook(option) {
  const name = String(option?.name || '').trim();
  if (!name) return null;
  try {
    const response = await fetch('/api/worldinfo/get', {
      method: 'POST',
      headers: { ...getRequestHeaders(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (response.ok) return await response.json();
  } catch {}
  try {
    const result = await getWorldBookApi()?.getWorldBook?.(name, { scope: option.scope });
    if (result?.worldBook) return result;
  } catch {}
  return null;
}

async function loadSillyTavernImportOptions(page, force = false) {
  if (state.importOptionsLoading) return;
  if (state.importOptionsLoaded && !force) {
    renderSillyTavernImportModal(page);
    return;
  }
  const api = getWorldBookApi();
  if (!api?.listWorldBooks) {
    state.importOptions = [];
    state.importOptionsLoaded = true;
    state.importMessage = '当前环境没有提供酒馆世界书接口。';
    renderSillyTavernImportModal(page);
    return;
  }
  state.importOptionsLoading = true;
  state.importMessage = '';
  renderSillyTavernImportModal(page);
  try {
    const listed = await api.listWorldBooks();
    const seen = new Set();
    state.importOptions = (Array.isArray(listed?.options) ? listed.options : [])
      .map((option, index) => normalizeSillyImportOption({ ...option, source: listed?.source || option?.source || 'sillytavern' }, index))
      .filter((option) => {
        if (!option || seen.has(option.id)) return false;
        seen.add(option.id);
        return true;
      });
    state.importOptionsLoaded = true;
    if (!state.importOptions.length) state.importMessage = '没有从酒馆读取到世界书列表。';
  } catch (error) {
    state.importOptions = [];
    state.importOptionsLoaded = true;
    state.importMessage = `读取失败：${error?.message || error || '未知错误'}`;
  } finally {
    state.importOptionsLoading = false;
    renderSillyTavernImportModal(page);
  }
}

function mergeBooks() {
  const seen = new Set();
  state.books = [...state.storedBooks, ...state.localBooks].filter((book) => {
    const id = String(book.id || book.name || '').trim();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function loadBooks() {
  if (state.loading) return;
  state.loading = true;
  try {
    const [storedBooks, localBooks] = await Promise.all([
      loadStoredBooks().catch(() => []),
      loadLocalBooks().catch(() => []),
    ]);
    state.storedBooks = storedBooks;
    state.localBooks = localBooks;
    mergeBooks();
    state.loaded = true;
  } finally {
    state.loading = false;
  }
}

function getSelectedBookId(page) {
  const id = String(page?.dataset?.worldbookSelectedBook || '').trim();
  return state.books.some((book) => book.id === id) ? id : '';
}

function getSelectedBook(page) {
  const id = getSelectedBookId(page);
  return state.books.find((book) => book.id === id) || null;
}

function getSelectedEntryId(page) {
  const book = getSelectedBook(page);
  const id = String(page?.dataset?.worldbookSelectedEntry || '').trim();
  return book?.entries.some((entry) => entry.id === id) ? id : '';
}

function getSelectedEntry(page) {
  const book = getSelectedBook(page);
  const id = getSelectedEntryId(page);
  return book?.entries.find((entry) => entry.id === id) || null;
}

function setSelectedBook(page, id) {
  const exists = state.books.some((book) => book.id === id);
  if (exists) page.dataset.worldbookSelectedBook = id;
  else delete page.dataset.worldbookSelectedBook;
  return exists;
}

function setSelectedEntry(page, id) {
  const book = getSelectedBook(page);
  const exists = Boolean(book?.entries.some((entry) => entry.id === id));
  if (exists) page.dataset.worldbookSelectedEntry = id;
  else delete page.dataset.worldbookSelectedEntry;
  return exists;
}

function setMode(page, mode = 'books') {
  if (!page) return false;
  const normalized = MODES.includes(mode) ? mode : 'books';
  page.dataset.worldbookMode = normalized;
  page.dataset.csPresetMode = normalized === 'entry' ? 'blockEdit' : (normalized === 'preview' ? 'preview' : (normalized === 'entries' ? 'edit' : 'list'));
  const namePanel = page.querySelector('[data-worldbook-name-panel]');
  const keywordPanel = page.querySelector('[data-worldbook-keyword-panel]');
  if (namePanel) namePanel.hidden = normalized === 'books';
  if (keywordPanel) keywordPanel.hidden = normalized !== 'entry';
  renderActions(page);
  return true;
}

function ensureListScroll(page) {
  const panel = page?.querySelector('[data-worldbook-block-panel]');
  if (!panel) return null;
  let scroll = panel.querySelector('[data-worldbook-list-scroll]');
  if (!scroll || !scroll.isConnected || panel.querySelector('.cs-preset-preview-block')) {
    panel.innerHTML = '<div class="cs-preset-block-list-scroll" data-worldbook-list-scroll></div>';
    scroll = panel.querySelector('[data-worldbook-list-scroll]');
  }
  return scroll;
}

function renderBooks(page) {
  const scroll = ensureListScroll(page);
  if (!scroll) return false;
  const selectedId = getSelectedBookId(page);
  scroll.innerHTML = state.books.length ? state.books.map((book) => `
    <button class="cs-preset-card ${book.id === selectedId ? 'is-selected' : ''}" type="button" data-worldbook-book="${esc(book.id)}">
      <span class="cs-preset-card__name">${esc(book.name)}</span>
      ${book.source === 'import' ? `<span class="cs-preset-card__delete" role="button" tabindex="0" data-worldbook-book-delete="${esc(book.id)}" aria-label="移除导入的世界书">×</span>` : ''}
    </button>`).join('') : '';
  if (!state.books.length) {
    delete page.dataset.worldbookSelectedBook;
    delete page.dataset.worldbookSelectedEntry;
  }
  renderActions(page);
  return true;
}

function renderEntries(page) {
  const book = getSelectedBook(page);
  const namePanel = page?.querySelector('[data-worldbook-name-panel]');
  const scroll = ensureListScroll(page);
  if (!book || !namePanel || !scroll) return false;
  const selectedEntryId = getSelectedEntryId(page);
  namePanel.innerHTML = `<span class="cs-preset-browser-title">${esc(book.name)}</span>`;
  scroll.innerHTML = book.entries.length ? book.entries.map((entry, index) => `
    <button class="cs-preset-block-card ${entry.enabled === false ? 'is-disabled' : ''} ${entry.id === selectedEntryId ? 'is-selected' : ''}" type="button" data-worldbook-entry="${esc(entry.id)}" data-worldbook-entry-index="${index}">
      <span class="cs-preset-block-card__main">
        <span class="cs-preset-block-card__name cs-worldbook-entry-name--${entry.color}">${esc(entry.name)}</span>
        <span class="cs-preset-block-card__meta">
          <span class="cs-preset-block-card__role cs-preset-block-card__role--${entry.role}">${entry.role}</span>
        </span>
      </span>
      <span class="cs-preset-switch ${entry.enabled !== false ? 'is-on' : ''}" role="switch" aria-checked="${entry.enabled !== false}" aria-label="切换条目启用状态" data-worldbook-entry-switch>
        <span class="cs-preset-switch__track"><span class="cs-preset-switch__thumb"></span></span>
      </span>
    </button>`).join('') : '';
  renderActions(page);
  return true;
}

function parseKeywords(value) {
  const seen = new Set();
  return String(value || '')
    .split(/[,，\n\r]+/)
    .map((keyword) => keyword.trim())
    .filter((keyword) => {
      const key = keyword.toLocaleLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function serializeKeywords(keywords) {
  return keywords.join('，').slice(0, 500);
}

function getKeywordText() {
  return state.entryDraft ? serializeKeywords([...state.entryDraft.key, ...state.entryDraft.keysecondary]) : '';
}

function setKeywordText(value) {
  if (!state.entryDraft) return false;
  state.entryDraft.key = parseKeywords(value);
  state.entryDraft.keysecondary = [];
  return true;
}

function addKeyword(page, value) {
  const additions = parseKeywords(value);
  if (!additions.length || !state.entryDraft) return false;
  setKeywordText(`${getKeywordText()}，${additions.join('，')}`);
  renderKeywordEditor(page, { focusAdd: true });
  return true;
}

function commitKeywordEdit(page, index, value) {
  if (!state.entryDraft) return false;
  const keywords = parseKeywords(getKeywordText());
  if (!Number.isInteger(index) || index < 0 || index >= keywords.length) return false;
  const replacement = String(value || '').trim();
  if (replacement) keywords[index] = replacement;
  else keywords.splice(index, 1);
  setKeywordText(keywords.join('，'));
  state.editingKeywordIndex = -1;
  renderKeywordEditor(page);
  return true;
}

function renderKeywordEditor(page, options = {}) {
  const keywordPanel = page?.querySelector('[data-worldbook-keyword-panel]');
  if (!keywordPanel || !state.entryDraft) return false;
  const editable = state.entryDraft.editable === true;
  const mode = state.keywordViewMode === 'tags' ? 'tags' : 'text';
  const keywords = parseKeywords(getKeywordText());
  if (state.editingKeywordIndex >= keywords.length) state.editingKeywordIndex = -1;
  keywordPanel.setAttribute('aria-label', '触发关键词');
  keywordPanel.classList.toggle('is-text-mode', mode === 'text');
  keywordPanel.classList.toggle('is-tags-mode', mode === 'tags');
  keywordPanel.innerHTML = `
    <button class="cs-dynamic-keyword-mode is-${mode}" type="button" data-worldbook-keyword-mode aria-label="切换关键词显示模式">${mode === 'text' ? '文本' : '标签'}</button>
    <div class="cs-dynamic-keyword-content">
      ${mode === 'text'
        ? `<input class="cs-dynamic-keyword-input" type="text" maxlength="500" spellcheck="false" placeholder="触发关键词（多个关键词用逗号分隔）" value="${esc(getKeywordText())}" data-worldbook-keyword-input aria-label="触发关键词" ${editable ? '' : 'readonly'}>`
        : `<div class="cs-dynamic-keyword-tags" data-worldbook-keyword-tags>
          ${keywords.map((keyword, index) => `<span class="cs-dynamic-keyword-tag ${state.editingKeywordIndex === index ? 'is-editing' : ''}">
            ${state.editingKeywordIndex === index
              ? `<input class="cs-dynamic-keyword-tag-input" type="text" maxlength="80" spellcheck="false" value="${esc(keyword)}" data-worldbook-keyword-edit-input="${index}" aria-label="编辑关键词 ${esc(keyword)}">`
              : `<button class="cs-dynamic-keyword-tag-label" type="button" data-worldbook-keyword-edit="${index}" aria-label="编辑关键词 ${esc(keyword)}">${esc(keyword)}</button>`}
            <button type="button" data-worldbook-keyword-remove="${index}" aria-label="删除关键词 ${esc(keyword)}">×</button></span>`).join('')}
          ${editable ? `<input class="cs-dynamic-keyword-add" type="text" maxlength="80" spellcheck="false" placeholder="＋添加关键词" data-worldbook-keyword-add aria-label="添加关键词">` : ''}
        </div>`}
    </div>`;
  const addInput = keywordPanel.querySelector('[data-worldbook-keyword-add]');
  addInput?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ',' && event.key !== '，') return;
    event.preventDefault();
    addKeyword(page, addInput.value);
  });
  addInput?.addEventListener('blur', () => {
    if (addInput.value.trim()) addKeyword(page, addInput.value);
  }, { once: true });
  const editInput = keywordPanel.querySelector('[data-worldbook-keyword-edit-input]');
  editInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      state.editingKeywordIndex = -1;
      renderKeywordEditor(page);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    commitKeywordEdit(page, Number(editInput.getAttribute('data-worldbook-keyword-edit-input')), editInput.value);
  });
  editInput?.addEventListener('blur', () => {
    if (state.editingKeywordIndex >= 0) {
      commitKeywordEdit(page, Number(editInput.getAttribute('data-worldbook-keyword-edit-input')), editInput.value);
    }
  }, { once: true });
  if (options.focusAdd) requestAnimationFrame(() => keywordPanel.querySelector('[data-worldbook-keyword-add]')?.focus());
  if (options.focusEdit) requestAnimationFrame(() => {
    const input = keywordPanel.querySelector('[data-worldbook-keyword-edit-input]');
    input?.focus();
    input?.select();
  });
  return true;
}

function renderEntryDetail(page) {
  const book = getSelectedBook(page);
  const entry = getSelectedEntry(page);
  const namePanel = page?.querySelector('[data-worldbook-name-panel]');
  const panel = page?.querySelector('[data-worldbook-block-panel]');
  if (!book || !entry || !namePanel || !panel) return false;
  const editable = book.source === 'import';
  state.entryDraft = {
    ...entry,
    name: String(entry.name || ''),
    role: String(entry.role || 'system'),
    key: [...entry.key],
    keysecondary: [...entry.keysecondary],
    content: String(entry.content || ''),
    editable,
  };
  state.keywordViewMode = 'text';
  state.editingKeywordIndex = -1;
  namePanel.innerHTML = `
    <input class="cs-preset-name-input cs-worldbook-entry-name--${entry.color}" type="text" maxlength="80" spellcheck="false" value="${esc(entry.name)}" data-worldbook-entry-name aria-label="条目名称" ${editable ? '' : 'readonly'}>
    <button class="cs-preset-role-toggle cs-preset-role-toggle--${esc(entry.role)}" type="button" data-worldbook-entry-role aria-label="切换消息角色" ${editable ? '' : 'disabled'}>${esc(entry.role)}</button>`;
  panel.innerHTML = `<div class="cs-preset-block-editor">
    <textarea class="cs-preset-block-textarea" spellcheck="false" placeholder="块内容" data-worldbook-entry-text ${editable ? '' : 'readonly'}>${esc(entry.content || '')}</textarea>
  </div>`;
  renderKeywordEditor(page);
  renderActions(page);
  return true;
}

function renderPreview(page) {
  const book = getSelectedBook(page);
  const namePanel = page?.querySelector('[data-worldbook-name-panel]');
  const panel = page?.querySelector('[data-worldbook-block-panel]');
  if (!book || !namePanel || !panel) return false;
  if (state.previewScope === 'entry') {
    const entry = getSelectedEntry(page);
    if (!entry) return false;
    const draft = state.entryDraft || entry;
    const title = String(draft.name || entry.name || '');
    const role = String(draft.role || entry.role || 'system');
    const content = String(draft.content || entry.content || '');
    namePanel.innerHTML = `<h3 class="cs-preset-preview-title cs-worldbook-entry-name--${entry.color}">${esc(title)}</h3>`;
    panel.innerHTML = `<div class="cs-preset-preview-body"><div class="cs-preset-preview-text">
      <section class="cs-preset-preview-block">
        <h4 class="cs-preset-preview-block-name cs-preset-preview-block-name--${esc(role)}">${esc(title)}</h4>
        <pre class="cs-preset-preview-block-content">${esc(content)}</pre>
      </section>
    </div></div>`;
  } else {
    namePanel.innerHTML = `<h3 class="cs-preset-preview-title">${esc(book.name)}</h3>`;
    const blocks = book.entries.filter((entry) => entry.enabled !== false);
    panel.innerHTML = `<div class="cs-preset-preview-body"><div class="cs-preset-preview-text">
      ${blocks.map((entry) => `<section class="cs-preset-preview-block">
        <h4 class="cs-preset-preview-block-name cs-preset-preview-block-name--${esc(entry.role)}">${esc(entry.name)}</h4>
        <pre class="cs-preset-preview-block-content">${esc(entry.content || '')}</pre>
      </section>`).join('<div class="cs-preset-preview-separator"></div>')}
    </div></div>`;
  }
  renderActions(page);
  return true;
}

function getSillyTavernImportModal(page) {
  return page?.querySelector('[data-worldbook-st-import-modal]') || null;
}

function isSillyTavernOptionImported(option) {
  const importedId = String(option?.importedId || makeImportedSillyBookId(option)).trim();
  return !!importedId && state.storedBooks.some((book) => book.id === importedId);
}

function renderSillyTavernImportModal(page) {
  const modal = getSillyTavernImportModal(page);
  if (!modal) return false;
  modal.hidden = !state.importModalOpen;
  if (!state.importModalOpen) return true;
  const message = String(state.importMessage || '').trim();
  const cards = state.importOptions.map((option) => {
    const imported = isSillyTavernOptionImported(option);
    const importing = state.importingIds.has(option.id);
    return `<article class="cs-worldbook-import-card" data-worldbook-st-import-card="${esc(option.id)}">
      <div class="cs-worldbook-import-card__main">
        <strong class="cs-worldbook-import-card__name">${esc(option.name)}</strong>
        <span class="cs-worldbook-import-card__meta">${esc(getScopeLabel(option.scope))}${option.ownerId ? ` · ${esc(option.ownerId)}` : ''}</span>
      </div>
      <button class="cs-btn" type="button" data-worldbook-st-import="${esc(option.id)}" ${imported || importing ? 'disabled' : ''}>${importing ? '导入中' : (imported ? '已导入' : '导入')}</button>
    </article>`;
  }).join('');
  modal.innerHTML = `
    <section class="cs-worldbook-import-dialog" role="dialog" aria-modal="true" aria-label="从酒馆导入世界书">
      <div class="cs-worldbook-import-body">
        ${state.importOptionsLoading
          ? '<div class="cs-preset-empty">正在读取酒馆世界书列表……</div>'
          : (cards || `<div class="cs-preset-empty">${esc(message || '暂无可导入的酒馆世界书')}</div>`)}
      </div>
      <footer class="cs-worldbook-import-footer">
        <span class="cs-worldbook-import-message">${esc(cards ? message : '')}</span>
        <button class="cs-btn" type="button" data-worldbook-import-action="close">关闭</button>
      </footer>
    </section>`;
  return true;
}

function openSillyTavernImportModal(page) {
  if (!page) return false;
  state.importModalOpen = true;
  renderSillyTavernImportModal(page);
  void loadSillyTavernImportOptions(page);
  return true;
}

function closeSillyTavernImportModal(page) {
  state.importModalOpen = false;
  state.importMessage = '';
  renderSillyTavernImportModal(page);
  return true;
}

async function importSillyTavernBook(page, optionId) {
  const option = state.importOptions.find((item) => item.id === optionId);
  if (!option || state.importingIds.has(option.id)) return false;
  const store = getStore();
  if (!store?.put) {
    state.importMessage = '当前环境不支持 IndexedDB，无法保存导入结果。';
    renderSillyTavernImportModal(page);
    return false;
  }
  state.importingIds.add(option.id);
  state.importMessage = `正在导入：${option.name}`;
  renderSillyTavernImportModal(page);
  try {
    const raw = await fetchSillyTavernWorldBook(option);
    if (!raw) throw new Error('没有读取到世界书内容');
    const importedId = option.importedId || makeImportedSillyBookId(option);
    const book = normalizeBookPayload({ id: importedId, name: option.name, scope: 'import', raw, source: 'import' });
    await store.put({ id: importedId, name: book.name, raw, source: 'sillytavern', originalId: option.id, originalScope: option.scope, importedAt: Date.now() });
    state.storedBooks = [book, ...state.storedBooks.filter((item) => item.id !== importedId)];
    mergeBooks();
    setSelectedBook(page, importedId);
    delete page.dataset.worldbookSelectedEntry;
    state.importMessage = `已导入：${book.name}`;
    renderBooks(page);
  } catch (error) {
    state.importMessage = `导入失败：${error?.message || error || '未知错误'}`;
  } finally {
    state.importingIds.delete(option.id);
    renderSillyTavernImportModal(page);
  }
  return true;
}

function renderActions(page) {
  const actions = page?.querySelector('[data-worldbook-actions]');
  if (!actions) return false;
  const mode = String(page.dataset.worldbookMode || 'books');
  if (mode === 'entry') {
    const editable = state.entryDraft?.editable === true;
    actions.innerHTML = `
      ${editable ? `<button class="cs-btn cs-btn--primary" type="button" data-worldbook-action="save-entry">保存</button>` : ''}
      <button class="cs-btn" type="button" data-worldbook-action="preview-entry">预览</button>
      <button class="cs-btn" type="button" data-worldbook-action="back-entries">返回</button>`;
    return true;
  }
  if (mode === 'preview') {
    actions.innerHTML = `<button class="cs-btn" type="button" data-worldbook-action="back-preview">返回</button>`;
    return true;
  }
  if (mode === 'entries') {
    actions.innerHTML = `
      <button class="cs-btn" type="button" data-worldbook-action="preview-book">预览</button>
      <button class="cs-btn" type="button" data-worldbook-action="back-books">返回</button>`;
    return true;
  }
  actions.innerHTML = `
    <button class="cs-btn cs-worldbook-import-from-tavern-btn" type="button" data-worldbook-action="open-st-import">从酒馆导入</button>
    <button class="cs-btn" type="button" data-worldbook-action="import-file">导入文件</button>
    <button class="cs-btn cs-btn--primary" type="button" data-worldbook-action="open-book">查看</button>`;
  return true;
}

function openEntries(page) {
  const book = getSelectedBook(page);
  if (!book) return false;
  delete page.dataset.worldbookSelectedEntry;
  state.entryDraft = null;
  setMode(page, 'entries');
  renderEntries(page);
  return true;
}

function openEntry(page) {
  const entry = getSelectedEntry(page);
  if (!entry) return false;
  setMode(page, 'entry');
  renderEntryDetail(page);
  return true;
}

function openPreview(page, scope = 'book') {
  const book = getSelectedBook(page);
  if (!book) return false;
  if (scope === 'entry' && !getSelectedEntry(page)) return false;
  state.previewReturnMode = String(page.dataset.worldbookMode || 'entries');
  state.previewScope = scope === 'entry' ? 'entry' : 'book';
  setMode(page, 'preview');
  renderPreview(page);
  return true;
}

async function saveEntry(page, button) {
  if (button.disabled) return false;
  const book = getSelectedBook(page);
  const entry = getSelectedEntry(page);
  if (!book || !entry || !state.entryDraft || state.entryDraft.editable !== true) return false;
  entry.name = String(state.entryDraft.name || '').trim() || entry.name;
  entry.role = ['system', 'user', 'assistant'].includes(String(state.entryDraft.role || '').trim()) ? String(state.entryDraft.role).trim() : 'system';
  entry.key = [...state.entryDraft.key];
  entry.keysecondary = [...state.entryDraft.keysecondary];
  entry.content = String(state.entryDraft.content || '');
  if (entry.raw && typeof entry.raw === 'object') {
    entry.raw.comment = entry.name;
    entry.raw.role = entry.role;
    entry.raw.key = [...entry.key];
    entry.raw.keysecondary = [...entry.keysecondary];
    entry.raw.content = entry.content;
  }
  button.disabled = true;
  try {
    const saved = (await persistBook(book)) !== false;
    if (getSelectedBook(page) === book && getSelectedEntry(page) === entry) {
      showSaveFeedback(button, saved);
    }
    return saved;
  } finally {
    button.disabled = false;
  }
}

function toggleEntry(page, id) {
  const book = getSelectedBook(page);
  const entry = book?.entries.find((item) => item.id === id);
  if (!entry) return false;
  entry.enabled = entry.enabled === false;
  if (entry.raw && typeof entry.raw === 'object') entry.raw.disable = entry.enabled === false;
  if (book.source === 'import') void persistBook(book);
  renderEntries(page);
  return true;
}

function applyEntryOrderToRaw(book) {
  if (!book?.rawBook?.entries) return false;
  book.entries.forEach((entry, index) => {
    entry.order = index;
    entry.displayIndex = index;
    if (entry.raw && typeof entry.raw === 'object') {
      entry.raw.order = index;
      entry.raw.displayIndex = index;
    }
  });
  return true;
}

function reorderEntries(page, fromIndex, toIndex) {
  const book = getSelectedBook(page);
  if (!book || !Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return false;
  if (fromIndex < 0 || fromIndex >= book.entries.length) return false;
  const targetIndex = Math.max(0, Math.min(toIndex, book.entries.length - 1));
  if (targetIndex === fromIndex) return false;
  const entries = book.entries.slice();
  const [moved] = entries.splice(fromIndex, 1);
  entries.splice(targetIndex, 0, moved);
  book.entries = entries;
  applyEntryOrderToRaw(book);
  if (book.source === 'import') void persistBook(book);
  renderEntries(page);
  return true;
}

function cleanupEntryDrag() {
  if (!dragState) return;
  clearTimeout(dragState.timer);
  dragState.source?.classList.remove('is-dragging-source');
  dragState.ghost?.remove();
  dragState.placeholder?.remove();
  const docs = new Set([document, dragState.doc, dragState.source?.ownerDocument].filter(Boolean));
  docs.forEach((doc) => {
    doc.removeEventListener('pointermove', dragState.onMove);
    doc.removeEventListener('pointerup', dragState.onUp);
    doc.removeEventListener('pointercancel', dragState.onCancel);
  });
  dragState = null;
}

function moveEntryDragGhost(event) {
  if (!dragState?.ghost) return;
  dragState.ghost.style.left = `${event.clientX - dragState.offsetX}px`;
  dragState.ghost.style.top = `${event.clientY - dragState.offsetY}px`;
}

function updateEntryDropPlaceholder(event) {
  if (!dragState?.placeholder || !dragState.list) return;
  const cards = Array.from(dragState.list.querySelectorAll('[data-worldbook-entry]'))
    .filter((card) => card !== dragState.source && !card.classList.contains('is-drag-ghost'));
  let placed = false;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (event.clientY < rect.top + rect.height / 2) {
      dragState.list.insertBefore(dragState.placeholder, card);
      placed = true;
      break;
    }
  }
  if (!placed) dragState.list.appendChild(dragState.placeholder);
}

function startEntryDrag(event, card, list) {
  const doc = card.ownerDocument || document;
  const rect = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  const placeholder = doc.createElement('div');
  ghost.classList.add('is-drag-ghost');
  ghost.removeAttribute('data-worldbook-entry');
  ghost.style.position = 'fixed';
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.zIndex = '2147483600';
  ghost.style.pointerEvents = 'none';
  placeholder.className = 'cs-preset-block-drop-placeholder';
  placeholder.style.height = `${rect.height}px`;
  card.classList.add('is-dragging-source');
  list.insertBefore(placeholder, card.nextSibling);
  doc.body.appendChild(ghost);
  Object.assign(dragState, {
    dragging: true,
    ghost,
    placeholder,
    doc,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
  });
  moveEntryDragGhost(event);
}

function getEntryPlaceholderIndex(list, placeholder) {
  return Array.from(list.children)
    .filter((node) => node === placeholder || node.matches?.('[data-worldbook-entry]'))
    .indexOf(placeholder);
}

function bindEntryLongPressDrag(host, page) {
  host.addEventListener('pointerdown', (event) => {
    if (String(page.dataset.worldbookMode || 'books') !== 'entries') return;
    if (event.button != null && event.button !== 0) return;
    if (event.target.closest('[data-worldbook-entry-switch]')) return;
    const card = event.target.closest('[data-worldbook-entry]');
    if (!card) return;
    const list = card.closest('[data-worldbook-list-scroll]');
    if (!list) return;
    cleanupEntryDrag();
    const startX = event.clientX;
    const startY = event.clientY;
    const fromIndex = Number(card.getAttribute('data-worldbook-entry-index'));
    const onMove = (moveEvent) => {
      if (!dragState) return;
      const moved = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
      if (!dragState.dragging && moved > 8) {
        clearTimeout(dragState.timer);
        cleanupEntryDrag();
        return;
      }
      if (dragState.dragging) {
        moveEntryDragGhost(moveEvent);
        updateEntryDropPlaceholder(moveEvent);
        moveEvent.preventDefault();
      }
    };
    const onUp = (upEvent) => {
      if (!dragState) return;
      if (dragState.dragging) {
        updateEntryDropPlaceholder(upEvent);
        let toIndex = getEntryPlaceholderIndex(dragState.list, dragState.placeholder);
        if (toIndex > fromIndex) toIndex -= 1;
        cleanupEntryDrag();
        page.dataset.worldbookSuppressClick = '1';
        playSfx('nav.switch');
        reorderEntries(page, fromIndex, toIndex);
        setTimeout(() => { delete page.dataset.worldbookSuppressClick; }, 0);
        return;
      }
      cleanupEntryDrag();
    };
    const onCancel = () => cleanupEntryDrag();
    dragState = {
      source: card,
      list,
      fromIndex,
      dragging: false,
      timer: setTimeout(() => startEntryDrag(event, card, list), 120),
      onMove,
      onUp,
      onCancel,
    };
    const docs = new Set([document, card.ownerDocument].filter(Boolean));
    docs.forEach((doc) => {
      doc.addEventListener('pointermove', onMove, { passive: false });
      doc.addEventListener('pointerup', onUp);
      doc.addEventListener('pointercancel', onCancel);
    });
  });
}

function removeImportedBook(page, id) {
  const store = getStore();
  if (store?.remove) void store.remove(id).catch(() => {});
  state.storedBooks = state.storedBooks.filter((book) => book.id !== id);
  mergeBooks();
  if (getSelectedBookId(page) === id || !getSelectedBook(page)) {
    delete page.dataset.worldbookSelectedBook;
    delete page.dataset.worldbookSelectedEntry;
    if (String(page.dataset.worldbookMode || 'books') !== 'books') setMode(page, 'books');
  }
  renderBooks(page);
  return true;
}

function openImport(page) {
  const doc = page.ownerDocument || document;
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.multiple = true;
  input.hidden = true;
  input.addEventListener('change', () => importFiles(page, input.files).finally(() => input.remove()), { once: true });
  doc.body.appendChild(input);
  input.click();
  return true;
}

async function importFiles(page, files) {
  const store = getStore();
  const imported = [];
  for (const file of Array.from(files || [])) {
    try {
      const raw = JSON.parse(await file.text());
      const name = String(file.name || '导入世界书').replace(/\.json$/i, '');
      const id = `import:${file.name}:${file.lastModified || Date.now()}`;
      imported.push({
        id,
        name,
        raw,
        book: normalizeBookPayload({ id, name, scope: 'import', raw, source: 'import' }),
      });
    } catch {}
  }
  if (!imported.length) return false;
  for (const item of imported) {
    if (store?.put) await store.put({ id: item.id, name: item.name, raw: item.raw }).catch(() => {});
  }
  playSfx('chat.send');
  state.storedBooks = [...imported.map((item) => item.book), ...state.storedBooks];
  mergeBooks();
  setSelectedBook(page, imported[0].id);
  delete page.dataset.worldbookSelectedEntry;
  renderBooks(page);
  return true;
}

function handleClick(page, event) {
  const target = event.target;
  if (!target?.closest?.('[data-worldbook-root]')) return false;
  if (page.dataset.worldbookSuppressClick === '1') {
    event.preventDefault();
    return true;
  }
  if (target.matches('[data-worldbook-st-import-modal]')) {
    event.preventDefault();
    playSfx('nav.sound');
    return closeSillyTavernImportModal(page);
  }
  const importModalAction = target.closest('[data-worldbook-import-action]');
  if (importModalAction) {
    event.preventDefault();
    event.stopPropagation();
    playSfx('nav.sound');
    const importAction = importModalAction.getAttribute('data-worldbook-import-action');
    if (importAction === 'refresh') {
      state.importOptionsLoaded = false;
      void loadSillyTavernImportOptions(page, true);
      return true;
    }
    if (importAction === 'close') return closeSillyTavernImportModal(page);
    return true;
  }
  const sillyImportButton = target.closest('[data-worldbook-st-import]');
  if (sillyImportButton) {
    event.preventDefault();
    event.stopPropagation();
    playSfx('nav.switch');
    void importSillyTavernBook(page, String(sillyImportButton.getAttribute('data-worldbook-st-import') || '').trim());
    return true;
  }
  const deleteButton = target.closest('[data-worldbook-book-delete]');
  if (deleteButton) {
    event.preventDefault();
    event.stopPropagation();
    playSfx('nav.sound');
    return removeImportedBook(page, String(deleteButton.getAttribute('data-worldbook-book-delete') || '').trim());
  }
  const bookCard = target.closest('[data-worldbook-book]');
  if (bookCard) {
    event.preventDefault();
    playSfx('nav.switch');
    setSelectedBook(page, String(bookCard.getAttribute('data-worldbook-book') || '').trim());
    delete page.dataset.worldbookSelectedEntry;
    renderBooks(page);
    return true;
  }
  const entryCard = target.closest('[data-worldbook-entry]');
  if (entryCard) {
    event.preventDefault();
    if (target.closest('[data-worldbook-entry-switch]')) {
      playSfx('nav.sound');
      return toggleEntry(page, String(entryCard.getAttribute('data-worldbook-entry') || '').trim());
    }
    playSfx('nav.switch');
    setSelectedEntry(page, String(entryCard.getAttribute('data-worldbook-entry') || '').trim());
    return openEntry(page);
  }
  if (target.closest('[data-worldbook-keyword-mode]')) {
    event.preventDefault();
    playSfx('nav.sound');
    if (state.keywordViewMode === 'text') {
      setKeywordText(getKeywordText());
      state.keywordViewMode = 'tags';
    } else {
      state.keywordViewMode = 'text';
      state.editingKeywordIndex = -1;
    }
    return renderKeywordEditor(page);
  }
  if (target.closest('[data-worldbook-entry-role]')) {
    event.preventDefault();
    if (!state.entryDraft || state.entryDraft.editable !== true) return false;
    playSfx('nav.sound');
    const roles = ['system', 'user', 'assistant'];
    const current = roles.indexOf(String(state.entryDraft.role || 'system'));
    state.entryDraft.role = roles[(current + 1) % roles.length];
    const button = page.querySelector('[data-worldbook-entry-role]');
    if (button) {
      button.textContent = state.entryDraft.role;
      button.className = `cs-preset-role-toggle cs-preset-role-toggle--${state.entryDraft.role}`;
    }
    return true;
  }
  const editKeyword = target.closest('[data-worldbook-keyword-edit]');
  if (editKeyword) {
    event.preventDefault();
    playSfx('nav.sound');
    state.editingKeywordIndex = Number(editKeyword.getAttribute('data-worldbook-keyword-edit'));
    return renderKeywordEditor(page, { focusEdit: true });
  }
  const removeKeyword = target.closest('[data-worldbook-keyword-remove]');
  if (removeKeyword) {
    event.preventDefault();
    if (!state.entryDraft) return false;
    playSfx('nav.sound');
    const keywords = parseKeywords(getKeywordText());
    keywords.splice(Number(removeKeyword.getAttribute('data-worldbook-keyword-remove')), 1);
    setKeywordText(keywords.join('，'));
    state.editingKeywordIndex = -1;
    return renderKeywordEditor(page);
  }
  const actionButton = target.closest('[data-worldbook-action]');
  if (!actionButton) return false;
  event.preventDefault();
  const action = actionButton.getAttribute('data-worldbook-action');
  if (action === 'open-st-import') { playSfx('nav.switch'); return openSillyTavernImportModal(page); }
  if (action === 'import-file' || action === 'import') { playSfx('nav.sound'); return openImport(page); }
  if (action === 'open-book') { playSfx('nav.switch'); return openEntries(page); }
  if (action === 'open-entry') { playSfx('nav.switch'); return openEntry(page); }
  if (action === 'preview-book') { playSfx('nav.switch'); return openPreview(page, 'book'); }
  if (action === 'preview-entry') { playSfx('nav.switch'); return openPreview(page, 'entry'); }
  if (action === 'save-entry') { playSfx('chat.send'); return saveEntry(page, actionButton); }
  if (action === 'back-preview') {
    playSfx('nav.switch');
    const mode = state.previewReturnMode === 'entry' ? 'entry' : 'entries';
    setMode(page, mode);
    if (mode === 'entry') renderEntryDetail(page);
    else renderEntries(page);
    return true;
  }
  if (action === 'back-books') {
    playSfx('nav.switch');
    state.entryDraft = null;
    setMode(page, 'books');
    renderBooks(page);
    return true;
  }
  if (action === 'back-entries') {
    playSfx('nav.switch');
    state.entryDraft = null;
    setMode(page, 'entries');
    renderEntries(page);
    return true;
  }
  return true;
}

function handleInput(page, event) {
  const target = event.target;
  if (!target?.closest?.('[data-worldbook-root]')) return false;
  if (target.matches('[data-worldbook-keyword-input]')) {
    setKeywordText(target.value);
    return true;
  }
  if (target.matches('[data-worldbook-entry-name]')) {
    if (state.entryDraft) state.entryDraft.name = target.value;
    return true;
  }
  if (target.matches('[data-worldbook-entry-text]')) {
    if (state.entryDraft) state.entryDraft.content = target.value;
    return true;
  }
  return false;
}

async function refresh(page) {
  if (!page) return false;
  await loadBooks();
  const mode = String(page.dataset.worldbookMode || 'books');
  if (mode !== 'books' && !getSelectedBook(page)) {
    state.entryDraft = null;
    setMode(page, 'books');
    renderBooks(page);
    return true;
  }
  if (mode === 'entry') {
    if (!getSelectedEntry(page)) {
      state.entryDraft = null;
      setMode(page, 'entries');
      renderEntries(page);
    }
  } else if (mode === 'entries') renderEntries(page);
  else renderBooks(page);
  return true;
}

exports.worldBookSection = {
  render() {
    return `<div data-worldbook-settings-host style="width:100%;height:100%;min-width:0;min-height:0">
      <section class="cs-preset-page cs-worldbook-browser" data-worldbook-root data-worldbook-mode="books" aria-label="世界书">
        <section class="cs-preset-name-panel" data-worldbook-name-panel aria-label="名称" hidden></section>
        <section class="cs-preset-name-panel cs-dynamic-keyword-panel" data-worldbook-keyword-panel aria-label="触发关键词" hidden></section>
        <section class="cs-preset-block-panel" data-worldbook-block-panel aria-label="世界书内容"></section>
        <div class="cs-preset-actions" data-worldbook-actions></div>
        <div class="cs-worldbook-import-modal" data-worldbook-st-import-modal hidden></div>
      </section>
    </div>`;
  },
  bind(modal) {
    const host = modal.querySelector('[data-worldbook-settings-host]');
    const page = host?.querySelector('[data-worldbook-root]');
    if (!host || !page) return;
    setMode(page, 'books');
    renderBooks(page);
    void refresh(page);
    host.addEventListener('click', (event) => handleClick(page, event));
    bindEntryLongPressDrag(host, page);
    host.addEventListener('input', (event) => handleInput(page, event));
  },
};

export const worldBookSection = exports.worldBookSection;
