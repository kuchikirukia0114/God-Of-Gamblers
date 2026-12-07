/**
 * preset-settings.js —— 预设板块（六级视图 + JSON 导入导出 + 长按拖拽排序）
 *
 * 【模块职责】
 * 1. list 视图：管理预设列表，支持新建、删除、JSON 导入与导出。
 * 2. edit 视图：编辑预设名称与消息块序列，支持长按 120ms 拖拽排序、开关启用态、
 *    切换角色（system / user / assistant / 主聊天 _context / 世界书 _worldinfo / 信息块 _info）。
 * 3. blockEdit 视图：编辑单个普通消息块的名称与正文内容。
 * 4. infoPick / worldBookPick 视图：勾选要插入的动态信息块或世界书。
 * 5. preview 视图：按当前预设顺序完整组装并预览最终发送给 LLM 的消息上下文，
 *    自动反查绑定该预设的 Agent 角色以渲染动态信息块。
 */

import { settingsStore } from '../settings-store.js';
import { showSaveFeedback } from '../save-feedback.mjs';
import { worldBookStore } from '../worldbook-store.js';
import { mainChatContext } from '../../sillytavern/main-chat-context.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;
window.Casino2dWorldBookStore = worldBookStore;
window.Casino2dMainChat = mainChatContext;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const state = {
  view: 'list',
  selectedId: '',
  blockIndex: -1,
  addMenuOpen: false,
  suppressClick: false,
  selectedInfoSourceId: '',
  selectedWorldBookId: '',
  worldBookOptions: [],
  worldBookLoading: false,
  presetContentScrollTop: 0,
  presetListScrollTop: 0,
  blockListScrollTop: 0,
};
const roleCycle = ['system', 'user', 'assistant'];
const roleCycleSpecial = ['system', 'user', 'assistant', 'real-turns'];
const forcedUserInfoSourceIds = new Set([]);
let dragState = null;

function isForcedUserBlock(block) {
  return String(block?.role || '').trim() === '_info' && forcedUserInfoSourceIds.has(String(block?.sourceId || '').trim());
}

function specialMessageRole(block) {
  if (isForcedUserBlock(block)) return 'user';
  return roleCycleSpecial.includes(String(block?.messageRole || '').trim()) ? String(block.messageRole).trim() : 'system';
}

function specialRoleDisplay(block) {
  const value = specialMessageRole(block);
  return value === 'real-turns' ? '真实交替' : value;
}

function getSelected(data) {
  if (!state.selectedId || !data.presets.some((preset) => preset.id === state.selectedId)) {
    state.selectedId = data.presets[0]?.id || '';
  }
  return data.presets.find((preset) => preset.id === state.selectedId) || null;
}

function roleLabel(role) {
  if (role === '_context') return '主聊天';
  if (role === '_info') return '信息块';
  if (role === '_worldinfo') return '世界书';
  return role === 'user' ? 'user' : role === 'assistant' ? 'assistant' : 'system';
}

function tokenCount(text) {
  return String(text || '').trim() ? Math.ceil(String(text).length / 2) : '';
}

