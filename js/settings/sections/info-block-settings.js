/**
 * info-block-settings.js —— 信息块目录与板块（通用 / 德州 / 21点 / 麻将 四大无缝连通 Tab）
 *
 * 【模块职责】
 * 1. 提供 9 个内置只读动态信息块（挂载于 `window.Casino2dSettings.infoBlockCatalog`）：
 *    - 通用：`<character_profile>`（角色信息，自动反查预设绑定角色）、`<user_profile>`（玩家信息）、`<table_chat>`（牌桌对话）
 *    - 德州：`<holdem_table>`（牌桌公共状态）、`<holdem_hand>`（当前角色手牌、筹码与牌型）
 *    - 21点：`<blackjack_table>`（牌桌公共状态）、`<blackjack_hand>`（当前角色手牌、筹码与点数）
 *    - 麻将：`<mahjong_table>`（牌桌公共状态）、`<mahjong_hand>`（当前角色手牌、自风、点数与听牌）
 * 2. 顶部四大无缝连通 Tab + 手风琴折叠卡片实时预览 XML 内容。
 */

import { settingsStore } from '../settings-store.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const GROUPS = [
  ['general', '通用'],
  ['holdem', '德州'],
  ['blackjack', '21点'],
  ['mahjong', '麻将'],
];

const DEFAULT_BIOS = {
  'npc-hermione': '格兰芬多优等生，打牌严谨喜欢算概率，最看不惯罗恩盲目跟注和德拉科虚张声势。',
  'npc-draco': '斯莱特林少爷，牌风嚣张爱用筹码施压，顺风时喜欢嘲讽对手。',
  'npc-ginny': '果敢利落的进攻型牌手，敢在关键轮次果断加注。',
  'npc-ron': '凭直觉打牌的乐天派，容易上头跟注，偶尔能闷出奇迹牌。',
  'npc-luna': '思维跳脱的拉文克劳少女，出牌路数难以捉摸，常常用古灵精怪的理由看牌。',
  'npc-arthur': '温和沉稳的牌桌老手与荷官，热衷观察麻瓜扑克与筹码的奇妙门道。',
};

function compactJson(value, depth = 0) {
  const pad = '  '.repeat(depth);
  const nextPad = '  '.repeat(depth + 1);
  if (Array.isArray(value)) {
    const allScalar = value.length && value.every((item) => item == null || ['string', 'number', 'boolean'].includes(typeof item));
    if (allScalar) return `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
    if (!value.length) return '[]';
    return `[\n${value.map((item) => nextPad + compactJson(item, depth + 1)).join(',\n')}\n${pad}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (!entries.length) return '{}';
    const allFlat = depth >= 2 && entries.every(([, v]) => v == null || ['string', 'number', 'boolean'].includes(typeof v) || (Array.isArray(v) && v.every((x) => ['string', 'number', 'boolean'].includes(typeof x))));
    if (allFlat) {
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}: ${compactJson(v, depth + 1)}`).join(', ')}}`;
    }
    return `{\n${entries.map(([key, item]) => `${nextPad}${JSON.stringify(key)}: ${compactJson(item, depth + 1)}`).join(',\n')}\n${pad}}`;
  }
  return JSON.stringify(value);
}

// 根据上下文（预设绑定角色 / 指定角色 / 默认首位 NPC）解析目标角色
function resolveTargetAgent(ctx = {}) {
  const data = exports.store.get();
  const agents = Array.isArray(data.agents) ? data.agents : [];
  const npcs = agents.filter((a) => a && !a.isDefault);
  if (ctx?.agentId) {
    const byId = npcs.find((a) => a.id === ctx.agentId);
    if (byId) return byId;
  }
  if (ctx?.presetId) {
    const bound = npcs.find((a) => String(a.presetId || '').trim() === String(ctx.presetId).trim());
    if (bound) return bound;
  }
  return npcs[0] || { id: 'npc-hermione', name: '赫敏', bio: DEFAULT_BIOS['npc-hermione'] };
}

function getNpcName(id, fallback) {
  const agents = exports.store.get()?.agents || [];
  const found = agents.find((a) => a.id === id);
  return String(found?.name || fallback).trim() || fallback;
}

