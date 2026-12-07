/**
 * agent-settings.js —— Agent配置板块（德州 / 21点 / 麻将 / UNO 四玩法无缝连通 Tab）
 *
 * 【模块职责】
 * 1. 顶部四玩法无缝连通 Tab：
 *    - 德州 · 角色（holdem -> data.agents，1~6号位/荷官/未上桌）
 *    - 21点 · 角色（blackjack -> data.blackjackAgents，1~4号位/荷官/未上桌）
 *    - 麻将 · 角色（mahjong -> data.mahjongAgents，自家/下家/对家/上家/未上桌）
 *    - UNO · 角色（uno -> data.unoAgents，1~3号位/未上桌，头像与对局内立绘同源）
 * 2. 座位防重座互换：选择已被其他角色占用的座位时，自动与原占座角色互换座位。
 * 3. 麻将角色专属配置：
 *    - 语音选择（10 位日麻语音角色）+ 右侧 SVG 喇叭图标点击轮播试听原声台词（音量受通用设置控制）。
 *    - 皮肤选择（角色内置皮肤 + 该角色专属的自定义皮肤方案 + 新建自定义皮肤方案）。
 *    - 自定义皮肤方案创建/编辑抽屉：左半区上下排列「角色头像（1:1 裁剪）」与「动作播报（3:4 定高隐藏框外）」，
 *      右半区齐高排列「结算立绘（9:16 定高隐藏框外）」；动作播报与结算立绘完整保留原图不裁切。
 * 4. 角色头像 1:1 交互裁剪弹窗：输出 256×256 PNG，1x 锁定居中，放大后严格钳制拖拽偏移防止露出黑底空边。
 */

import { settingsStore } from '../settings-store.js';
import { showSaveFeedback } from '../save-feedback.mjs';
import { readModelOutput, readPendingModelRequest } from '../../core/model-output.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;

const IS_SUBDIR_PAGE = (() => {
  try {
    const p = decodeURIComponent(location.pathname || '');
    return p.includes('/html示例/') || p.includes('\\html示例\\');
  } catch {
    return false;
  }
})();

const ASSET_ROOT = IS_SUBDIR_PAGE ? '../assets/' : './assets/';
const HUD_PORTRAIT_DIR = `${ASSET_ROOT}portraits/hud/`;