function renderPresetList(data) {
  getSelected(data);
  return `
    <section class="cs-preset-page" data-preset-root data-cs-preset-mode="list" aria-label="预设设置">
      <div class="cs-preset-content">
        <div class="cs-preset-list" data-preset-list>
          ${data.presets.map((preset) => `
            <button class="cs-preset-card ${preset.id === state.selectedId ? 'is-selected' : ''}" type="button" data-preset-select="${esc(preset.id)}">
              <span class="cs-preset-card__name">${esc(preset.name || '未命名预设')}</span>
              <span class="cs-preset-card__delete" role="button" tabindex="0" data-preset-delete="${esc(preset.id)}" aria-label="删除预设">×</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="cs-preset-actions" aria-label="预设操作区">
        <button class="cs-btn" type="button" data-preset-action="import">导入</button>
        <button class="cs-btn" type="button" data-preset-action="export">导出</button>
        <button class="cs-btn" type="button" data-preset-action="preview">预览</button>
        <button class="cs-btn" type="button" data-preset-action="edit">编辑</button>
        <button class="cs-btn cs-btn--primary cs-preset-btn--left" type="button" data-preset-action="create">新建预设</button>
        <input type="file" accept=".json,application/json" data-preset-import-file multiple hidden>
      </div>
    </section>
  `;
}

function renderBlockCard(block, index) {
  const rawRole = String(block.role || 'system').trim();
  const specialRole = ['_context', '_info', '_worldinfo'].includes(rawRole);
  const role = roleLabel(rawRole);
  const roleClass = specialRole ? specialMessageRole(block) : role;
  const roleText = specialRole ? specialRoleDisplay(block) : role;
  const count = specialRole ? '' : tokenCount(block.content);
  return `
    <button class="cs-preset-block-card ${block.enabled === false ? 'is-disabled' : ''}" type="button" data-cs-preset-block-card="${index}" data-cs-preset-block-role="${esc(rawRole)}">
      <span class="cs-preset-block-card__main">
        <span class="cs-preset-block-card__name">${esc(block.name || `消息块 ${index + 1}`)}</span>
        <span class="cs-preset-block-card__meta">
          <span class="cs-preset-block-card__role cs-preset-block-card__role--${esc(roleClass)}">${esc(roleText)}</span>
          <span class="cs-preset-block-card__token-count" data-preset-token-index="${index}" aria-label="估算 Token 数">${count}</span>
        </span>
      </span>
      <span class="cs-preset-switch ${block.enabled === false ? '' : 'is-on'}" role="switch" aria-checked="${block.enabled === false ? 'false' : 'true'}" data-preset-block-switch>
        <span class="cs-preset-switch__track"><span class="cs-preset-switch__thumb"></span></span>
      </span>
      <span class="cs-preset-card__delete cs-preset-block-card__hover-delete" role="button" tabindex="0" data-preset-block-action="delete" aria-label="删除">×</span>
    </button>
  `;
}

function renderActions(mode) {
  if (mode === 'preview') {
    return `
      <div class="cs-preset-actions" aria-label="预设预览操作区">
        <button class="cs-btn" type="button" data-preset-action="list">返回</button>
      </div>
    `;
  }
  if (mode === 'blockEdit') {
    return `
      <div class="cs-preset-actions" aria-label="消息块编辑操作区">
        <button class="cs-btn cs-btn--primary" type="button" data-preset-action="save-block">保存</button>
        <button class="cs-btn" type="button" data-preset-action="edit">返回</button>
      </div>
    `;
  }
  if (mode === 'infoPick') {
    return `
      <div class="cs-preset-actions" aria-label="信息块选择操作区">
        <button class="cs-btn cs-btn--primary" type="button" data-preset-action="add-info-confirm">添加</button>
        <button class="cs-btn" type="button" data-preset-action="edit">返回</button>
      </div>
    `;
  }
  if (mode === 'worldBookPick') {
    return `
      <div class="cs-preset-actions" aria-label="世界书选择操作区">
        <button class="cs-btn cs-btn--primary" type="button" data-preset-action="add-worldbook-confirm">添加</button>
        <button class="cs-btn" type="button" data-preset-action="edit">返回</button>
      </div>
    `;
  }
  return `
    <div class="cs-preset-actions" aria-label="预设编辑操作区">
      <div class="cs-preset-add-menu ${state.addMenuOpen ? 'is-open' : ''}" data-preset-add-menu>
        <div class="cs-preset-add-menu__popup" role="menu" data-preset-add-popup ${state.addMenuOpen ? '' : 'hidden'}>
          <button class="cs-preset-add-menu__option" type="button" role="menuitem" data-preset-add-block="message">消息块</button>
          <button class="cs-preset-add-menu__option" type="button" role="menuitem" data-preset-add-block="info">信息块</button>
          <button class="cs-preset-add-menu__option" type="button" role="menuitem" data-preset-add-block="mainChat">主聊天</button>
          <button class="cs-preset-add-menu__option" type="button" role="menuitem" data-preset-add-block="worldBook">世界书</button>
        </div>
        <button class="cs-btn cs-preset-add-menu__trigger" type="button" data-preset-action="add-menu" aria-haspopup="menu" aria-expanded="${state.addMenuOpen ? 'true' : 'false'}">添加</button>
      </div>
      <button class="cs-btn cs-btn--primary" type="button" data-preset-action="save-preset">保存</button>
      <button class="cs-btn" type="button" data-preset-action="list">返回</button>
    </div>
  `;
}

function renderEdit(preset) {
  return `
    <section class="cs-preset-page" data-preset-root data-cs-preset-mode="edit" aria-label="预设编辑">
      <section class="cs-preset-name-panel" aria-label="预设名称">
        <input class="cs-preset-name-input" type="text" value="${esc(preset?.name || '')}" maxlength="48" spellcheck="false" data-preset-name aria-label="预设名称" placeholder="输入预设名称">
      </section>
      <section class="cs-preset-block-panel" aria-label="预设块列表">
        <div class="cs-preset-block-list-scroll">
          ${(preset?.blocks || []).map(renderBlockCard).join('')}
        </div>
      </section>
      ${renderActions('edit')}
    </section>
  `;
}

function renderBlockEditor(preset) {
  const block = preset?.blocks?.[state.blockIndex] || { role: 'system', name: '', content: '', enabled: true };
  const readonly = ['_context', '_info', '_worldinfo'].includes(String(block.role || '').trim());
  const role = readonly ? specialMessageRole(block) : roleLabel(block.role);
  const roleDisplay = readonly ? specialRoleDisplay(block) : role;
  const roleLocked = isForcedUserBlock(block);
  return `
    <section class="cs-preset-page" data-preset-root data-cs-preset-mode="blockEdit" aria-label="消息块编辑">
      <section class="cs-preset-name-panel" aria-label="消息块名称">
        <input class="cs-preset-name-input" type="text" value="${esc(block.name || `消息块 ${state.blockIndex + 1}`)}" maxlength="48" spellcheck="false" ${readonly ? 'readonly' : 'data-preset-block-name'} aria-label="消息块名称">
        <button class="cs-preset-role-toggle cs-preset-role-toggle--${esc(role)}" type="button" data-role="${esc(role)}" ${roleLocked ? 'disabled data-preset-role-locked title="该信息块固定以 user 角色发送"' : readonly ? 'data-preset-special-role-toggle' : 'data-preset-role-toggle'}>${esc(roleDisplay)}</button>
      </section>
      <section class="cs-preset-block-panel" aria-label="消息块内容">
        <div class="cs-preset-block-editor" data-cs-preset-block-editor>
          <textarea class="cs-preset-block-textarea" ${readonly ? 'readonly data-preset-special-preview' : 'data-preset-block-content'} spellcheck="false" placeholder="块内容">${esc(readonly ? '正在加载预览文本……' : block.content)}</textarea>
        </div>
      </section>
      ${renderActions('blockEdit')}
    </section>
  `;
}

function getInfoSources() {
  const catalog = exports.infoBlockCatalog;
  const dynamicAll = (catalog?.getDynamicBlocks?.() || []).map((item) => ({
    id: item.id,
    name: item.name,
    tag: item.tag,
    subtitle: item.subtitle,
    group: item.group,
    sourceType: 'dynamicMap',
  }));
  const stored = (exports.store.get().infoBlocks || []).map((block) => ({ ...block, sourceType: 'stored' }));
  if (!catalog?.GROUPS) return [...dynamicAll, ...stored];
  const groupIds = catalog.GROUPS.map(([id]) => id);
  const result = [];
  groupIds.forEach((groupId) => {
    result.push(...dynamicAll.filter((item) => item.group === groupId));
    result.push(...stored.filter((item) => String(item?.group || '').trim() === groupId));
  });
  return result;
}

function resolveInfoSourceText(sourceId) {
  const id = String(sourceId || '').trim();
  const compact = exports.infoBlockCatalog?.compactJson || ((v) => JSON.stringify(v, null, 2));
  const xml = (tag, value) => value ? `<${tag}>\n${typeof value === 'string' ? value : compact(value)}\n</${tag}>` : '';
  const dynamic = exports.infoBlockCatalog?.findDynamicBlock?.(id);
  if (dynamic) return xml(dynamic.tag, exports.infoBlockCatalog.readDynamicValue(id, { presetId: state.selectedId, preview: true }));
  const block = (exports.store.get().infoBlocks || []).find((item) => item.id === id || item.name === id);
  return String(block?.content || '').trim();
}

function renderInfoPicker() {
  const sources = getInfoSources();
  return `
    <section class="cs-preset-page" data-preset-root data-cs-preset-mode="infoPick" aria-label="选择信息块">
      <section class="cs-preset-name-panel" aria-label="选择信息块标题">
        <span class="cs-preset-browser-title">选择信息块</span>
      </section>
      <section class="cs-preset-block-panel" aria-label="信息块选择列表">
        <div class="cs-preset-block-list-scroll">
          ${sources.length ? sources.map((source) => `
            <button class="cs-preset-card ${source.id === state.selectedInfoSourceId ? 'is-selected' : ''}" type="button" data-preset-info-pick="${esc(source.id)}">
              <span class="cs-preset-card__name">${esc(source.name || '信息块')}</span>
            </button>
          `).join('') : '<div class="cs-preset-empty"><strong>暂无信息块</strong></div>'}
        </div>
      </section>
      ${renderActions('infoPick')}
    </section>
  `;
}

function renderWorldBookPicker() {
  const books = state.worldBookOptions || [];
  return `
    <section class="cs-preset-page" data-preset-root data-cs-preset-mode="worldBookPick" aria-label="选择世界书">
      <section class="cs-preset-name-panel" aria-label="选择世界书标题">
        <span class="cs-preset-browser-title">选择世界书</span>
      </section>
      <section class="cs-preset-block-panel" aria-label="世界书选择列表">
        <div class="cs-preset-block-list-scroll">
          ${state.worldBookLoading ? '<div class="cs-preset-empty"><strong>正在读取世界书</strong></div>' : (books.length ? books.map((book) => `
            <button class="cs-preset-card ${book.id === state.selectedWorldBookId ? 'is-selected' : ''}" type="button" data-preset-worldbook-pick="${esc(book.id)}">
              <span class="cs-preset-card__name">${esc(book.name || '世界书')}</span>
            </button>
          `).join('') : '<div class="cs-preset-empty"><strong>暂无世界书</strong></div>')}
        </div>
      </section>
      ${renderActions('worldBookPick')}
    </section>
  `;
}

function renderPreview(preset) {
  const blocks = (Array.isArray(preset?.blocks) ? preset.blocks : []).filter((block) => block?.enabled !== false);
  const rows = blocks.map((block, index) => {
    const role = String(block?.role || 'system').trim();
    const roleClass = isForcedUserBlock(block)
      ? 'user'
      : ['system', 'user', 'assistant'].includes(String(block?.messageRole || role).trim())
        ? String(block?.messageRole || role).trim()
        : 'system';
    return `<section class="cs-preset-preview-block" data-cs-preset-preview-block-role="${esc(roleClass)}">
      <h4 class="cs-preset-preview-block-name cs-preset-preview-block-name--${esc(roleClass)}" role="button" tabindex="0" data-preset-preview-block-toggle aria-expanded="true">${esc(block?.name || `消息块 ${index + 1}`)}</h4>
      <pre class="cs-preset-preview-block-content" data-preset-preview-content-index="${index}"></pre>
    </section>`;
  }).join('<div class="cs-preset-preview-separator" aria-hidden="true"></div>');
  return `
    <section class="cs-preset-page" data-preset-root data-cs-preset-mode="preview" aria-label="预设预览">
      <section class="cs-preset-name-panel" aria-label="预设名称">
        <h3 class="cs-preset-preview-title">${esc(preset?.name || '预览')}</h3>
      </section>
      <section class="cs-preset-block-panel" aria-label="预设预览内容">
        <div class="cs-preset-preview-body">
          <div class="cs-preset-preview-text" data-preset-preview-content>${rows || '<section class="cs-preset-preview-block"><pre class="cs-preset-preview-block-content">当前预设没有启用的消息块。</pre></section>'}</div>
        </div>
      </section>
      ${renderActions('preview')}
    </section>
  `;
}

async function readWorldBookRawForBlock(block) {
  const sourceId = String(block?.sourceId || '').trim();
  try {
    const rows = await window.Casino2dWorldBookStore?.getAll?.();
    const row = (Array.isArray(rows) ? rows : []).find((item) => String(item?.id || '') === sourceId);
    if (row?.raw) return row.raw;
  } catch {}
  return null;
}

function normalizeWorldBookTokenText(raw) {
  const book = raw?.worldBook && typeof raw.worldBook === 'object' ? raw.worldBook : raw;
  if (!book || typeof book !== 'object') return '';
  const entries = Array.isArray(book.entries)
    ? book.entries
    : Object.keys(book.entries || {}).map((key) => ({ ...(book.entries[key] || {}), index: Number(key) }));
  if (entries.length) {
    return entries
      .filter((entry) => entry?.disable !== true && entry?.enabled !== false)
      .sort((left, right) => {
        const leftOrder = Number.isFinite(Number(left?.order)) ? Number(left.order) : 100;
        const rightOrder = Number.isFinite(Number(right?.order)) ? Number(right.order) : 100;
        if (leftOrder !== rightOrder) return leftOrder - rightOrder;
        const leftDisplay = Number.isFinite(Number(left?.displayIndex)) ? Number(left.displayIndex) : Number.MAX_SAFE_INTEGER;
        const rightDisplay = Number.isFinite(Number(right?.displayIndex)) ? Number(right.displayIndex) : Number.MAX_SAFE_INTEGER;
        if (leftDisplay !== rightDisplay) return leftDisplay - rightDisplay;
        return (Number(left?.uid) || Number(left?.index) || 0) - (Number(right?.uid) || Number(right?.index) || 0);
      })
      .map((entry) => String(entry?.content || '').trim())
      .filter(Boolean)
      .join('\n\n');
  }
  return [
    ...(Array.isArray(book.constantEntries) ? book.constantEntries : []),
    ...(Array.isArray(book.dynamicEntries) ? book.dynamicEntries : []),
  ]
    .flatMap((entry) => (Array.isArray(entry?.blocks) ? entry.blocks : []))
    .filter((b) => b?.enabled !== false)
    .map((b) => String(b?.text || b?.content || '').trim())
    .filter(Boolean)
    .join('\n\n');
}

function getMainChatPreviewTextForWorldBookTrigger() {
  const text = window.Casino2dMainChat?.buildContextBlock?.() || window.Casino2dMainChat?.getPreviewText?.() || '';
  return String(text || '').trim() === '暂无匹配内容' ? '' : String(text || '').trim();
}

function keywordMatchesContext(keywords, contextText) {
  const source = String(contextText || '').toLowerCase();
  const list = Array.isArray(keywords)
    ? keywords.map((kw) => String(kw || '').trim()).filter(Boolean)
    : String(keywords || '').split(/[,，\n\r]+/).map((kw) => kw.trim()).filter(Boolean);
  return list.some((kw) => source.includes(kw.toLowerCase()));
}

function normalizeWorldBookPreviewEntries(raw, contextText) {
  const book = raw?.worldBook && typeof raw.worldBook === 'object' ? raw.worldBook : raw;
  if (!book || typeof book !== 'object') return [];
  const rawEntries = book.entries;
  if (rawEntries) {
    const sourceEntries = Array.isArray(rawEntries)
      ? rawEntries
      : Object.keys(rawEntries).map((key) => ({ ...(rawEntries[key] || {}), index: Number(key) }));
    return sourceEntries
      .filter((entry) => entry?.disable !== true && entry?.enabled !== false)
      .filter((entry) => {
        if (entry?.constant === true) return true;
        const keywords = [
          ...(Array.isArray(entry?.key) ? entry.key : []),
          ...(Array.isArray(entry?.keys) ? entry.keys : []),
          ...(Array.isArray(entry?.keysecondary) ? entry.keysecondary : []),
          ...(Array.isArray(entry?.secondaryKey) ? entry.secondaryKey : []),
          ...(Array.isArray(entry?.secondary_keys) ? entry.secondary_keys : []),
        ];
        return keywordMatchesContext(keywords, _contextTextOrFallback(contextText));
      })
      .sort((left, right) => {
        const leftOrder = Number.isFinite(Number(left?.order)) ? Number(left.order) : 100;
        const rightOrder = Number.isFinite(Number(right?.order)) ? Number(right.order) : 100;
        if (leftOrder !== rightOrder) return leftOrder - rightOrder;
        const leftDisplay = Number.isFinite(Number(left?.displayIndex)) ? Number(left.displayIndex) : Number.MAX_SAFE_INTEGER;
        const rightDisplay = Number.isFinite(Number(right?.displayIndex)) ? Number(right.displayIndex) : Number.MAX_SAFE_INTEGER;
        if (leftDisplay !== rightDisplay) return leftDisplay - rightDisplay;
        return (Number(left?.uid) || Number(left?.index) || 0) - (Number(right?.uid) || Number(right?.index) || 0);
      })
      .map((entry) => ({
        name: String(entry?.comment || entry?.name || entry?.memo || entry?.key?.[0] || '世界书条目').trim(),
        role: ['system', 'user', 'assistant'].includes(String(entry?.role || '').trim()) ? String(entry.role).trim() : 'system',
        content: String(entry?.content || '').trim(),
      }))
      .filter((entry) => entry.content);
  }
  return [
    ...(Array.isArray(book.constantEntries) ? book.constantEntries : []).flatMap((entry) => (Array.isArray(entry?.blocks) ? entry.blocks : []).map((block) => ({ entry, block, constant: true }))),
    ...(Array.isArray(book.dynamicEntries) ? book.dynamicEntries : []).flatMap((entry) => (Array.isArray(entry?.blocks) ? entry.blocks : []).map((block) => ({ entry, block, constant: false }))),
  ]
    .filter(({ entry, block, constant }) => {
      if (block?.enabled === false || !String(block?.text || block?.content || '').trim()) return false;
      return constant || keywordMatchesContext(block?.keywords || entry?.keywords || entry?.key, _contextTextOrFallback(contextText));
    })
    .map(({ entry, block }) => ({
      name: String(block?.name || entry?.name || '世界书条目').trim(),
      role: 'system',
      content: String(block?.text || block?.content || '').trim(),
    }));
}

export async function resolvePresetWorldBook(block, contextText) {
  const raw = await readWorldBookRawForBlock(block);
  return normalizeWorldBookPreviewEntries(raw, contextText);
}

function _contextTextOrFallback(text) {
  return String(text || '');
}

async function resolveBlockTokenText(block) {
  const role = String(block?.role || '').trim();
  if (role === '_context') {
    const text = window.Casino2dMainChat?.buildContextBlock?.() || window.Casino2dMainChat?.getPreviewText?.() || '';
    return text === '暂无匹配内容' ? '' : String(text || '').trim();
  }
  if (role === '_info') return resolveInfoSourceText(block?.sourceId || block?.sourceName);
  if (role === '_worldinfo') return normalizeWorldBookTokenText(await readWorldBookRawForBlock(block));
  return String(block?.content || block?.text || '').trim();
}

async function resolvePreviewBlockText(block) {
  if (String(block?.role || '').trim() !== '_worldinfo') return resolveBlockTokenText(block);
  const raw = await readWorldBookRawForBlock(block);
  const entries = normalizeWorldBookPreviewEntries(raw, getMainChatPreviewTextForWorldBookTrigger());
  return entries.length ? `<worldbook>\n${JSON.stringify({ name: block?.sourceName || block?.name || '世界书', entries }, null, 2)}\n</worldbook>` : '';
}

function refreshPresetPreview(host, preset) {
  const blocks = (Array.isArray(preset?.blocks) ? preset.blocks : []).filter((block) => block?.enabled !== false);
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  host.dataset.presetFullPreviewRequest = token;
  Promise.all(blocks.map((block, index) =>
    Promise.resolve(resolvePreviewBlockText(block))
      .then((text) => ({ index, text }))
      .catch((error) => ({ index, text: `预览文本读取失败：${error?.message || String(error || '未知错误')}` }))
  )).then((items) => {
    if (host.dataset.presetFullPreviewRequest !== token) return;
    for (const { index, text } of items) {
      const target = host.querySelector(`[data-preset-preview-content-index="${index}"]`);
      if (target) target.textContent = String(text || '').trim() || '当前没有可预览的内容。';
    }
  });
}

function refreshPresetTokenCounts(host, blocks) {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  host.dataset.presetTokenRequest = token;
  Promise.all((Array.isArray(blocks) ? blocks : []).map((block) =>
    Promise.resolve(resolveBlockTokenText(block))
      .then((text) => String(tokenCount(text) || '0'))
      .catch(() => '0')
  )).then((counts) => {
    if (host.dataset.presetTokenRequest !== token) return;
    counts.forEach((count, index) => {
      const target = host.querySelector(`[data-preset-token-index="${index}"]`);
      if (target) target.textContent = count;
    });
  });
}

function refreshBlockEditorPreview(host, block) {
  const textarea = host.querySelector('[data-preset-special-preview]');
  if (!textarea || !block) return;
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  host.dataset.presetPreviewRequest = token;
  Promise.resolve(resolveBlockTokenText(block)).then((text) => {
    if (host.dataset.presetPreviewRequest !== token || !textarea.isConnected) return;
    textarea.value = String(text || '').trim() || '当前没有可预览的内容。';
  }).catch((error) => {
    if (host.dataset.presetPreviewRequest !== token || !textarea.isConnected) return;
    textarea.value = `预览文本读取失败：${error?.message || String(error || '未知错误')}`;
  });
}

function rememberScroll(host) {
  const presetContent = host.querySelector('.cs-preset-content');
  const presetList = host.querySelector('[data-preset-list]');
  const blockList = host.querySelector('.cs-preset-block-list-scroll');
  if (presetContent) state.presetContentScrollTop = presetContent.scrollTop || 0;
  if (presetList) state.presetListScrollTop = presetList.scrollTop || 0;
  if (blockList) state.blockListScrollTop = blockList.scrollTop || 0;
}

function restoreScroll(host) {
  const apply = () => {
    const presetContent = host.querySelector('.cs-preset-content');
    const presetList = host.querySelector('[data-preset-list]');
    const blockList = host.querySelector('.cs-preset-block-list-scroll');
    if (presetContent) presetContent.scrollTop = Number(state.presetContentScrollTop) || 0;
    if (presetList) presetList.scrollTop = Number(state.presetListScrollTop) || 0;
    if (blockList) blockList.scrollTop = Number(state.blockListScrollTop) || 0;
  };
  apply();
  requestAnimationFrame(apply);
}

function paint(host) {
  if (!host) return;
  rememberScroll(host);
  const data = exports.store.get();
  const selected = getSelected(data);
  if (state.view !== 'list' && !selected) state.view = 'list';
  if (state.view === 'blockEdit') host.innerHTML = renderBlockEditor(selected);
  else if (state.view === 'preview') host.innerHTML = renderPreview(selected);
  else if (state.view === 'infoPick') host.innerHTML = renderInfoPicker();
  else if (state.view === 'worldBookPick') host.innerHTML = renderWorldBookPicker();
  else if (state.view === 'edit') host.innerHTML = renderEdit(selected);
  else host.innerHTML = renderPresetList(data);
  restoreScroll(host);
  if (state.view === 'edit') refreshPresetTokenCounts(host, selected?.blocks || []);
  if (state.view === 'blockEdit') refreshBlockEditorPreview(host, selected?.blocks?.[state.blockIndex] || null);
  if (state.view === 'preview') refreshPresetPreview(host, selected);
}

function getBlockAt(index) {
  const preset = getSelected(exports.store.get());
  return preset?.blocks?.[index] || null;
}

function savePresetName(host) {
  const name = host.querySelector('[data-preset-name]')?.value.trim();
  if (!name || !getSelected(exports.store.get())) return false;
  return exports.store.update((data) => {
    const preset = data.presets.find((item) => item.id === state.selectedId);
    if (preset) preset.name = name;
  });
}

function saveBlock(host) {
  const currentBlock = getBlockAt(state.blockIndex);
  if (!currentBlock) return false;
  if (['_context', '_info', '_worldinfo'].includes(String(currentBlock?.role || '').trim())) {
    const messageRole = isForcedUserBlock(currentBlock)
      ? 'user'
      : host.querySelector('[data-preset-special-role-toggle]')?.dataset.role || 'system';
    return exports.store.update((data) => {
      const preset = data.presets.find((item) => item.id === state.selectedId);
      if (preset?.blocks?.[state.blockIndex]) {
        preset.blocks[state.blockIndex].messageRole = roleCycleSpecial.includes(messageRole) ? messageRole : 'system';
      }
    });
  }
  const name = host.querySelector('[data-preset-block-name]')?.value.trim() || `消息块 ${state.blockIndex + 1}`;
  const content = host.querySelector('[data-preset-block-content]')?.value || '';
  const role = host.querySelector('[data-preset-role-toggle]')?.dataset.role || host.querySelector('[data-preset-role-toggle]')?.textContent || 'system';
  return exports.store.update((data) => {
    const preset = data.presets.find((item) => item.id === state.selectedId);
    if (preset?.blocks?.[state.blockIndex]) Object.assign(preset.blocks[state.blockIndex], { name, content, role });
  });
}

function createMainChatBlock() {
  return {
    role: '_context',
    messageRole: 'system',
    name: '主聊天',
    content: '',
    sourceId: 'main-chat-context',
    sourceName: '主聊天',
    sourceScope: 'current_chat',
    enabled: true,
  };
}

function createInfoBlock(source) {
  const id = String(source?.id || '').trim();
  const name = String(source?.name || '信息块').trim() || '信息块';
  return {
    role: '_info',
    messageRole: forcedUserInfoSourceIds.has(id) ? 'user' : 'system',
    name,
    content: '',
    sourceId: id,
    sourceName: name,
    sourceScope: String(source?.group || source?.scope || 'map').trim(),
    sourceType: String(source?.sourceType || '').trim(),
    enabled: true,
  };
}

function createWorldBookBlock(book) {
  const id = String(book?.id || book?.name || '').trim();
  const name = String(book?.name || '世界书').trim() || '世界书';
  return {
    role: '_worldinfo',
    messageRole: 'system',
    name,
    content: '',
    sourceId: id,
    sourceName: name,
    sourceScope: String(book?.scope || book?.source || 'worldbook').trim(),
    sourceType: String(book?.source || '').trim(),
    enabled: true,
  };
}

function pushPresetBlock(block) {
  exports.store.update((data) => {
    const preset = data.presets.find((item) => item.id === state.selectedId);
    if (!preset) return;
    preset.blocks.push(block);
    state.blockIndex = preset.blocks.length - 1;
  });
}

function addSelectedInfoBlock(host) {
  const source = getInfoSources().find((item) => item.id === state.selectedInfoSourceId);
  if (!source) return;
  pushPresetBlock(createInfoBlock(source));
  state.view = 'edit';
  paint(host);
}

function addSelectedWorldBook(host) {
  const book = (state.worldBookOptions || []).find((item) => item.id === state.selectedWorldBookId);
  if (!book) return;
  pushPresetBlock(createWorldBookBlock(book));
  state.view = 'edit';
  paint(host);
}

async function loadWorldBookOptions(host) {
  state.worldBookLoading = true;
  paint(host);
  const options = [];
  const seen = new Set();
  const add = (book) => {
    const id = String(book?.id || book?.name || '').trim();
    const name = String(book?.name || '').trim();
    if (!id || !name || seen.has(id)) return;
    seen.add(id);
    options.push({ id, name, scope: String(book?.scope || '').trim(), source: String(book?.source || '').trim() });
  };
  try {
    (exports.store.get().worldBooks || []).forEach((row) => add({ id: row.id, name: row.name, scope: 'import', source: 'import' }));
    const rows = await window.Casino2dWorldBookStore?.getAll?.();
    (Array.isArray(rows) ? rows : []).forEach((row) => add({ id: row.id, name: row.name, scope: 'import', source: 'import' }));
  } catch {}
  state.worldBookOptions = options;
  state.worldBookLoading = false;
  if (!state.selectedWorldBookId || !options.some((item) => item.id === state.selectedWorldBookId)) {
    state.selectedWorldBookId = options[0]?.id || '';
  }
  if (state.view === 'worldBookPick') paint(host);
}

function addBlock(type, host) {
  if (type === 'info') {
    state.selectedInfoSourceId = getInfoSources()[0]?.id || '';
    state.addMenuOpen = false;
    state.view = 'infoPick';
    return;
  }
  if (type === 'worldBook') {
    state.addMenuOpen = false;
    state.view = 'worldBookPick';
    void loadWorldBookOptions(host);
    return;
  }
  if (type === 'mainChat') {
    pushPresetBlock(createMainChatBlock());
    state.addMenuOpen = false;
    state.view = 'edit';
    return;
  }
  exports.store.update((data) => {
    const preset = data.presets.find((item) => item.id === state.selectedId);
    if (!preset) return;
    preset.blocks.push({
      role: 'system',
      name: `消息块 ${preset.blocks.length + 1}`,
      content: '',
      enabled: true,
    });
    state.blockIndex = preset.blocks.length - 1;
  });
  state.addMenuOpen = false;
  state.view = 'blockEdit';
}

function reorderBlocks(fromIndex, toIndex) {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex === toIndex) return;
  exports.store.update((data) => {
    const blocks = data.presets.find((p) => p.id === state.selectedId)?.blocks || [];
    if (fromIndex < 0 || fromIndex >= blocks.length) return;
    const [block] = blocks.splice(fromIndex, 1);
    blocks.splice(Math.max(0, Math.min(toIndex, blocks.length)), 0, block);
  });
}

function importedPresetItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.presets)) return payload.presets;
  return payload ? [payload] : [];
}

function normalizeImportedPreset(preset, fallbackName, usedIds) {
  const sourceId = String(preset?.id || '').trim();
  let id = sourceId || exports.store.uid('preset');
  if (usedIds.has(id)) id = exports.store.uid('preset');
  usedIds.add(id);
  const blocks = Array.isArray(preset?.blocks)
    ? preset.blocks
    : [{ role: 'system', name: '消息块 1', content: preset?.content || preset?.prompt || '', enabled: true }];
  return {
    id,
    name: preset?.name || fallbackName || '导入预设',
    blocks,
  };
}

/* ── 长按 120ms 拖拽排序 ── */
function cleanupDrag() {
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

function moveDragGhost(event) {
  if (!dragState?.ghost) return;
  dragState.ghost.style.left = `${event.clientX - dragState.offsetX}px`;
  dragState.ghost.style.top = `${event.clientY - dragState.offsetY}px`;
}

function updateDropPlaceholder(event) {
  if (!dragState?.placeholder || !dragState.list) return;
  const cards = Array.from(dragState.list.querySelectorAll('[data-cs-preset-block-card]'))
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

function startBlockDrag(event, card, list) {
  const doc = card.ownerDocument || document;
  const rect = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  const placeholder = doc.createElement('div');
  ghost.classList.add('is-drag-ghost');
  ghost.removeAttribute('data-cs-preset-block-card');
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
  moveDragGhost(event);
}

function getPlaceholderIndex(list, placeholder) {
  return Array.from(list.children)
    .filter((node) => node === placeholder || node.matches?.('[data-cs-preset-block-card]'))
    .indexOf(placeholder);
}

function bindBlockLongPressDrag(host) {
  host.addEventListener('pointerdown', (event) => {
    if (state.view !== 'edit') return;
    if (event.button != null && event.button !== 0) return;
    if (event.target.closest('[data-preset-block-switch], [data-preset-block-action]')) return;
    const card = event.target.closest('[data-cs-preset-block-card]');
    if (!card) return;
    const list = card.closest('.cs-preset-block-list-scroll');
    if (!list) return;
    event.preventDefault();
    cleanupDrag();
    const startX = event.clientX;
    const startY = event.clientY;
    const fromIndex = Number(card.dataset.csPresetBlockCard);
    const onMove = (moveEvent) => {
      if (!dragState) return;
      const moved = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
      if (!dragState.dragging && moved > 8) {
        clearTimeout(dragState.timer);
        cleanupDrag();
        return;
      }
      if (dragState.dragging) {
        moveDragGhost(moveEvent);
        updateDropPlaceholder(moveEvent);
        moveEvent.preventDefault();
      }
    };
    const onUp = (upEvent) => {
      if (!dragState) return;
      const wasDragging = dragState.dragging;
      if (wasDragging) {
        updateDropPlaceholder(upEvent);
        let toIndex = getPlaceholderIndex(dragState.list, dragState.placeholder);
        const scrollTop = dragState.list?.scrollTop || 0;
        if (toIndex > fromIndex) toIndex -= 1;
        cleanupDrag();
        state.suppressClick = true;
        playSfx('nav.switch');
        reorderBlocks(fromIndex, toIndex);
        state.blockListScrollTop = scrollTop;
        paint(host);
        setTimeout(() => { state.suppressClick = false; }, 80);
        return;
      }
      cleanupDrag();
    };
    const onCancel = () => cleanupDrag();
    dragState = {
      source: card,
      list,
      fromIndex,
      dragging: false,
      timer: setTimeout(() => startBlockDrag(event, card, list), 120),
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

exports.presetSection = {
  render() {
    return `<div data-preset-host style="width:100%;height:100%;min-width:0;min-height:0"></div>`;
  },
  bind(modal) {
    const host = modal.querySelector('[data-preset-host]');
    if (!host) return;
    paint(host);
    bindBlockLongPressDrag(host);

    host.addEventListener('click', (event) => {
      if (state.suppressClick) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const deletePreset = event.target.closest('[data-preset-delete]');
      if (deletePreset) {
        event.stopPropagation();
        playSfx('nav.sound');
        const id = deletePreset.dataset.presetDelete;
        exports.store.update((data) => {
          data.presets = data.presets.filter((preset) => preset.id !== id);
          for (const agent of Object.values(data.agents || {})) {
            if (agent.presetId === id) agent.presetId = data.presets[0]?.id || '';
          }
        });
        if (state.selectedId === id) state.selectedId = '';
        paint(host);
        return;
      }

      const presetSelect = event.target.closest('[data-preset-select]');
      if (presetSelect) {
        playSfx('nav.switch');
        state.selectedId = presetSelect.dataset.presetSelect;
        paint(host);
        return;
      }

      const blockAction = event.target.closest('[data-preset-block-action]');
      if (blockAction) {
        event.stopPropagation();
        playSfx('nav.sound');
        const index = Number(blockAction.closest('[data-cs-preset-block-card]')?.dataset.csPresetBlockCard);
        const action = blockAction.dataset.presetBlockAction;
        exports.store.update((data) => {
          const blocks = data.presets.find((p) => p.id === state.selectedId)?.blocks || [];
          if (action === 'delete') blocks.splice(index, 1);
        });
        paint(host);
        return;
      }

      const blockSwitch = event.target.closest('[data-preset-block-switch]');
      if (blockSwitch) {
        event.stopPropagation();
        playSfx('nav.sound');
        const index = Number(blockSwitch.closest('[data-cs-preset-block-card]')?.dataset.csPresetBlockCard);
        exports.store.update((data) => {
          const block = data.presets.find((p) => p.id === state.selectedId)?.blocks?.[index];
          if (block) block.enabled = block.enabled === false;
        });
        paint(host);
        return;
      }

      const blockCard = event.target.closest('[data-cs-preset-block-card]');
      if (blockCard) {
        playSfx('nav.switch');
        state.blockListScrollTop = blockCard.closest('.cs-preset-block-list-scroll')?.scrollTop || state.blockListScrollTop;
        state.blockIndex = Number(blockCard.dataset.csPresetBlockCard);
        state.view = 'blockEdit';
        paint(host);
        return;
      }

      const infoPick = event.target.closest('[data-preset-info-pick]');
      if (infoPick) {
        playSfx('nav.switch');
        state.selectedInfoSourceId = infoPick.dataset.presetInfoPick || '';
        paint(host);
        return;
      }

      const worldBookPick = event.target.closest('[data-preset-worldbook-pick]');
      if (worldBookPick) {
        playSfx('nav.switch');
        state.selectedWorldBookId = worldBookPick.dataset.presetWorldbookPick || '';
        paint(host);
        return;
      }

      const addBlockButton = event.target.closest('[data-preset-add-block]');
      if (addBlockButton) {
        playSfx('nav.switch');
        savePresetName(host);
        addBlock(addBlockButton.dataset.presetAddBlock, host);
        paint(host);
        return;
      }

      const roleButton = event.target.closest('[data-preset-role-toggle]');
      if (roleButton) {
        playSfx('nav.sound');
        const current = roleCycle.indexOf(roleButton.textContent.trim());
        const next = roleCycle[(current + 1) % roleCycle.length];
        roleButton.textContent = next;
        roleButton.dataset.role = next;
        roleButton.className = `cs-preset-role-toggle cs-preset-role-toggle--${next}`;
        return;
      }

      const specialRoleButton = event.target.closest('[data-preset-special-role-toggle]');
      if (specialRoleButton) {
        playSfx('nav.sound');
        const current = roleCycleSpecial.indexOf(specialRoleButton.dataset.role || '');
        const next = roleCycleSpecial[(current + 1) % roleCycleSpecial.length];
        specialRoleButton.textContent = next === 'real-turns' ? '真实交替' : next;
        specialRoleButton.dataset.role = next;
        specialRoleButton.className = `cs-preset-role-toggle cs-preset-role-toggle--${next}`;
        exports.store.update((data) => {
          const block = data.presets.find((p) => p.id === state.selectedId)?.blocks?.[state.blockIndex];
          if (block) block.messageRole = next;
        });
        return;
      }

      const previewBlockToggle = event.target.closest('[data-preset-preview-block-toggle]');
      if (previewBlockToggle) {
        event.preventDefault();
        playSfx('nav.sound');
        const previewBlock = previewBlockToggle.closest('.cs-preset-preview-block');
        const isCollapsed = previewBlock && previewBlock.classList.toggle('is-collapsed');
        previewBlockToggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        return;
      }

      const action = event.target.closest('[data-preset-action]')?.dataset.presetAction;
      if (action === 'create') {
        playSfx('nav.switch');
        const id = exports.store.uid('preset');
        exports.store.update((data) => {
          data.presets.push({
            id,
            name: '新预设',
            blocks: [{ role: 'system', name: '消息块 1', content: '', enabled: true }],
          });
        });
        state.selectedId = id;
        state.view = 'edit';
        paint(host);
        return;
      }
      if (action === 'edit') {
        if (!getSelected(exports.store.get())) return;
        playSfx('nav.switch');
        if (state.view !== 'blockEdit') state.blockListScrollTop = 0;
        state.view = 'edit';
        state.addMenuOpen = false;
        paint(host);
        return;
      }
      if (action === 'list') {
        playSfx('nav.switch');
        state.view = 'list';
        state.addMenuOpen = false;
        paint(host);
        return;
      }
      if (action === 'preview') {
        if (!getSelected(exports.store.get())) return;
        playSfx('nav.switch');
        state.view = 'preview';
        state.addMenuOpen = false;
        paint(host);
        return;
      }
      if (action === 'add-info-confirm') {
        playSfx('chat.send');
        addSelectedInfoBlock(host);
        return;
      }
      if (action === 'add-worldbook-confirm') {
        playSfx('chat.send');
        addSelectedWorldBook(host);
        return;
      }
      if (action === 'save-preset' || action === 'save-block') {
        playSfx('chat.send');
        if (action === 'save-preset') state.addMenuOpen = false;
        const saved = action === 'save-preset' ? savePresetName(host) : saveBlock(host);
        showSaveFeedback(host.querySelector(`[data-preset-action="${action}"]`), saved);
        return;
      }
      if (action === 'export') {
        const preset = getSelected(exports.store.get());
        if (preset) {
          playSfx('chat.send');
          exports.store.exportJson(`${preset.name || 'preset'}.json`, preset);
        }
        return;
      }
      if (action === 'import') {
        playSfx('nav.sound');
        host.querySelector('[data-preset-import-file]')?.click();
        return;
      }
      if (action === 'add-menu') {
        playSfx('nav.sound');
        state.addMenuOpen = !state.addMenuOpen;
        paint(host);
        return;
      }
    });

    host.addEventListener('change', (event) => {
      if (!event.target.matches('[data-preset-import-file]')) return;
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (!files.length) return;
      Promise.allSettled(files.map((file) => exports.store.readJsonFile(file).then((payload) => ({ file, payload })))).then((results) => {
        const imported = [];
        exports.store.update((data) => {
          const usedIds = new Set((data.presets || []).map((preset) => preset.id));
          for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const fallbackName = result.value.file.name.replace(/\.json$/i, '');
            const items = importedPresetItems(result.value.payload);
            items.forEach((item, index) => {
              const preset = normalizeImportedPreset(
                item,
                items.length > 1 ? `${fallbackName} ${index + 1}` : fallbackName,
                usedIds
              );
              data.presets.push(preset);
              imported.push(preset);
            });
          }
        });
        if (imported.length) {
          playSfx('chat.send');
          state.selectedId = imported[imported.length - 1].id;
          state.view = 'list';
          paint(host);
        }
        const failed = results.filter((result) => result.status === 'rejected').length;
        if (failed) alert(`${failed} 个预设 JSON 导入失败`);
        else if (!imported.length) alert('没有找到可导入的预设 JSON');
      });
    });

    let liveFrame = 0;
    window.addEventListener('casino2d-table-info-changed', () => {
      if (liveFrame || modal.hidden || state.view !== 'preview' || !host.getClientRects().length) return;
      liveFrame = requestAnimationFrame(() => {
        liveFrame = 0;
        const preset = getSelected(exports.store.get());
        if (state.view === 'preview' && preset) refreshPresetPreview(host, preset);
      });
    });
    window.addEventListener('casino2d-settings-changed', () => paint(host));
  },
  refresh(modal) {
    const host = modal?.querySelector('[data-preset-host]');
    if (host && state.view === 'preview') paint(host);
  },
};

export const presetSection = exports.presetSection;