function formatCharacterProfile(ctx = {}) {
  const agent = resolveTargetAgent(ctx);
  const name = String(agent?.name || '赫敏').trim();
  const bio = String(agent?.bio || '').trim() || DEFAULT_BIOS[agent?.id] || '牌桌常客，性格鲜明。';
  return [`名字：${name}`, `简介：${bio}`].join('\n');
}

function formatUserProfile() {
  const profile = exports.store.get()?.userProfile || {};
  const name = String(profile.name || '').trim() || '玩家';
  const bio = String(profile.bio || '').trim() || '神秘的霍格沃茨转学生，牌风大胆。';
  return [`名字：${name}`, `简介：${bio}`].join('\n');
}

function formatTableChat() {
  const items = Array.from(document.querySelectorAll('.table-chat__stream .chat-item'));
  if (items.length) {
    const lines = items.map((el) => {
      const who = el.querySelector('.chat-item__nameplate')?.textContent?.trim() || '牌客';
      const text = el.querySelector('.chat-item__bubble')?.textContent?.trim() || '';
      return text ? `${who}：${text}` : '';
    }).filter(Boolean);
    if (lines.length) return lines.join('\n\n');
  }
  const n1 = getNpcName('npc-draco', '德拉科');
  const n2 = getNpcName('npc-hermione', '赫敏');
  return [
    `${n1}：就这点筹码也敢跟？`,
    `玩家：翻牌见真章。`,
    `${n2}：底池赔率明明合适，为什么不跟？`,
  ].join('\n\n');
}

function buildHoldemTable() {
  const n1 = getNpcName('npc-hermione', '赫敏');
  const n2 = getNpcName('npc-draco', '德拉科');
  return {
    street: 'turn',
    pot: 340,
    communityCards: ['A♠', 'K♥', '10♠', '4♦'],
    seats: [
      { name: '玩家', chips: 1920, bet: 80, status: 'call' },
      { name: n1, role: 'BTN', chips: 1860, bet: 80, status: 'raise' },
      { name: n2, role: 'BB', chips: 1940, bet: 60, status: 'fold' },
    ],
  };
}

function buildHoldemHand(ctx = {}) {
  const agent = resolveTargetAgent(ctx);
  return {
    name: String(agent?.name || '赫敏').trim(),
    chips: 1860,
    bet: 80,
    status: 'acting',
    holeCards: ['Q♠', 'J♠'],
    handRank: 'straight',
  };
}

function buildBlackjackTable() {
  const dealerName = getNpcName('npc-arthur', '亚瑟');
  const n1 = getNpcName('npc-hermione', '赫敏');
  const n2 = getNpcName('npc-ron', '罗恩');
  return {
    phase: 'player_turn',
    dealer: { name: dealerName, cards: ['10♠', '?'], total: 10, status: 'waiting' },
    seats: [
      { name: n1, chips: 1950, bet: 50, cards: ['A♥', '8♣'], total: 19, status: 'stand' },
      { name: '玩家', chips: 1900, bet: 100, cards: ['9♠', '7♦'], total: 16, status: 'acting' },
      { name: n2, chips: 1800, bet: 200, cards: ['10♣', '6♥', '8♠'], total: 24, status: 'bust' },
    ],
  };
}

function buildBlackjackHand(ctx = {}) {
  const agent = resolveTargetAgent(ctx);
  return {
    name: String(agent?.name || '赫敏').trim(),
    chips: 1950,
    bet: 50,
    cards: ['A♥', '8♣'],
    total: 19,
    status: 'stand',
  };
}

function buildMahjongTable() {
  const n1 = getNpcName('npc-hermione', '赫敏');
  const n2 = getNpcName('npc-draco', '德拉科');
  const n3 = getNpcName('npc-luna', '卢娜');
  return {
    round: '东一局',
    wallRemaining: 38,
    dora: ['6万'],
    lastDiscard: '东家(玩家) 打出 3索',
    seats: [
      { wind: '东', name: '玩家', score: 24000, status: '立直', melds: [], discards: ['北', '9筒', '1万', '3索'] },
      { wind: '南', name: n1, score: 25000, status: '思考中', melds: ['碰:白'], discards: ['东', '9索', '2筒'] },
      { wind: '西', name: n2, score: 25000, status: '等待', melds: [], discards: ['西', '1索', '8万'] },
      { wind: '北', name: n3, score: 25000, status: '等待', melds: [], discards: ['中', '9万', '4筒'] },
    ],
  };
}