const esc = (val) => String(val ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const AGENT_TABS = [
  ['holdem', '德州 · 角色'],
  ['blackjack', '21点 · 角色'],
  ['mahjong', '麻将 · 角色'],
  ['uno', 'UNO · 角色'],
  ['doudizhu', '斗地主 · 角色'],
];

const HOLDEM_SEATS = [
  { id: '', name: '未上桌' },
  { id: '1', name: '1号位' },
  { id: '2', name: '2号位' },
  { id: '3', name: '3号位' },
  { id: '4', name: '4号位' },
  { id: '5', name: '5号位' },
  { id: '6', name: '6号位' },
  { id: 'dealer', name: '荷官' },
];

const BLACKJACK_SEATS = [
  { id: '', name: '未上桌' },
  { id: '1', name: '1号位' },
  { id: '2', name: '2号位' },
  { id: '3', name: '3号位' },
  { id: '4', name: '4号位' },
  { id: 'dealer', name: '荷官' },
];

const MAHJONG_SEATS = [
  { id: '', name: '未上桌' },
  { id: '0', name: '自家' },
  { id: '1', name: '下家' },
  { id: '2', name: '对家' },
  { id: '3', name: '上家' },
];

/* UNO 0 号位固定是玩家自己，可配置的只有三名对手 */
const UNO_SEATS = [
  { id: '', name: '未上桌' },
  { id: '1', name: '1号位' },
  { id: '2', name: '2号位' },
  { id: '3', name: '3号位' },
];

const DOUDIZHU_SEATS = [
  { id: '', name: '未上桌' },
  { id: '1', name: '对家' },
  { id: '2', name: '右家' },
];

const SEATS_BY_TAB = {
  holdem: HOLDEM_SEATS,
  blackjack: BLACKJACK_SEATS,
  mahjong: MAHJONG_SEATS,
  uno: UNO_SEATS,
  doudizhu: DOUDIZHU_SEATS,
};

const MAHJONG_VOICE_CHARS = [
  { id: 'gintoki', name: '坂田银时', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'katsura', name: '桂小太郎', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'sakamoto', name: '坂本辰马', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'takasugi', name: '高杉晋助', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'akagi', name: '赤木', skins: ['default', 'bond', 'collab', 'showdown-of-light-and-shadow'] },
  { id: 'washizu', name: '鹫巢岩', skins: ['default', 'bond', 'collab', 'showdown-of-light-and-shadow'] },
  { id: 'yumeko', name: '蛇喰梦子', skins: ['default', 'bond', 'collab', 'floral-dance'] },
  { id: 'kirari', name: '桃喰绮罗莉', skins: ['default', 'bond', 'collab', 'floral-dance'] },
  { id: 'mary', name: '早乙女芽亚里', skins: ['default', 'bond', 'collab', 'floral-dance'] },
  { id: 'midari', name: '生志摩妄', skins: ['default', 'bond', 'collab', 'floral-dance'] },
];

const MAHJONG_SKIN_LABELS = {
  default: '默认',
  bond: '羁绊',
  collab: '联动',
  'floral-dance': '花之舞',
  'showdown-of-light-and-shadow': '光影对决',
  "all-the-world's-a-table": '天地皆牌桌',
};

const VOICE_SAMPLE_FILES = [
  'voice/extra/match start.mp3',
  'voice/actions/action - riichi.mp3',
  'voice/actions/action - tsumo.mp3',
  'voice/actions/action - ron.mp3',
  'voice/actions/action - pon.mp3',
];

const state = {
  activeTab: 'holdem',
  openBioIds: new Set(),
  openSkinCreatorAgentId: '',
  skinDraft: { id: '', agentId: '', name: '', smallhead: '', bighead: '', full: '' },
  pendingDeleteId: '',
  pendingDeleteSkinId: '',
  scrollTopByTab: {},
  portal: null,
  openBtn: null,
  cleanup: null,
  cropState: null,
  previewAudio: null,
  previewAgentId: '',
  previewVoiceCursor: {},
};

function getAgentCustomSkins(agentId, data) {
  return (data.mahjongCustomSkins || []).filter((s) => s && s.agentId === agentId);
}

function findAgentCustomSkin(agent, data) {
  return getAgentCustomSkins(agent.id, data).find((s) => s.id === agent.skin) || null;
}

function stopVoicePreview(root) {
  if (state.previewAudio) {
    try {
      state.previewAudio.pause();
      state.previewAudio.currentTime = 0;
    } catch {}
    state.previewAudio = null;
  }
  state.previewAgentId = '';
  if (root) {
    root.querySelectorAll('[data-agent-voice-preview].is-playing').forEach((btn) => {
      btn.classList.remove('is-playing');
    });
  }
}

function playVoicePreview(root, agentId, btnEl) {
  const data = exports.store.get();
  const agent = (data.mahjongAgents || []).find((a) => a.id === agentId);
  if (!agent) return;
  if (state.previewAudio && state.previewAgentId === agentId) {
    stopVoicePreview(root);
    return;
  }
  stopVoicePreview(root);

  const voiceChar = String(agent.voiceChar || 'gintoki').trim();
  const idx = Number(state.previewVoiceCursor[voiceChar] || 0) % VOICE_SAMPLE_FILES.length;
  state.previewVoiceCursor[voiceChar] = idx + 1;
  const relFile = VOICE_SAMPLE_FILES[idx];
  const volPct = Number(data?.generalSettings?.voiceVolume ?? 80);
  const volume = Math.max(0, Math.min(1, volPct / 100));

  const bases = [`${ASSET_ROOT}mahjong/characters/`, './assets/mahjong/characters/', '../assets/mahjong/characters/'];
  let baseIdx = 0;

  const tryPlay = () => {
    if (baseIdx >= bases.length) {
      stopVoicePreview(root);
      return;
    }
    const url = `${bases[baseIdx]}${voiceChar}/${relFile}`;
    baseIdx += 1;
    const audio = new Audio(url);
    audio.volume = volume;
    state.previewAudio = audio;
    state.previewAgentId = agentId;
    btnEl?.classList.add('is-playing');

    audio.addEventListener('ended', () => {
      if (state.previewAudio === audio) stopVoicePreview(root);
    });
    audio.addEventListener('error', () => {
      if (state.previewAudio === audio) tryPlay();
    });
    audio.play().catch(() => {
      if (state.previewAudio === audio) tryPlay();
    });
  };

  tryPlay();
}

function getListKey(tab = state.activeTab) {
  if (tab === 'blackjack') return 'blackjackAgents';
  if (tab === 'mahjong') return 'mahjongAgents';
  if (tab === 'uno') return 'unoAgents';
  if (tab === 'doudizhu') return 'doudizhuAgents';
  return 'agents';
}

function getAgentsForTab(data, tab = state.activeTab) {
  return Array.isArray(data[getListKey(tab)]) ? data[getListKey(tab)] : [];
}

function labelOf(items, id, fallback) {
  return (items || []).find((item) => item.id === id)?.name || fallback;
}

function resolveSelectLabel(agent, kind, data) {
  if (kind === 'seat') {
    const seatPool = SEATS_BY_TAB[state.activeTab] ?? HOLDEM_SEATS;
    return { text: labelOf(seatPool, String(agent.seat || ''), '未上桌'), inherited: !agent.seat };
  }
  if (kind === 'voiceChar') {
    return { text: labelOf(MAHJONG_VOICE_CHARS, String(agent.voiceChar || 'gintoki'), '坂田银时'), inherited: false };
  }
  if (kind === 'skin') {
    const skinId = String(agent.skin || 'default');
    const custom = findAgentCustomSkin(agent, data);
    if (custom) return { text: custom.name, inherited: false };
    return { text: MAHJONG_SKIN_LABELS[skinId] || '默认', inherited: false };
  }

  const items = kind === 'api' ? data.apiConfigs : data.presets;
  const selectedId = kind === 'api' ? agent.apiId : agent.presetId;
  const kindLabel = kind === 'api' ? 'API' : '预设';

  if (agent.isDefault) {
    return {
      text: labelOf(items, selectedId, `未配置${kindLabel}`),
      inherited: false,
    };
  }
  if (!selectedId) {
    return { text: '跟随默认', inherited: true };
  }
  const matched = (items || []).find((item) => item.id === selectedId);
  if (!matched) {
    return { text: '跟随默认', inherited: true };
  }
  return { text: matched.name, inherited: false };
}

function renderSelectControl(agent, kind, data, extraClass = '') {
  const labelMap = { api: 'API', preset: '预设', seat: state.activeTab === 'mahjong' ? '座位' : '位置', voiceChar: '语音', skin: '皮肤' };
  const label = labelMap[kind] || kind;
  const resolved = resolveSelectLabel(agent, kind, data);
  return `
    <label class="cs-agent-card__field ${extraClass}">
      <span class="cs-agent-card__field-label">${label}：</span>
      <button
        class="cs-agent-card__select-btn ${resolved.inherited ? 'is-inherited' : ''}"
        type="button"
        data-agent-select-btn="${esc(agent.id)}-${esc(kind)}"
        data-agent-id="${esc(agent.id)}"
        data-agent-kind="${esc(kind)}"
        aria-haspopup="listbox"
        aria-expanded="false"
      >
        <span>${esc(resolved.text)}</span>
      </button>
    </label>
  `;
}

function renderBioControl(agent) {
  const isOpen = state.openBioIds.has(agent.id);
  const cleanBio = String(agent.bio || '').trim().replace(/\s+/g, ' ');
  return `
    <div class="cs-agent-card__field">
      <span class="cs-agent-card__field-label">简介：</span>
      <button
        class="cs-agent-card__select-btn"
        type="button"
        data-agent-bio-toggle="${esc(agent.id)}"
        aria-expanded="${isOpen ? 'true' : 'false'}"
      >
        <span data-agent-bio-summary="${esc(agent.id)}">${esc(cleanBio || '未配置简介')}</span>
      </button>
    </div>
  `;
}

function rememberScroll(root) {
  const page = root?.querySelector('.cs-agent-page');
  if (page) state.scrollTopByTab[state.activeTab] = page.scrollTop || 0;
}

function restoreScroll(root) {
  const apply = () => {
    const page = root?.querySelector('.cs-agent-page');
    if (page) page.scrollTop = Number(state.scrollTopByTab[state.activeTab]) || 0;
  };
  apply();
  requestAnimationFrame(apply);
}

function refreshAgentTabsGap(root) {
  const tabs = root?.querySelector('.cs-agent-tabs');
  const content = root?.querySelector('.cs-agent-content');
  if (!tabs || !content) return;
  const w = Math.round(content.getBoundingClientRect().width);
  if (w > 40) {
    const gap = 8;
    const count = AGENT_TABS.length;
    const total = Math.max(0, w - gap * (count - 1));
    const base = Math.floor(total / count);
    const rem = total - base * count;
    const cols = Array.from({ length: count }, (_, i) => `${base + (i < rem ? 1 : 0)}px`).join(' ');
    tabs.style.gap = `${gap}px`;
    tabs.style.gridTemplateColumns = cols;
  }
}

function closePortal() {
  state.cleanup?.();
  state.cleanup = null;
  state.portal?.remove();
  state.portal = null;
  if (state.openBtn) {
    state.openBtn.setAttribute('aria-expanded', 'false');
    state.openBtn = null;
  }
}

function positionPortal(button, portal) {
  const rect = button.getBoundingClientRect();
  const margin = 8;
  const width = Math.min(Math.max(rect.width, 200), window.innerWidth - margin * 2);
  let left = rect.left;
  if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
  left = Math.max(margin, left);
  const spaceBelow = window.innerHeight - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
  portal.style.width = `${width}px`;
  portal.style.left = `${left}px`;
  if (openUp) {
    portal.style.top = 'auto';
    portal.style.bottom = `${Math.max(margin, window.innerHeight - rect.top + 4)}px`;
    portal.style.maxHeight = `${Math.max(120, Math.min(260, spaceAbove - 8))}px`;
  } else {
    portal.style.top = `${rect.bottom + 4}px`;
    portal.style.bottom = 'auto';
    portal.style.maxHeight = `${Math.max(120, Math.min(260, spaceBelow - 4))}px`;
  }
}

function getSkinOptionsForMahjongAgent(agent, data) {
  const charObj = MAHJONG_VOICE_CHARS.find((c) => c.id === agent.voiceChar) || MAHJONG_VOICE_CHARS[0];
  const builtIn = (charObj.skins || ['default']).map((skinId) => ({
    id: skinId,
    name: MAHJONG_SKIN_LABELS[skinId] || skinId,
  }));
  const custom = getAgentCustomSkins(agent.id, data).map((s) => ({
    id: s.id,
    name: s.name,
  }));
  return [
    ...builtIn,
    ...custom,
    { id: '__create_custom_skin__', name: '＋ 自定义（创建皮肤方案）' },
  ];
}

function openPortal(root, button) {
  const data = exports.store.get();
  const agentId = button.dataset.agentId;
  const kind = button.dataset.agentKind;
  const list = getAgentsForTab(data);
  const agent = list.find((item) => item.id === agentId);
  if (!agent) return;

  let selectedId = '';
  let options = [];

  if (kind === 'seat') {
    selectedId = String(agent.seat || '');
    options = SEATS_BY_TAB[state.activeTab] ?? HOLDEM_SEATS;
  } else if (kind === 'voiceChar') {
    selectedId = String(agent.voiceChar || 'gintoki');
    options = MAHJONG_VOICE_CHARS.map((c) => ({ id: c.id, name: c.name }));
  } else if (kind === 'skin') {
    selectedId = String(agent.skin || 'default');
    options = getSkinOptionsForMahjongAgent(agent, data);
  } else {
    selectedId = String(agent[kind === 'api' ? 'apiId' : 'presetId'] || '');
    const rawItems = kind === 'api' ? data.apiConfigs : data.presets;
    options = agent.isDefault
      ? (rawItems || []).map((item) => ({ id: item.id, name: item.name }))
      : [{ id: '', name: '跟随默认' }, ...(rawItems || []).map((item) => ({ id: item.id, name: item.name }))];
  }

  closePortal();

  const portal = document.createElement('div');
  portal.className = 'cs-dropdown-portal';
  portal.setAttribute('role', 'listbox');
  portal.innerHTML = options.length
    ? options.map((opt) => {
        const isSelected = opt.id === selectedId;
        return `
          <button
            class="cs-dropdown-option ${isSelected ? 'is-selected' : ''}"
            type="button"
            role="option"
            data-agent-select-option="${esc(opt.id)}"
            aria-selected="${isSelected ? 'true' : 'false'}"
            title="${esc(opt.name)}"
          >${esc(opt.name)}</button>
        `;
      }).join('')
    : `<div class="cs-dropdown-option" style="opacity:.55;cursor:default">暂无可选项</div>`;

  portal.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-agent-select-option]');
    if (!opt) return;
    e.preventDefault();
    playSfx('nav.switch');
    const nextVal = opt.dataset.agentSelectOption || '';
    rememberScroll(root);

    if (kind === 'skin' && nextVal === '__create_custom_skin__') {
      closePortal();
      const customCount = getAgentCustomSkins(agentId, exports.store.get()).length + 1;
      state.openSkinCreatorAgentId = agentId;
      state.skinDraft = {
        id: '',
        agentId,
        name: `自定义皮肤 ${customCount}`,
        smallhead: '',
        bighead: '',
        full: '',
      };
      paint(root);
      return;
    }

    const listKey = getListKey();
    exports.store.update((draft) => {
      const arr = draft[listKey] || [];
      const target = arr.find((item) => item.id === agentId);
      if (!target) return;
      if (kind === 'seat') {
        const oldSeat = String(target.seat || '');
        if (nextVal) {
          const occupant = arr.find((item) => !item.isDefault && item.id !== agentId && String(item.seat || '') === nextVal);
          if (occupant) occupant.seat = oldSeat;
        }
        target.seat = nextVal;
      } else if (kind === 'voiceChar') {
        const prevChar = MAHJONG_VOICE_CHARS.find((c) => c.id === target.voiceChar);
        const nextChar = MAHJONG_VOICE_CHARS.find((c) => c.id === nextVal) || MAHJONG_VOICE_CHARS[0];
        if (!target.name || target.name === prevChar?.name) {
          target.name = nextChar.name;
        }
        target.voiceChar = nextChar.id;
        const isCustomSkin = getAgentCustomSkins(target.id, draft).some((s) => s.id === target.skin);
        if (!isCustomSkin && !nextChar.skins.includes(target.skin)) {
          target.skin = 'default';
        }
      } else if (kind === 'skin') {
        target.skin = nextVal || 'default';
      } else if (kind === 'api') {
        target.apiId = nextVal;
      } else {
        target.presetId = nextVal;
      }
    });
    paint(root);
  });

  document.body.appendChild(portal);
  positionPortal(button, portal);
  button.setAttribute('aria-expanded', 'true');

  const onOutside = (e) => {
    if (portal.contains(e.target) || button.contains(e.target)) return;
    closePortal();
  };
  const onViewport = (e) => {
    if (e?.target && portal.contains(e.target)) return;
    closePortal();
  };

  document.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('resize', onViewport);
  window.addEventListener('scroll', onViewport, true);

  state.portal = portal;
  state.openBtn = button;
  state.cleanup = () => {
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('resize', onViewport);
    window.removeEventListener('scroll', onViewport, true);
  };
}

