import { readMahjongInfo, readMahjongRounds } from '../../mahjong/model-actions.js';
import { readHoldemInfo } from '../../games/holdem/model-actions.js';
import { readBlackjackInfo } from '../../games/blackjack/model-actions.js';
import { readTableRounds } from '../../core/table-log.mjs';

/**
 * info-block-settings.js —— 通用及五桌的信息块目录与预览。
 *
 * 【模块职责】
 * 1. 提供内置只读动态信息块（挂载于 `window.Casino2dSettings.infoBlockCatalog`）：
 *    - 通用：`<character_profile>`（角色信息，自动反查预设绑定角色）、`<user_profile>`（玩家信息）
 *    - 德州：`<holdem_table>`（牌桌公共状态）、`<holdem_hand>`（当前角色手牌、筹码与牌型）
 *    - 21点：`<blackjack_table>`（牌桌公共状态）、`<blackjack_hand>`（当前角色手牌、筹码与点数）
 *    - 麻将：`<mahjong_table>`（牌桌公共状态）、`<mahjong_hand>`（当前角色手牌、自风、点数与听牌）
 *    - 斗地主和 UNO：各有牌桌和手牌，另有独立的牌桌记录，按顺序混排出牌与发言；设置中使用示例预览。
 * 2. 按分组展示可折叠的 XML 内容预览。
 */

import { settingsStore } from '../settings-store.js';
import { readDoudizhuInfo } from '../../doudizhu/info-blocks.js';
import { readUnoInfo } from '../../uno/info-blocks.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const GROUPS = [
  ['general', '通用'],
  ['holdem', '德州'],
  ['blackjack', '21点'],
  ['mahjong', '麻将'],
  ['doudizhu', '斗地主'],
  ['uno', 'UNO'],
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

// 预设和信息块页面共享同一目录；牌局数据由对应桌的实时读取器提供。
const DYNAMIC_BLOCKS = [
  { id: 'character-profile', group: 'general', name: '通用 · 角色人设', tag: 'character_profile', subtitle: '当前发言角色或预设绑定角色的名称与简介', value: formatCharacterProfile },
  { id: 'user-profile', group: 'general', name: '通用 · 玩家资料', tag: 'user_profile', subtitle: '通用设置中填写的玩家名称与人设简介', value: formatUserProfile },
  ...[
    ['holdem', '德州', readHoldemInfo],
    ['blackjack', '21点', readBlackjackInfo],
    ['mahjong', '麻将', readMahjongInfo],
    ['doudizhu', '斗地主', readDoudizhuInfo],
    ['uno', 'UNO', readUnoInfo],
  ].flatMap(([game, label, read]) => {
    const entries = [
      ['table', '牌桌', '当前牌局的公开场面'],
      ['hand', '手牌', '当前视角的手牌'],
      ...(game === 'mahjong' ? [['river', '牌河', '各家舍牌及被取走的标记']] : []),
      ['log', '牌桌记录', '按发生顺序排列的公开动作与发言'],
    ];
    return entries.map(([kind, name, subtitle]) => ({
      id: `${game}-${kind}`, group: game, name: `${label} · ${name}`,
      tag: `${game}_${kind}`, subtitle, value: (ctx) => read(kind, ctx),
    }));
  }),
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
      const value = readDynamicValue(item.id, { preview: true });
      return {
        ...item,
        readonly: true,
        content: value ? xmlInfoBlock(item.tag, value) : `<${item.tag}>\n暂无可用数据\n</${item.tag}>`,
      };
    });
}

function refreshLiveFields(host, game) {
  for (const item of dynamicInfoBlocks(game)) {
    const field = host.querySelector(`[data-info-block-id="${item.id}"] textarea`);
    if (field && field.value !== item.content) field.value = item.content;
  }
}

const roundHistoryIds = new Set(['doudizhu-log', 'uno-log', 'mahjong-log']);
const roundStatus = { playing: '进行中', finished: '已结束', restarted: '已重开' };

const readHistory = (game) => game === 'mahjong' ? readMahjongRounds() : readTableRounds(game);

function renderRounds(rounds) {
  if (!rounds.length) return '<p>暂无牌桌记录</p>';
  return rounds.slice().reverse().map(({ number, label, current, status, content }) => `
    <details data-table-round="${number}" ${current ? 'open' : ''}>
      <summary>${label ? esc(label) : `第 ${number} 局`}${current ? '（当前）' : ''} · <span>${roundStatus[status]}</span></summary>
      <pre>${esc(content || '本局暂无记录')}</pre>
    </details>
  `).join('');
}

function refreshRounds(host, game) {
  const body = host.querySelector(`[data-table-round-history="${game}"]`);
  if (!body) return;
  const rounds = readHistory(game);
  const structure = rounds.map(({ number, current }) => `${number}:${current}`).join(',');
  if (body.dataset.structure !== structure) {
    body.innerHTML = renderRounds(rounds);
    body.dataset.structure = structure;
    return;
  }
  const current = rounds.find((round) => round.current);
  if (!current) return;
  const active = body.querySelector(`[data-table-round="${current.number}"]`);
  const status = active?.querySelector('summary span');
  const log = active?.querySelector('pre');
  const content = current.content || '本局暂无记录';
  if (status && status.textContent !== roundStatus[current.status]) status.textContent = roundStatus[current.status];
  if (log && log.textContent !== content) log.textContent = content;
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
  const hasRoundHistory = readonly && roundHistoryIds.has(block.id);
  let bodyHtml = null;
  if (readonly && !hasRoundHistory && tabName !== 'doudizhu' && content.includes('\n\n')) {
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
      ${hasRoundHistory
        ? `<div class="cs-info-block-card__body cs-info-block-rounds" data-cs-info-block-card-body="${index}" data-table-round-history="${tabName}">${renderRounds(readHistory(tabName))}</div>`
        : bodyHtml != null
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
  const count = tabs.children.length;
  if (w > 40 && count > 0) {
    const gap = 8;
    const total = Math.max(0, w - gap * (count - 1));
    const base = Math.floor(total / count);
    const rem = total - base * count;
    const cols = Array.from({ length: count }, (_, i) => `${base + (i < rem ? 1 : 0)}px`).join(' ');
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
        if (['doudizhu', 'blackjack', 'holdem', 'mahjong'].includes(state.activeTab)) refreshLiveFields(host, state.activeTab);
        refreshRounds(host, state.activeTab);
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

    let liveFrame = 0;
    window.addEventListener('casino2d-table-info-changed', () => {
      if (liveFrame || modal.hidden || !['doudizhu', 'uno', 'blackjack', 'holdem', 'mahjong'].includes(state.activeTab) || !host.getClientRects().length) return;
      liveFrame = requestAnimationFrame(() => {
        liveFrame = 0;
        if (['doudizhu', 'blackjack', 'holdem', 'mahjong'].includes(state.activeTab)) refreshLiveFields(host, state.activeTab);
        refreshRounds(host, state.activeTab);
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