function buildMahjongHand(ctx = {}) {
  const agent = resolveTargetAgent(ctx);
  return {
    name: String(agent?.name || '赫敏').trim(),
    wind: '南',
    score: 25000,
    status: '听牌',
    closedHand: ['2万', '3万', '4万', '5筒', '6筒', '7筒', '3索', '4索', '6索', '7索'],
    drawnTile: '5索',
    waits: ['2索', '5索', '8索'],
  };
}

const DYNAMIC_BLOCKS = [
  { id: 'character-profile', group: 'general', name: '通用 · 角色人设', tag: 'character_profile', subtitle: '当前发言角色或预设绑定角色的名称与简介', value: (ctx) => formatCharacterProfile(ctx) },
  { id: 'user-profile', group: 'general', name: '通用 · 玩家资料', tag: 'user_profile', subtitle: '通用设置中填写的玩家名称与人设简介', value: () => formatUserProfile() },
  { id: 'table-chat', group: 'general', name: '通用 · 公开聊天区', tag: 'table_chat', subtitle: '右下角牌桌聊天区的最近对话序列', value: () => formatTableChat() },
  { id: 'holdem-table', group: 'holdem', name: '德州 · 公共牌与场面', tag: 'holdem_table', subtitle: '当前轮次、底池、公共牌与各座位筹码/下注/状态', value: () => buildHoldemTable() },
  { id: 'holdem-hand', group: 'holdem', name: '德州 · 角色的牌', tag: 'holdem_hand', subtitle: '角色自己的筹码、下注、状态、底牌与成牌牌型', value: (ctx) => buildHoldemHand(ctx) },
  { id: 'blackjack-table', group: 'blackjack', name: '21点 · 庄家与场面', tag: 'blackjack_table', subtitle: '当前阶段、荷官明牌与各座位筹码/下注/明牌/点数/状态', value: () => buildBlackjackTable() },
  { id: 'blackjack-hand', group: 'blackjack', name: '21点 · 角色的牌', tag: 'blackjack_hand', subtitle: '角色自己的筹码、下注、手牌、合计点数与状态', value: (ctx) => buildBlackjackHand(ctx) },
  { id: 'mahjong-table', group: 'mahjong', name: '麻将 · 场况与牌河', tag: 'mahjong_table', subtitle: '局次、余牌、宝牌、最近舍牌与四家点数/副露/牌河', value: () => buildMahjongTable() },
  { id: 'mahjong-hand', group: 'mahjong', name: '麻将 · 角色的牌', tag: 'mahjong_hand', subtitle: '角色自己的自风、点数、状态、暗手牌、摸牌与听牌', value: (ctx) => buildMahjongHand(ctx) },
];

function getDynamicBlocks() {
  return DYNAMIC_BLOCKS.map((item) => ({ ...item }));
}

function findDynamicBlock(id) {
  return DYNAMIC_BLOCKS.find((item) => item.id === String(id || '').trim()) || null;
}

function readDynamicValue(id, ctx = {}) {
  const block = findDynamicBlock(id);
  try {
    return block?.value?.(ctx);
  } catch {
    return undefined;
  }
}

function normalizeGroup(value) {
  const key = String(value ?? '').trim();
  if (GROUPS.some(([id]) => id === key)) return key;
  return GROUPS[0][0];
}

exports.infoBlockCatalog = {
  GROUPS,
  getDynamicBlocks,
  findDynamicBlock,
  readDynamicValue,
  compactJson,
  normalizeGroup,
  resolveTargetAgent,
};

const state = {
  activeTab: 'general',
  scrollTopByTab: {},
  expandedIdByTab: {},
};