function resolveAvatarSrc(agent, data) {
  const val = String(agent.avatar || '').trim();
  const isPathLike = val.startsWith('data:') || val.startsWith('http://') || val.startsWith('https://') || val.startsWith('./') || val.startsWith('../') || val.includes('/');
  if (val) {
    if (isPathLike) return val;
    // UNO 和斗地主的预览使用与对局相同的头像素材。
    if (state.activeTab === 'uno' || state.activeTab === 'doudizhu') return `${ASSET_ROOT}profiles/${val}.webp`;
    return `${HUD_PORTRAIT_DIR}${val}.png`;
  }
  if (state.activeTab === 'mahjong') {
    const custom = findAgentCustomSkin(agent, data);
    if (custom && (custom.bighead || custom.smallhead || custom.full)) {
      return custom.bighead || custom.smallhead || custom.full;
    }
    const vChar = String(agent.voiceChar || 'gintoki').trim();
    const charObj = MAHJONG_VOICE_CHARS.find((c) => c.id === vChar) || MAHJONG_VOICE_CHARS[0];
    const skinFolder = charObj.skins.includes(agent.skin) ? agent.skin : 'default';
    return `${ASSET_ROOT}mahjong/characters/${charObj.id}/images/skins/${skinFolder}/bighead.png`;
  }
  return '';
}