function xmlInfoBlock(tag, value) {
  if (!value) return '';
  return `<${tag}>\n${typeof value === 'string' ? value : compactJson(value)}\n</${tag}>`;
}

function dynamicInfoBlocks(tabName) {
  return getDynamicBlocks()
    .filter((item) => item.group === tabName)
    .map((item) => {
      const value = readDynamicValue(item.id);
      return {
        ...item,
        readonly: true,
        content: value ? xmlInfoBlock(item.tag, value) : `<${item.tag}>\n暂无可用数据\n</${item.tag}>`,
      };
    });
}

function getBlocksByTab(tabName, data = exports.store.get()) {
  const stored = (Array.isArray(data.infoBlocks) ? data.infoBlocks : []).filter((block) => String(block?.group || '').trim() === tabName);
  return [...dynamicInfoBlocks(tabName), ...stored];
}

function renderTabs() {
  return `
    <nav class="cs-info-block-tabs" aria-label="信息块分类">
      ${GROUPS.map(([id, label]) => `
        <button class="cs-info-block-tab ${state.activeTab === id ? 'is-active' : ''}" type="button" data-info-block-tab="${id}" aria-pressed="${state.activeTab === id ? 'true' : 'false'}">${esc(label)}</button>
      `).join('')}
    </nav>
  `;
}

function renderCard(block, index, tabName) {
  const title = String(block?.name || `信息块 ${index + 1}`).trim();
  const readonly = block?.readonly === true;
  const content = String(block?.content || '').trim();
  const expanded = state.expandedIdByTab[tabName] === block.id;
  let bodyHtml = null;
  if (readonly && content.includes('\n\n')) {
    const [openTag, ...rest] = content.split('\n');
    const closeIndex = rest.lastIndexOf('</' + openTag.slice(1).split('>')[0].trim() + '>');
    if (closeIndex > 0) {
      const inner = rest.slice(0, closeIndex).join('\n');
      const closeTag = rest[closeIndex];
      bodyHtml = `${esc(openTag)}\n` + inner.split('\n\n').map((part) => esc(part)).join('<div class="cs-preset-preview-separator" aria-hidden="true"></div>') + `\n${esc(closeTag)}`;
    }
  }
  return `
    <div class="cs-info-block-card ${expanded ? 'is-expanded' : ''}" data-cs-info-block-card data-info-block-id="${esc(block.id)}" data-cs-info-block-card-index="${index}" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${esc(title)}">
      <button class="cs-info-block-card__head" type="button" data-cs-info-block-card-toggle>${esc(title)}</button>
      ${bodyHtml != null
        ? `<div class="cs-info-block-card__body" data-cs-info-block-card-body="${index}">${bodyHtml}</div>`
        : `<textarea class="cs-info-block-card__body" data-cs-info-block-card-body="${index}" ${readonly ? 'readonly' : `data-info-block-edit="${esc(block.id)}"`} spellcheck="false">${esc(content)}</textarea>`}
    </div>
  `;
}

function renderPanel(tabName, data) {
  const blocks = getBlocksByTab(tabName, data);
  const active = tabName === state.activeTab;
  return `
    <div class="cs-info-block-panel ${active ? 'is-active' : ''}" data-info-block-panel="${tabName}" ${active ? '' : 'hidden'}>
      ${blocks.length ? blocks.map((b, i) => renderCard(b, i, tabName)).join('') : '<div class="cs-info-block-card__placeholder">暂无信息块</div>'}
    </div>
  `;
}

function renderPage(data) {
  state.activeTab = normalizeGroup(state.activeTab);
  return `
    <section class="cs-info-block-page" data-info-block-root aria-label="信息块设置">
      ${renderTabs()}
      <section class="cs-info-block-content" aria-label="信息块内容区">
        ${GROUPS.map(([id]) => renderPanel(id, data)).join('')}
      </section>
    </section>
  `;
}

function rememberScroll(host) {
  const panel = host?.querySelector(`[data-info-block-panel="${state.activeTab}"]`);
  if (panel) state.scrollTopByTab[state.activeTab] = panel.scrollTop || 0;
}

function restoreScroll(host) {
  const apply = () => {
    const panel = host?.querySelector(`[data-info-block-panel="${state.activeTab}"]`);
    if (panel) panel.scrollTop = Number(state.scrollTopByTab[state.activeTab]) || 0;
  };
  apply();
  requestAnimationFrame(apply);
}

function refreshTopLineGap(host) {
  const root = host?.querySelector('[data-info-block-root]');
  const tabs = host?.querySelector('.cs-info-block-tabs');
  const content = host?.querySelector('.cs-info-block-content');
  if (!root || !tabs || !content) return;
  const w = Math.round(content.getBoundingClientRect().width);
  if (w > 40) {
    const gap = 8;
    const total = Math.max(0, w - gap * 3);
    const base = Math.floor(total / 4);
    const rem = total - base * 4;
    const cols = [0, 1, 2, 3].map((i) => `${base + (i < rem ? 1 : 0)}px`).join(' ');
    tabs.style.gap = `${gap}px`;
    tabs.style.gridTemplateColumns = cols;
  }
}

function paint(host) {
  if (!host) return;
  rememberScroll(host);
  host.innerHTML = renderPage(exports.store.get());
  restoreScroll(host);
  requestAnimationFrame(() => refreshTopLineGap(host));
}

function setTab(host, tabName) {
  rememberScroll(host);
  state.activeTab = normalizeGroup(tabName);
  host.querySelectorAll('[data-info-block-tab]').forEach((button) => {
    const active = button.dataset.infoBlockTab === state.activeTab;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  host.querySelectorAll('[data-info-block-panel]').forEach((panel) => {
    const active = panel.dataset.infoBlockPanel === state.activeTab;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  });
  restoreScroll(host);
  requestAnimationFrame(() => refreshTopLineGap(host));
}

function toggleCard(card) {
  const panel = card.closest('[data-info-block-panel]');
  const tabName = panel?.dataset?.infoBlockPanel || state.activeTab;
  const wasExpanded = card.classList.contains('is-expanded');
  panel?.querySelectorAll('[data-cs-info-block-card].is-expanded').forEach((item) => {
    item.classList.remove('is-expanded');
    item.setAttribute('aria-expanded', 'false');
  });
  const expanded = !wasExpanded;
  card.classList.toggle('is-expanded', expanded);
  card.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  state.expandedIdByTab[tabName] = expanded ? card.dataset.infoBlockId : '';
}

exports.infoBlockSection = {
  render() {
    return `<div data-info-block-host style="width:100%;height:100%;min-width:0;min-height:0"></div>`;
  },
  bind(modal) {
    const host = modal.querySelector('[data-info-block-host]');
    if (!host) return;
    paint(host);

    host.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-info-block-tab]');
      if (tab) {
        event.preventDefault();
        playSfx('nav.switch');
        setTab(host, tab.dataset.infoBlockTab);
        return;
      }
      const body = event.target.closest('[data-cs-info-block-card-body]');
      const edit = event.target.closest('[data-info-block-edit]');
      const card = event.target.closest('[data-cs-info-block-card]');
      if (card && !body && !edit) {
        event.preventDefault();
        playSfx('nav.sound');
        toggleCard(card);
      }
    });

    host.addEventListener('input', (event) => {
      const input = event.target.closest('[data-info-block-edit]');
      if (!input) return;
      const key = String(input.dataset.infoBlockEdit || '').trim();
      if (!key) return;
      exports.store.update((data) => {
        const blocks = Array.isArray(data.infoBlocks) ? data.infoBlocks : [];
        const block = blocks.find((item) => item.id === key);
        if (block) block.content = String(input.value || '');
      });
    });

    window.addEventListener('resize', () => refreshTopLineGap(host));
    window.addEventListener('casino2d-settings-changed', () => {
      if (document.activeElement?.closest?.('[data-info-block-host]')) return;
      paint(host);
    });
  },
  refresh(modal) {
    const host = modal?.querySelector?.('[data-info-block-host]');
    if (host) {
      paint(host);
      requestAnimationFrame(() => refreshTopLineGap(host));
    }
  },
};

export const infoBlockCatalog = exports.infoBlockCatalog;
export const infoBlockSection = exports.infoBlockSection;