function renderSkinCreatorDrawer(agent) {
  if (state.activeTab !== 'mahjong' || state.openSkinCreatorAgentId !== agent.id) return '';
  const d = state.skinDraft;
  return `
    <div class="cs-agent-skin-drawer" data-agent-skin-drawer="${esc(agent.id)}">
      <div class="cs-agent-skin-drawer__head">
        <label class="cs-agent-skin-drawer__name-wrap">
          <span class="cs-agent-card__field-label">方案名称：</span>
          <input
            class="cs-input"
            type="text"
            maxlength="20"
            data-skin-draft-name
            value="${esc(d.name)}"
            placeholder="输入皮肤方案名称"
          >
        </label>
        <div class="cs-agent-card__head-actions">
          <button class="cs-agent-card__btn" type="button" data-skin-draft-save="${esc(agent.id)}">保存方案</button>
          <button class="cs-agent-card__btn cs-agent-card__btn--delete" type="button" data-skin-draft-cancel>取消</button>
        </div>
      </div>
      <div class="cs-agent-skin-Showcase">
        <div class="cs-agent-skin-col-left">
          <button class="cs-agent-skin-box cs-agent-skin-box--avatar" type="button" data-skin-draft-pick="smallhead" title="点击上传并裁剪角色头像">
            <div class="cs-agent-skin-box__head">
              <span>角色头像</span>
            </div>
            <div class="cs-agent-skin-box__stage">
              ${d.smallhead
                ? `<img src="${esc(d.smallhead)}" alt="角色头像">`
                : `<span class="cs-agent-skin-box__empty">+ 上传并裁剪</span>`}
            </div>
          </button>
          <button class="cs-agent-skin-box cs-agent-skin-box--callout" type="button" data-skin-draft-pick="bighead" title="点击上传动作播报">
            <div class="cs-agent-skin-box__head">
              <span>动作播报</span>
            </div>
            <div class="cs-agent-skin-box__stage">
              ${d.bighead
                ? `<img src="${esc(d.bighead)}" alt="动作播报">`
                : `<span class="cs-agent-skin-box__empty">+ 上传半身像</span>`}
            </div>
          </button>
        </div>
        <div class="cs-agent-skin-col-right">
          <button class="cs-agent-skin-box cs-agent-skin-box--full" type="button" data-skin-draft-pick="full" title="点击上传结算立绘">
            <div class="cs-agent-skin-box__head">
              <span>结算立绘</span>
            </div>
            <div class="cs-agent-skin-box__stage">
              ${d.full
                ? `<img src="${esc(d.full)}" alt="结算立绘">`
                : `<span class="cs-agent-skin-box__empty">+ 上传全身立绘</span>`}
            </div>
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderMahjongVoiceControlWithPreview(agent, data) {
  const resolved = resolveSelectLabel(agent, 'voiceChar', data);
  const isPlaying = Boolean(state.previewAudio && state.previewAgentId === agent.id);
  return `
    <div class="cs-agent-card__field">
      <span class="cs-agent-card__field-label">语音：</span>
      <div class="cs-agent-card__voice-row">
        <button
          class="cs-agent-card__select-btn"
          type="button"
          data-agent-select-btn="${esc(agent.id)}-voiceChar"
          data-agent-id="${esc(agent.id)}"
          data-agent-kind="voiceChar"
          aria-haspopup="listbox"
          aria-expanded="false"
        >
          <span>${esc(resolved.text)}</span>
        </button>
        <button
          class="cs-agent-voice-btn ${isPlaying ? 'is-playing' : ''}"
          type="button"
          data-agent-voice-preview="${esc(agent.id)}"
          title="试听语音"
          aria-label="试听语音"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M11 5L6 9H2v6h4l5 4V5z"></path>
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
          </svg>
        </button>
      </div>
    </div>
  `;
}

function renderMahjongSkinControlWithActions(agent, data) {
  const resolved = resolveSelectLabel(agent, 'skin', data);
  const customSkin = findAgentCustomSkin(agent, data);
  return `
    <div class="cs-agent-card__field">
      <span class="cs-agent-card__field-label">皮肤：</span>
      <div class="cs-agent-card__skin-row">
        <button
          class="cs-agent-card__select-btn"
          type="button"
          data-agent-select-btn="${esc(agent.id)}-skin"
          data-agent-id="${esc(agent.id)}"
          data-agent-kind="skin"
          aria-haspopup="listbox"
          aria-expanded="false"
        >
          <span>${esc(resolved.text)}</span>
        </button>
        <div class="cs-agent-card__skin-actions ${customSkin ? '' : 'is-placeholder'}">
          <button class="cs-agent-mini-btn" type="button" ${customSkin ? `data-skin-scheme-edit="${esc(customSkin.id)}" data-agent-id="${esc(agent.id)}"` : 'tabindex="-1"'} title="编辑此皮肤方案">编辑</button>
          <button class="cs-agent-mini-btn cs-agent-mini-btn--danger" type="button" ${customSkin ? `data-skin-scheme-delete="${esc(customSkin.id)}"` : 'tabindex="-1"'} title="删除此皮肤方案">删除</button>
        </div>
      </div>
    </div>
  `;
}

function renderCard(agent, data) {
  const isDefault = Boolean(agent.isDefault);
  const isBioOpen = !isDefault && state.openBioIds.has(agent.id);
  const avatarSrc = !isDefault ? resolveAvatarSrc(agent, data) : '';
  const isMahjong = state.activeTab === 'mahjong';

  return `
    <div class="cs-agent-card ${isDefault ? 'cs-agent-card--no-avatar' : ''} ${!isDefault && isMahjong ? 'cs-agent-card--mahjong' : ''}" data-agent-card="${esc(agent.id)}">
      <div class="cs-agent-card__body">
        ${!isDefault ? `
          <div class="cs-agent-card__avatar" data-agent-avatar-pick="${esc(agent.id)}" title="点击上传自定义头像">
            ${avatarSrc
              ? `<img src="${esc(avatarSrc)}" alt="${esc(agent.name)}">`
              : `<span class="cs-agent-card__avatar-placeholder">+</span>`}
          </div>
        ` : ''}
        <div class="cs-agent-card__main">
          <div class="cs-agent-card__head">
            <div class="cs-agent-card__identity">
              ${isDefault
                ? `<span class="cs-agent-card__name">${esc(agent.name)}</span>`
                : `
                  <input
                    class="cs-agent-card__name-input"
                    type="text"
                    maxlength="24"
                    data-agent-name-input="${esc(agent.id)}"
                    value="${esc(agent.name)}"
                    placeholder="${esc(agent.defaultName || '角色名')}"
                    title="点击修改角色名"
                  >
                  ${renderSelectControl(agent, 'seat', data, 'cs-agent-card__top-field cs-agent-card__top-field--poker-seat')}
                `}
            </div>
            <div class="cs-agent-card__head-actions">
              ${!isDefault && ['doudizhu', 'uno', 'blackjack', 'holdem', 'mahjong'].includes(state.activeTab) ? `<button class="cs-agent-card__btn" type="button" data-agent-model-output="${esc(agent.id)}">AI 输出</button>` : ''}
              <button class="cs-agent-card__btn" type="button" data-agent-save="${esc(agent.id)}">保存</button>
              ${isDefault ? '' : `<button class="cs-agent-card__btn cs-agent-card__btn--delete" type="button" data-agent-delete="${esc(agent.id)}">删除</button>`}
            </div>
          </div>
          ${!isDefault && isMahjong ? `
            <div class="cs-agent-card__fields--mahjong-mid">
              ${renderMahjongVoiceControlWithPreview(agent, data)}
              ${renderMahjongSkinControlWithActions(agent, data)}
            </div>
          ` : ''}
          <div class="cs-agent-card__fields">
            ${renderSelectControl(agent, 'api', data)}
            ${renderSelectControl(agent, 'preset', data)}
            ${isDefault ? '' : renderBioControl(agent)}
          </div>
        </div>
      </div>
      ${isDefault ? '' : renderSkinCreatorDrawer(agent)}
      ${isDefault ? '' : `
        <div class="cs-agent-card__drawer" data-agent-bio-drawer="${esc(agent.id)}" ${isBioOpen ? '' : 'hidden'}>
          <textarea
            class="cs-agent-card__bio-textarea"
            data-agent-bio-input="${esc(agent.id)}"
            placeholder="输入角色简介..."
          >${esc(agent.bio)}</textarea>
        </div>
      `}
    </div>
  `;
}

function paintCropCanvas(root) {
  const cs = state.cropState;
  const canvas = root?.querySelector('[data-avatar-crop-canvas]');
  if (!cs || !cs.img || !canvas) return;
  const ctx = canvas.getContext('2d');
  const size = 256;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#050606';
  ctx.fillRect(0, 0, size, size);
  const iw = cs.img.naturalWidth || cs.img.width || 1;
  const ih = cs.img.naturalHeight || cs.img.height || 1;
  const baseScale = Math.max(size / iw, size / ih);
  const scale = baseScale * cs.zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  if (cs.zoom <= 1.001) {
    cs.offsetX = 0;
    cs.offsetY = 0;
  } else {
    const maxOffsetX = Math.max(0, (dw - size) / 2);
    const maxOffsetY = Math.max(0, (dh - size) / 2);
    cs.offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, cs.offsetX));
    cs.offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, cs.offsetY));
  }
  const dx = (size - dw) / 2 + cs.offsetX;
  const dy = (size - dh) / 2 + cs.offsetY;
  ctx.drawImage(cs.img, dx, dy, dw, dh);
}

function openAvatarCropper(root, dataUrl, onConfirm) {
  const img = new Image();
  img.onload = () => {
    state.cropState = {
      img,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      dragging: false,
      startX: 0,
      startY: 0,
      onConfirm,
    };
    const modal = root.querySelector('[data-avatar-crop-modal]');
    const slider = root.querySelector('[data-avatar-crop-zoom]');
    if (slider) slider.value = '1';
    if (modal) modal.hidden = false;
    paintCropCanvas(root);
  };
  img.src = dataUrl;
}

function paint(root) {
  if (!root) return;
  closePortal();
  const data = exports.store.get();
  const agents = getAgentsForTab(data);
  const pendingTarget = state.pendingDeleteId
    ? agents.find((a) => a.id === state.pendingDeleteId && !a.isDefault)
    : null;
  if (!pendingTarget) state.pendingDeleteId = '';

  const pendingSkinTarget = state.pendingDeleteSkinId
    ? (data.mahjongCustomSkins || []).find((s) => s.id === state.pendingDeleteSkinId)
    : null;
  if (!pendingSkinTarget) state.pendingDeleteSkinId = '';

  root.innerHTML = `
    <section class="cs-agent-shell" data-agent-root aria-label="Agent配置">
      <nav class="cs-agent-tabs" aria-label="玩法角色分类">
        ${AGENT_TABS.map(([id, label]) => `
          <button class="cs-agent-tab ${state.activeTab === id ? 'is-active' : ''}" type="button" data-agent-tab="${id}" aria-pressed="${state.activeTab === id ? 'true' : 'false'}">${esc(label)}</button>
        `).join('')}
      </nav>
      <div class="cs-agent-content">
        <div class="cs-agent-page">
          ${agents.map((agent) => renderCard(agent, data)).join('')}
          <button class="cs-agent-card cs-agent-card--add" type="button" data-agent-add aria-label="新增角色">
            <span class="cs-agent-card__plus">+</span>
          </button>
        </div>
      </div>
      <input type="file" accept="image/*" data-agent-avatar-file hidden>
      <input type="file" accept="image/*" data-agent-skin-file hidden>
      <div class="cs-agent-confirm-modal" data-agent-confirm-modal ${pendingTarget || pendingSkinTarget ? '' : 'hidden'}>
        <div class="cs-agent-confirm-dialog" role="alertdialog" aria-modal="true" aria-label="确认删除">
          <div class="cs-agent-confirm-text">
            ${pendingSkinTarget
              ? `确认删除皮肤方案「${esc(pendingSkinTarget.name)}」？`
              : `确认删除「${esc(pendingTarget?.name || '')}」？`}
          </div>
          <div class="cs-agent-confirm-actions">
            <button class="cs-agent-card__btn" type="button" data-agent-confirm-cancel>取消</button>
            <button class="cs-agent-card__btn cs-agent-card__btn--delete" type="button" data-agent-confirm-ok>删除</button>
          </div>
        </div>
      </div>
      <div class="cs-avatar-crop-modal" data-avatar-crop-modal hidden>
        <div class="cs-avatar-crop-dialog" role="dialog" aria-modal="true" aria-label="裁剪角色头像">
          <div class="cs-avatar-crop-title">裁剪角色头像</div>
          <div class="cs-avatar-crop-viewport" data-avatar-crop-viewport>
            <canvas width="256" height="256" data-avatar-crop-canvas></canvas>
          </div>
          <label class="cs-avatar-crop-zoom">
            <span>缩放</span>
            <input class="cs-slider" type="range" min="1" max="3" step="0.02" value="1" data-avatar-crop-zoom>
          </label>
          <div class="cs-agent-confirm-actions">
            <button class="cs-agent-card__btn cs-agent-card__btn--delete" type="button" data-avatar-crop-cancel>取消</button>
            <button class="cs-agent-card__btn" type="button" data-avatar-crop-confirm>确认裁剪</button>
          </div>
        </div>
      </div>
    </section>
  `;
  restoreScroll(root);
  requestAnimationFrame(() => refreshAgentTabsGap(root));
}

exports.agentSection = {
  render() {
    return `<div data-agent-host style="width:100%;height:100%;min-width:0;min-height:0"></div>`;
  },
  bind(modal) {
    const host = modal.querySelector('[data-agent-host]');
    if (!host) return;
    paint(host);

    const outputDialog = document.createElement('dialog');
    outputDialog.className = 'cs-agent-output-dialog';
    outputDialog.setAttribute('aria-label', 'AI 输出');
    outputDialog.innerHTML = `
      <header><strong data-output-title></strong><span class="cs-agent-output-actions">
        <button class="cs-agent-card__btn" type="button" data-output-stop hidden>停止等待</button>
        <button class="cs-agent-card__btn" type="button" data-output-close>关闭</button>
      </span></header>
      <p data-output-status role="status"></p>
      <pre data-output-error hidden></pre>
      <pre data-output-text tabindex="0"></pre>
    `;
    modal.append(outputDialog);
    const stopButton = outputDialog.querySelector('[data-output-stop]');
    let outputTarget = null;
    let displayedRequest;
    stopButton.addEventListener('click', () => displayedRequest?.cancel());
    function refreshOutput() {
      if (!outputTarget || !outputDialog.open) return;
      const { game, id } = outputTarget;
      const output = readModelOutput(game, id);
      displayedRequest = readPendingModelRequest(game, id);
      stopButton.hidden = !displayedRequest;
      stopButton.title = displayedRequest?.kind === 'chat' ? '停止等待这条聊天回复' : '停止等待出牌回复，由本地 AI 接手';
      const error = outputDialog.querySelector('[data-output-error]');
      outputDialog.querySelector('[data-output-status]').textContent = output?.status || '尚未请求模型';
      error.textContent = output?.error || '';
      error.hidden = !output?.error;
      outputDialog.querySelector('[data-output-text]').textContent = output?.text || '暂无原始输出。';
    }
    outputDialog.querySelector('[data-output-close]').addEventListener('click', () => outputDialog.close());
    outputDialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        outputDialog.close();
      }
    });
    outputDialog.addEventListener('close', () => {
      outputTarget = null;
      displayedRequest = undefined;
      window.removeEventListener('casino2d-model-output-changed', refreshOutput);
    });

    let savingBlurredField = false;
    host.addEventListener('click', (e) => {
      const outputButton = e.target.closest('[data-agent-model-output]');
      if (outputButton) {
        const agent = getAgentsForTab(exports.store.get()).find((item) => item.id === outputButton.dataset.agentModelOutput);
        if (!agent || outputDialog.open) return;
        playSfx('nav.sound');
        outputTarget = { game: state.activeTab, id: agent.id };
        outputDialog.querySelector('[data-output-title]').textContent = `${agent.name} · AI 输出`;
        outputDialog.showModal();
        window.addEventListener('casino2d-model-output-changed', refreshOutput);
        refreshOutput();
        return;
      }
      const tabBtn = e.target.closest('[data-agent-tab]');
      if (tabBtn) {
        playSfx('nav.switch');
        stopVoicePreview(host);
        rememberScroll(host);
        state.activeTab = tabBtn.dataset.agentTab || 'holdem';
        state.pendingDeleteId = '';
        state.openSkinCreatorAgentId = '';
        paint(host);
        return;
      }

      const selectBtn = e.target.closest('[data-agent-select-btn]');
      if (selectBtn) {
        playSfx('nav.sound');
        if (state.openBtn === selectBtn) closePortal();
        else openPortal(host, selectBtn);
        return;
      }

      const voicePreviewBtn = e.target.closest('[data-agent-voice-preview]');
      if (voicePreviewBtn) {
        const agentId = voicePreviewBtn.dataset.agentVoicePreview;
        if (agentId) playVoicePreview(host, agentId, voicePreviewBtn);
        return;
      }

      const skinEditBtn = e.target.closest('[data-skin-scheme-edit]');
      if (skinEditBtn) {
        playSfx('nav.switch');
        const skinId = skinEditBtn.dataset.skinSchemeEdit;
        const agentId = skinEditBtn.dataset.agentId;
        const scheme = getAgentCustomSkins(agentId, exports.store.get()).find((s) => s.id === skinId);
        if (scheme && agentId) {
          rememberScroll(host);
          state.openSkinCreatorAgentId = agentId;
          state.skinDraft = {
            id: scheme.id,
            agentId,
            name: scheme.name,
            smallhead: scheme.smallhead || '',
            bighead: scheme.bighead || '',
            full: scheme.full || '',
          };
          paint(host);
        }
        return;
      }

      const skinDeleteBtn = e.target.closest('[data-skin-scheme-delete]');
      if (skinDeleteBtn) {
        playSfx('nav.sound');
        rememberScroll(host);
        state.pendingDeleteSkinId = skinDeleteBtn.dataset.skinSchemeDelete || '';
        state.pendingDeleteId = '';
        paint(host);
        return;
      }

      const skinPickBtn = e.target.closest('[data-skin-draft-pick]');
      if (skinPickBtn) {
        playSfx('nav.sound');
        const slotKey = skinPickBtn.dataset.skinDraftPick;
        const fileInput = host.querySelector('[data-agent-skin-file]');
        if (fileInput && slotKey) {
          fileInput.dataset.skinSlotKey = slotKey;
          fileInput.value = '';
          fileInput.click();
        }
        return;
      }

      const skinCancelBtn = e.target.closest('[data-skin-draft-cancel]');
      if (skinCancelBtn) {
        playSfx('nav.sound');
        rememberScroll(host);
        state.openSkinCreatorAgentId = '';
        paint(host);
        return;
      }

      const skinSaveBtn = e.target.closest('[data-skin-draft-save]');
      if (skinSaveBtn) {
        playSfx('chat.send');
        const agentId = skinSaveBtn.dataset.skinDraftSave;
        const nameInput = host.querySelector('[data-skin-draft-name]');
        const schemeName = String(nameInput?.value || state.skinDraft.name || '').trim().slice(0, 24) || '自定义皮肤';
        const editingId = String(state.skinDraft.id || '').trim();
        const targetSkinId = editingId || exports.store.uid('mjskin');
        rememberScroll(host);
        const saved = exports.store.update((draft) => {
          if (!Array.isArray(draft.mahjongCustomSkins)) draft.mahjongCustomSkins = [];
          const payload = {
            id: targetSkinId,
            agentId,
            name: schemeName,
            smallhead: state.skinDraft.smallhead || state.skinDraft.bighead || '',
            bighead: state.skinDraft.bighead || state.skinDraft.smallhead || '',
            full: state.skinDraft.full || state.skinDraft.bighead || '',
          };
          const existingIdx = draft.mahjongCustomSkins.findIndex((s) => s.id === targetSkinId);
          if (existingIdx >= 0) draft.mahjongCustomSkins[existingIdx] = payload;
          else draft.mahjongCustomSkins.push(payload);
          const mjTarget = (draft.mahjongAgents || []).find((a) => a.id === agentId);
          if (mjTarget) mjTarget.skin = targetSkinId;
        });
        // Keep editing the same scheme on subsequent saves instead of creating duplicates.
        state.skinDraft.id = targetSkinId;
        state.skinDraft.name = schemeName;
        paint(host);
        showSaveFeedback(host.querySelector('[data-skin-draft-save]'), saved);
        return;
      }

      const cropCancelBtn = e.target.closest('[data-avatar-crop-cancel]');
      if (cropCancelBtn || (e.target.matches('[data-avatar-crop-modal]') && state.cropState)) {
        playSfx('nav.sound');
        state.cropState = null;
        const modalEl = host.querySelector('[data-avatar-crop-modal]');
        if (modalEl) modalEl.hidden = true;
        return;
      }

      const cropConfirmBtn = e.target.closest('[data-avatar-crop-confirm]');
      if (cropConfirmBtn && state.cropState) {
        playSfx('chat.send');
        const canvas = host.querySelector('[data-avatar-crop-canvas]');
        const croppedUrl = canvas ? canvas.toDataURL('image/png') : '';
        const cb = state.cropState.onConfirm;
        state.cropState = null;
        const modalEl = host.querySelector('[data-avatar-crop-modal]');
        if (modalEl) modalEl.hidden = true;
        if (croppedUrl && cb) cb(croppedUrl);
        return;
      }

      const bioToggle = e.target.closest('[data-agent-bio-toggle]');
      if (bioToggle) {
        playSfx('nav.switch');
        const agentId = bioToggle.dataset.agentBioToggle;
        const drawer = host.querySelector(`[data-agent-bio-drawer="${agentId}"]`);
        const willOpen = !state.openBioIds.has(agentId);
        if (willOpen) state.openBioIds.add(agentId);
        else state.openBioIds.delete(agentId);
        bioToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (drawer) {
          drawer.hidden = !willOpen;
          if (willOpen) {
            const ta = drawer.querySelector('textarea');
            requestAnimationFrame(() => ta?.focus());
          }
        }
        return;
      }

      const addBtn = e.target.closest('[data-agent-add]');
      if (addBtn) {
        playSfx('nav.switch');
        rememberScroll(host);
        const listKey = getListKey();
        exports.store.update((draft) => {
          const arr = draft[listKey] || [];
          const npcCount = arr.filter((a) => !a.isDefault).length + 1;
          if (state.activeTab === 'mahjong') {
            const charObj = MAHJONG_VOICE_CHARS[(npcCount - 1) % MAHJONG_VOICE_CHARS.length];
            arr.push({
              id: exports.store.uid('mj'),
              name: charObj.name,
              defaultName: charObj.name,
              avatar: '',
              seat: '',
              voiceChar: charObj.id,
              skin: 'default',
              bio: '',
              isDefault: false,
              apiId: '',
              presetId: '',
            });
          } else if (state.activeTab === 'uno' || state.activeTab === 'doudizhu') {
            const portraitPool = ['hermione', 'ron', 'draco', 'luna', 'ginny', 'arthur'];
            arr.push({
              id: exports.store.uid(state.activeTab === 'doudizhu' ? 'dz' : 'uno'),
              name: `新角色 ${npcCount}`,
              defaultName: `新角色 ${npcCount}`,
              avatar: portraitPool[(npcCount - 1) % portraitPool.length],
              seat: '',
              bio: '',
              isDefault: false,
              apiId: '',
              presetId: '',
            });
          } else {
            const portraitPool = ['hermione', 'draco', 'ginny', 'ron', 'luna', 'arthur'];
            arr.push({
              id: exports.store.uid('npc'),
              name: `新角色 ${npcCount}`,
              defaultName: `新角色 ${npcCount}`,
              avatar: portraitPool[(npcCount - 1) % portraitPool.length],
              seat: '',
              bio: '',
              isDefault: false,
              apiId: '',
              presetId: '',
            });
          }
        });
        paint(host);
        requestAnimationFrame(() => {
          const page = host.querySelector('.cs-agent-page');
          if (page) page.scrollTop = page.scrollHeight;
        });
        return;
      }

      const delBtn = e.target.closest('[data-agent-delete]');
      if (delBtn) {
        playSfx('nav.sound');
        rememberScroll(host);
        state.pendingDeleteId = delBtn.dataset.agentDelete || '';
        state.pendingDeleteSkinId = '';
        paint(host);
        return;
      }

      const cancelDelBtn = e.target.closest('[data-agent-confirm-cancel]');
      if (cancelDelBtn || (e.target.matches('[data-agent-confirm-modal]') && (state.pendingDeleteId || state.pendingDeleteSkinId))) {
        playSfx('nav.sound');
        rememberScroll(host);
        state.pendingDeleteId = '';
        state.pendingDeleteSkinId = '';
        paint(host);
        return;
      }

      const confirmDelBtn = e.target.closest('[data-agent-confirm-ok]');
      if (confirmDelBtn) {
        playSfx('nav.switch');
        rememberScroll(host);
        if (state.pendingDeleteSkinId) {
          const skinId = state.pendingDeleteSkinId;
          state.pendingDeleteSkinId = '';
          if (state.openSkinCreatorAgentId && state.skinDraft.id === skinId) {
            state.openSkinCreatorAgentId = '';
          }
          exports.store.update((draft) => {
            draft.mahjongCustomSkins = (draft.mahjongCustomSkins || []).filter((s) => s.id !== skinId);
            (draft.mahjongAgents || []).forEach((a) => {
              if (a.skin === skinId) a.skin = 'default';
            });
          });
          paint(host);
          return;
        }
        const agentId = state.pendingDeleteId;
        state.pendingDeleteId = '';
        if (!agentId) return;
        state.openBioIds.delete(agentId);
        const listKey = getListKey();
        exports.store.update((draft) => {
          draft[listKey] = (draft[listKey] || []).filter((a) => a.isDefault || a.id !== agentId);
          if (listKey === 'mahjongAgents') {
            draft.mahjongCustomSkins = (draft.mahjongCustomSkins || []).filter((s) => s.agentId !== agentId);
          }
        });
        paint(host);
        return;
      }

      const avatarPick = e.target.closest('[data-agent-avatar-pick]');
      if (avatarPick) {
        playSfx('nav.sound');
        const agentId = avatarPick.dataset.agentAvatarPick;
        const fileInput = host.querySelector('[data-agent-avatar-file]');
        if (fileInput) {
          fileInput.dataset.targetAgentId = agentId;
          fileInput.value = '';
          fileInput.click();
        }
        return;
      }

      const saveCardBtn = e.target.closest('[data-agent-save]');
      if (saveCardBtn) {
        playSfx('chat.send');
        const agentId = saveCardBtn.dataset.agentSave;
        const card = saveCardBtn.closest('[data-agent-card]');
        const nameInput = card?.querySelector('[data-agent-name-input]');
        const bioInput = card?.querySelector('[data-agent-bio-input]');
        const listKey = getListKey();
        let updated = false;
        const saved = Boolean(nameInput || bioInput) && exports.store.update((draft) => {
          const target = (draft[listKey] || []).find((a) => a.id === agentId);
          if (!target || target.isDefault) return;
          if (nameInput) target.name = String(nameInput.value || '').trim().slice(0, 24) || target.defaultName || target.name;
          if (bioInput) target.bio = String(bioInput.value ?? '');
          updated = true;
        });
        const currentButton = Array.from(host.querySelectorAll('[data-agent-save]'))
          .find((button) => button.dataset.agentSave === agentId);
        showSaveFeedback(currentButton, saved && updated);
      }
    });

    host.addEventListener('pointerdown', (e) => {
      const vp = e.target.closest('[data-avatar-crop-viewport]');
      if (!vp || !state.cropState) return;
      e.preventDefault();
      state.cropState.dragging = true;
      state.cropState.startX = e.clientX - state.cropState.offsetX;
      state.cropState.startY = e.clientY - state.cropState.offsetY;
      vp.setPointerCapture?.(e.pointerId);
    });

    host.addEventListener('pointermove', (e) => {
      if (!state.cropState?.dragging) return;
      state.cropState.offsetX = e.clientX - state.cropState.startX;
      state.cropState.offsetY = e.clientY - state.cropState.startY;
      paintCropCanvas(host);
    });

    const endCropDrag = () => {
      if (state.cropState) state.cropState.dragging = false;
    };
    host.addEventListener('pointerup', endCropDrag);
    host.addEventListener('pointercancel', endCropDrag);

    host.addEventListener('wheel', (e) => {
      const vp = e.target.closest('[data-avatar-crop-viewport]');
      if (!vp || !state.cropState) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      const nextZoom = Math.max(1, Math.min(3, Number((state.cropState.zoom + delta).toFixed(2))));
      state.cropState.zoom = nextZoom;
      const slider = host.querySelector('[data-avatar-crop-zoom]');
      if (slider) slider.value = String(nextZoom);
      paintCropCanvas(host);
    }, { passive: false });

    host.addEventListener('input', (e) => {
      const zoomSlider = e.target.closest('[data-avatar-crop-zoom]');
      if (zoomSlider && state.cropState) {
        state.cropState.zoom = Math.max(1, Math.min(3, Number(zoomSlider.value) || 1));
        paintCropCanvas(host);
        return;
      }
      const skinDraftName = e.target.closest('[data-skin-draft-name]');
      if (skinDraftName) {
        state.skinDraft.name = skinDraftName.value;
        return;
      }
      const bioInput = e.target.closest('[data-agent-bio-input]');
      if (bioInput) {
        const agentId = bioInput.dataset.agentBioInput;
        const summary = host.querySelector(`[data-agent-bio-summary="${agentId}"]`);
        const clean = String(bioInput.value || '').trim().replace(/\s+/g, ' ');
        if (summary) summary.textContent = clean || '未配置简介';
      }
    });

    host.addEventListener('change', (e) => {
      const skinFileInput = e.target.closest('[data-agent-skin-file]');
      if (skinFileInput) {
        const file = skinFileInput.files?.[0];
        const slotKey = skinFileInput.dataset.skinSlotKey;
        if (!file || !slotKey) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          if (!dataUrl) return;
          if (slotKey === 'smallhead') {
            openAvatarCropper(host, dataUrl, (croppedUrl) => {
              rememberScroll(host);
              state.skinDraft.smallhead = croppedUrl;
              paint(host);
            });
          } else {
            rememberScroll(host);
            state.skinDraft[slotKey] = dataUrl;
            paint(host);
          }
        };
        reader.readAsDataURL(file);
        return;
      }

      const avatarFileInput = e.target.closest('[data-agent-avatar-file]');
      if (avatarFileInput) {
        const file = avatarFileInput.files?.[0];
        const agentId = avatarFileInput.dataset.targetAgentId;
        if (!file || !agentId) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          if (!dataUrl) return;
          openAvatarCropper(host, dataUrl, (croppedUrl) => {
            rememberScroll(host);
            const listKey = getListKey();
            exports.store.update((draft) => {
              const target = (draft[listKey] || []).find((a) => a.id === agentId);
              if (target && !target.isDefault) target.avatar = croppedUrl;
            });
            paint(host);
          });
        };
        reader.readAsDataURL(file);
        return;
      }

      const nameInput = e.target.closest('[data-agent-name-input]');
      const bioInput = e.target.closest('[data-agent-bio-input]');
      if (nameInput || bioInput) {
        const agentId = nameInput?.dataset.agentNameInput ?? bioInput?.dataset.agentBioInput;
        const listKey = getListKey();
        // A field's change event can fire before the clicked Save button receives its click.
        savingBlurredField = true;
        try {
          exports.store.update((draft) => {
            const target = (draft[listKey] || []).find((a) => a.id === agentId);
            if (!target || target.isDefault) return;
            if (nameInput) target.name = String(nameInput.value || '').trim().slice(0, 24) || target.defaultName || target.name;
            if (bioInput) target.bio = String(bioInput.value ?? '');
          });
        } finally {
          savingBlurredField = false;
        }
      }
    });

    window.addEventListener('resize', () => refreshAgentTabsGap(host));
    window.addEventListener('casino2d-settings-changed', () => {
      if (savingBlurredField) return;
      const activeEl = document.activeElement;
      if (activeEl && host.contains(activeEl) && (activeEl.matches('[data-agent-name-input]') || activeEl.matches('[data-agent-bio-input]') || activeEl.matches('[data-skin-draft-name]'))) {
        return;
      }
      rememberScroll(host);
      paint(host);
    });
  },
  refresh(modal) {
    const host = modal?.querySelector?.('[data-agent-host]');
    if (host) {
      requestAnimationFrame(() => refreshAgentTabsGap(host));
    }
  },
};

export const agentSection = exports.agentSection;
