/**
 * 斗地主 · 页面入口（完整可玩版）
 *
 * 完整对局闭环：
 *   1. 等待「开始对局」→ 3D 牌堆先发三张底牌 → 三家轮流逐张收满 17 张 → 翻牌理牌 → 三方身份照片牌落下；
 *   2. 叫地主阶段：玩家选择「叫地主 / 不叫」，若玩家不叫则由 AI 依次决策，确定地主后翻开底牌、地主收底牌至 20 张、三方身份照片牌翻面（地主横置翻面）；
 *   3. 出牌阶段：地主领出，三家按逆时针（0 → 1 → 2）轮流出牌 / 提示 / 不出，实时联动顶栏记牌板、右上角底牌与倍数、男女声报牌与剩 1~2 张警报；
 *   4. 结算阶段：任一玩家出完手牌后弹出放大版极简结算面板，展示地主置顶三行明细、0.5s 延迟春天盖章与倍率共振翻倍、人民币跳字结算、筹码钱包同步及「再来一局」。
 */

import { loadAtlas, resolveDoudizhuCardSkin } from '../core/atlas.js';
import {
  getBalance, addBalance, setBalance, DEFAULT_CHIPS, USD_TO_RMB_RATE, chipsToRmb,
} from '../core/wallet.js';
import { createPrivateRoom } from '../rooms/private-room.js';
import { createSettingsModal } from '../settings/settings-modal.js';
import { getUnoPreferences } from '../uno/preferences.js';
import { createUnoAudio } from '../uno/audio.js';
import { createAudio } from '../core/audio.js';
import { createAmountChip3D } from '../ui/hud/amount-chip-3d/amount-chip-3d.js';
import {
  getDoudizhuSeatAgent, getDoudizhuSeatAvatar, getDoudizhuSeatFallbackAvatar, getDoudizhuSeatName,
} from './players.js';
import { createDoudizhuTable } from './table3d.js';
import { createHandUI } from './hand-ui.js';
import { createDoudizhuAudio } from './audio.js';
import {
  createGame, detectCombo, canBeat, findPlays, bidCall, playCards, passTurn, shouldCallLandlord,
} from './rules.mjs';
import { chooseAiPlay } from './ai.mjs';
import { formatDoudizhuInfo, formatDoudizhuLog, setDoudizhuInfoReader } from './info-blocks.js';
import { readGameSave, writeGameSave } from '../core/game-save.js';
import { beginTableRound, bindPublicTableSpeech, closeTableRound, loadTableRoundHistory } from '../core/table-log.mjs';
import { createGameChat } from '../ui/panel.js';
import { mountRoomSeatPreview } from '../ui/seat-preview.js';
import { createModelChat, publishModelMessages } from '../core/model-turn.js';
import { requestDoudizhuChat, requestDoudizhuMove } from './model-actions.js';

const $ = (selector) => document.querySelector(selector);
const SOUND_ON_D = 'M11 5L6 9H2v6h4l5 4V5zm4.5 3.5a5 5 0 010 7l1.4 1.4a7 7 0 000-9.8l-1.4 1.4zm2.8-2.8a9 9 0 010 12.6l1.4 1.4a11 11 0 000-15.4l-1.4 1.4z';
const SOUND_OFF_D = 'M11 5L6 9H2v6h4l5 4V5zm9.7 3.7l-1.4-1.4L16.5 10l-2.8-2.7-1.4 1.4 2.8 2.8-2.8 2.8 1.4 1.4 2.8-2.7 2.8 2.7 1.4-1.4-2.8-2.8 2.8-2.8z';
const SUMMARY_CARD_ROOT = './assets/cards/showdown-gif';
const SUMMARY_DEFAULT_BACK = `${SUMMARY_CARD_ROOT}/back01.gif`;
const SUMMARY_SUIT_NAMES = { S: '黑桃', H: '红桃', D: '方块', C: '梅花' };
const BASE_STAKE_RMB = 100;
const MIN_STAKE_RMB = 50;
const STAKE_STEP_RMB = 10;

const DEFAULT_SEAT_NAMES = ['玩家', '赫敏', '罗恩'];
const DEFAULT_SEAT_WALLETS = ['self', 'hermione', 'ron'];
const AVATAR_NAME_MAP = {
  harry: '哈利',
  hermione: '赫敏',
  ron: '罗恩',
  draco: '德拉科',
  luna: '卢娜',
  ginny: '金妮',
  arthur: '亚瑟',
  gintoki: '银时',
  katsura: '桂',
  sakamoto: '辰马',
  takasugi: '高杉',
  akagi: '赤木',
  washizu: '鹫巢',
  yumeko: '梦子',
  kirari: '绮罗莉',
  mary: '芽亚里',
  midari: '生志摩妄',
};

const COUNTER_COLUMNS = [
  { key: 'JR', label: '大王', hat: true, max: 1 },
  { key: 'JB', label: '小王', hat: true, max: 1 },
  { key: '2',  label: '2',  max: 4 },
  { key: 'A',  label: 'A',  max: 4 },
  { key: 'K',  label: 'K',  max: 4 },
  { key: 'Q',  label: 'Q',  max: 4 },
  { key: 'J',  label: 'J',  max: 4 },
  { key: '10', label: '10', max: 4 },
  { key: '9',  label: '9',  max: 4 },
  { key: '8',  label: '8',  max: 4 },
  { key: '7',  label: '7',  max: 4 },
  { key: '6',  label: '6',  max: 4 },
  { key: '5',  label: '5',  max: 4 },
  { key: '4',  label: '4',  max: 4 },
  { key: '3',  label: '3',  max: 4 },
];

function getSeatDisplayName(seat) {
  const idx = Number(seat) || 0;
  if (idx === 0) return getDoudizhuSeatName(0) || '玩家';
  const agent = getDoudizhuSeatAgent(idx);
  const custom = agent?.name?.trim();
  if (custom && !/^玩家\s*\d+$/.test(custom)) return custom;
  const avatar = String(getDoudizhuSeatAvatar(idx) || '').toLowerCase();
  for (const [token, label] of Object.entries(AVATAR_NAME_MAP)) {
    if (avatar.includes(token)) return label;
  }
  return DEFAULT_SEAT_NAMES[idx] || `玩家 ${idx}`;
}

function getSeatWalletKey(seat) {
  const idx = Number(seat) || 0;
  if (idx === 0) return 'self';
  const agent = getDoudizhuSeatAgent(idx);
  const rawId = String(agent?.id || agent?.avatar || '').toLowerCase();
  for (const key of Object.keys(AVATAR_NAME_MAP)) {
    if (rawId.includes(key)) return key;
  }
  return DEFAULT_SEAT_WALLETS[idx] || `seat_${idx}`;
}

function cardCounterKey(card) {
  const id = typeof card === 'string' ? card : card?.id;
  if (!id) return null;
  if (id === 'JB' || id === 'JR') return id;
  return id.slice(1);
}

function computeCounterCounts({ knownOwnCards = null } = {}) {
  const counts = Object.fromEntries(COUNTER_COLUMNS.map((col) => [col.key, 0]));
  if (openingStage === 'idle') {
    for (const col of COUNTER_COLUMNS) counts[col.key] = col.max;
    return counts;
  }
  if (Array.isArray(knownOwnCards)) {
    for (const col of COUNTER_COLUMNS) counts[col.key] = col.max;
    for (const card of knownOwnCards) {
      const key = cardCounterKey(card);
      if (key && key in counts) counts[key] = Math.max(0, counts[key] - 1);
    }
    return counts;
  }
  const pool = [
    ...(state.hands?.[1] ?? []),
    ...(state.hands?.[2] ?? []),
    ...((state.landlord === null || state.landlord === -1) ? (state.bottom ?? []) : []),
  ];
  for (const card of pool) {
    const key = cardCounterKey(card);
    if (key && key in counts) counts[key] += 1;
  }
  return counts;
}

function syncCardCounter(options = {}) {
  const well = $('#dz-counter-well');
  if (!well) return;
  const counts = computeCounterCounts(options);
  if (well.children.length !== COUNTER_COLUMNS.length) {
    well.replaceChildren(...COUNTER_COLUMNS.map((col) => {
      const cell = document.createElement('div');
      cell.className = 'dz-counter__cell';
      cell.dataset.rank = col.key;

      const rank = document.createElement('span');
      rank.className = 'dz-counter__rank';
      if (col.hat) {
        rank.innerHTML = `<svg class="dz-counter__hat" viewBox="0 0 24 22" aria-label="${col.label}"><use href="#jester-hat-icon"/></svg>`;
      } else {
        rank.textContent = col.label;
      }

      const divider = document.createElement('span');
      divider.className = 'dz-counter__divider';

      const count = document.createElement('span');
      count.className = 'dz-counter__count';

      cell.append(rank, divider, count);
      return cell;
    }));
  }
  COUNTER_COLUMNS.forEach((col, index) => {
    const cell = well.children[index];
    if (!cell) return;
    const value = Math.max(0, Math.min(col.max, Number(counts[col.key]) || 0));
    cell.dataset.count = String(value);
    const countEl = cell.querySelector('.dz-counter__count');
    if (countEl) countEl.textContent = String(value);
  });
}

function summaryCardUrl(id) {
  if (!id) return SUMMARY_DEFAULT_BACK;
  if (id === 'JR') return `${SUMMARY_CARD_ROOT}/jr.gif`;
  if (id === 'JB') return `${SUMMARY_CARD_ROOT}/jb.gif`;
  const suit = id[0].toLowerCase();
  const rank = id.slice(1);
  const number = { A: '01', J: '11', Q: '12', K: '13' }[rank] ?? rank.padStart(2, '0');
  return `${SUMMARY_CARD_ROOT}/${number}${suit}.gif`;
}

function summaryCardLabel(id) {
  if (!id) return '地主牌背面';
  if (id === 'JB') return '小王';
  if (id === 'JR') return '大王';
  return `${SUMMARY_SUIT_NAMES[id[0]] ?? ''}${id.slice(1)}`;
}

function syncTopRightSummary({ revealed = null, bumpMult = false, overrideMult = null, animateFlip = false } = {}) {
  const cardsEl = $('#dz-bottom-cards');
  const multValEl = $('#dz-mult-val');
  const isRevealed = revealed ?? (state.landlord !== null && state.landlord >= 0);
  if (cardsEl) {
    const slots = [0, 1, 2].map((index) => (isRevealed ? (state.bottom?.[index]?.id ?? null) : null));
    cardsEl.replaceChildren(...slots.map((cardId, idx) => {
      const image = document.createElement('img');
      image.className = `dz-summary__card${animateFlip && isRevealed ? ' is-revealing' : ''}`;
      if (animateFlip && isRevealed) {
        image.style.animationDelay = `${idx * 70}ms`;
      }
      image.dataset.cardId = cardId || 'back';
      image.src = summaryCardUrl(cardId);
      image.alt = summaryCardLabel(cardId);
      return image;
    }));
  }
  if (multValEl) {
    const mult = Math.max(1, Math.round(Number(overrideMult ?? state.multiplier) || 1));
    multValEl.textContent = `×${mult}`;
    if (bumpMult) {
      multValEl.classList.remove('is-bumping');
      void multValEl.offsetWidth;
      multValEl.classList.add('is-bumping');
    }
  }
}

let room = null;
let table = null;
let hand = null;
let settings = null;
let state = createGame();
let selected = new Set();
let hintCursor = 0;
let busy = true;
let openingStage = 'idle';
let infoBottomRevealed = false;
let chatPanel = null;
bindPublicTableSpeech('doudizhu', () => state);

function enableChatClickThrough(panel) {
  panel.el.classList.add('table-chat--card-passthrough');
  const input = panel.el.querySelector('.table-chat__input');
  input.setAttribute('aria-keyshortcuts', 'Enter');
  input.placeholder = '输入台词，Shift+Enter 换行…';

  const blurChat = () => {
    if (panel.el.contains(document.activeElement)) document.activeElement.blur();
  };
  panel.el.addEventListener('submit', blurChat);
  panel.el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      blurChat();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.repeat || event.isComposing || event.defaultPrevented
      || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target !== document.body && !event.target.closest?.('.dz-hand-card')) return;
    if ((settings?.element && !settings.element.hidden) || document.querySelector('dialog[open]') || isPotPanelOpen()) return;
    event.preventDefault();
    panel.focusInput();
  });
}

const modelChat = createModelChat({
  request: (text, isCurrent, signal) => requestDoudizhuChat(
    state, [0, 1, 2].map(getSeatDisplayName), text, isCurrent, signal,
    { bottomRevealed: infoBottomRevealed, showCards: openingStage === 'ready' },
  ),
  publish: showModelChat,
});

function showModelChat(reply) {
  for (const { seat, text } of publishModelMessages(state, reply)) {
    chatPanel?.say({ name: getSeatDisplayName(seat), avatar: getDoudizhuSeatAvatar(seat), text });
  }
}

setDoudizhuInfoReader((kind, { agentId, preview = false } = {}) => {
  if (openingStage !== 'ready' || (state.phase !== 'bid' && !infoBottomRevealed)) return;
  const viewer = preview ? 0 : (agentId ? [1, 2].find((seat) => getDoudizhuSeatAgent(seat)?.id === agentId) : undefined);
  if (viewer === undefined) return;
  return formatDoudizhuInfo(kind, state, viewer, [0, 1, 2].map(getSeatDisplayName), {
    bottomRevealed: infoBottomRevealed,
  });
});
let muted = false;
let aiTimer = 0;
let modelRequest = null;

async function askDoudizhuModel(seat, isCurrent) {
  const controller = new AbortController();
  modelRequest = controller;
  try {
    return await requestDoudizhuMove(state, seat, [0, 1, 2].map(getSeatDisplayName), isCurrent, controller.signal);
  } catch (error) {
    console.warn('[doudizhu] 无法请求模型动作：', error.message);
    return null;
  } finally {
    if (modelRequest === controller) modelRequest = null;
  }
}
let epoch = 0;
const calloutTimers = [0, 0, 0];

// 结算面板动画状态
let settleTimers = [];
let settleCountRaf = 0;
let settleClosing = false;

// 开局底池滑块弹窗状态
let currentStakeRmb = BASE_STAKE_RMB;
let potLimits = { min: MIN_STAKE_RMB, max: Math.round(DEFAULT_CHIPS * USD_TO_RMB_RATE), step: STAKE_STEP_RMB };
let potChip3d = null;
let potLastTickAt = 0;

const audio = createUnoAudio({ getMuted: () => muted });
const dzAudio = createDoudizhuAudio({ getMuted: () => muted });
const cardAudio = createAudio();
function syncCardAudio() {
  const value = Number(window.Casino2dSettings?.store?.get?.()?.generalSettings?.sfxVolume ?? 70);
  cardAudio.setVolume(Number.isFinite(value) ? value / 100 : 0.7);
  cardAudio.setMuted(muted);
  if (muted) dzAudio.stopAll();
}
syncCardAudio();
syncWallet();
window.addEventListener('casino2d-wallet-changed', syncWallet);

let activeCardSkinKey = '';

function getConfiguredCardSkin() {
  const look = window.Casino2dSettings?.store?.get?.()?.generalSettings?.doudizhuLook;
  return resolveDoudizhuCardSkin(look);
}

async function syncCardSkin() {
  const skin = getConfiguredCardSkin();
  const nextKey = `${skin.face}:${skin.back}`;
  if (nextKey === activeCardSkinKey) return skin;
  activeCardSkinKey = nextKey;
  await Promise.all([
    hand?.setCardSkin?.(skin),
    table?.setCardSkin?.(skin),
  ]);
  return skin;
}

boot().catch((error) => {
  console.error(error);
  window.__doudizhuError = error.message;
});

async function boot() {
  const initialSkin = getConfiguredCardSkin();
  activeCardSkinKey = `${initialSkin.face}:${initialSkin.back}`;
  await loadAtlas(initialSkin.face);

  const prefs = getUnoPreferences();
  $('#quality').value = prefs.quality;
  $('#exposure').value = String(prefs.exposure);

  // 与 UNO 相同的座位：旧包间 +X 侧；不创建任何玩家立牌
  room = await createPrivateRoom({
    gameplay: true,
    cardQuality: true,
    mount: document.body,
    qualityInput: $('#quality'),
    exposureInput: $('#exposure'),
    viewButtons: [],
  });

  table = await createDoudizhuTable(room, { photoPlayers: true, cardSkin: initialSkin });
  chatPanel = createGameChat(document.body, 'doudizhu', cardAudio, modelChat.ask);
  enableChatClickThrough(chatPanel);
  mountRoomSeatPreview($('#sound-toggle'), room, 'doudizhu');
  hand = createHandUI(toggleSelect, initialSkin);
  initToolbar();
  settings = createSettingsModal({ trigger: $('#settings-toggle'), triggerSound: false });

  window.addEventListener('resize', () => hand?.relayout());
  window.addEventListener('casino2d-settings-changed', () => {
    syncCardAudio();
    syncCardSkin();
    syncTableHands();
  });

  loadTableRoundHistory('doudizhu', formatDoudizhuLog);
  if (!await restoreDoudizhuRound()) await startRound({ keepChat: true });
  window.__doudizhuReady = true;
  window.__doudizhu = createDebugApi();
}

/* ═══════════════════════ 工具栏与按钮绑定 ═══════════════════════ */

function initToolbar() {
  bindJellyPress($('#restart'), 'restart');
  bindJellyPress($('#sound-toggle'), 'sound');
  bindJellyPress($('#settings-toggle'), null);
  $('#settings-toggle')?.addEventListener('click', () => {
    dzAudio.playEffect('menu', { volume: 0.78 });
  });
  bindJellyPress($('#bid-call'), 'draw');
  bindJellyPress($('#bid-pass'), 'pass');
  bindJellyPress($('#play-submit'), 'draw');
  bindJellyPress($('#play-hint'), 'default');
  bindJellyPress($('#play-pass'), 'pass');
  bindJellyPress($('#settle-again'), 'draw');
  bindJellyPress($('#start-game'), null);
  initPotPanel();

  $('#start-game').onclick = () => {
    if (openingStage !== 'idle' || $('#start-game').disabled) return;
    cardAudio.unlock();
    syncCardAudio();
    if (isPotPanelOpen()) {
      closePotPanel({ playSound: true });
    } else {
      openPotPanel();
    }
  };

  $('#sound-toggle').onclick = () => {
    muted = !muted;
    syncCardAudio();
    const button = $('#sound-toggle');
    button.classList.toggle('jelly-green', !muted);
    button.classList.toggle('jelly-red', muted);
    button.title = muted ? '开启音效' : '关闭音效';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(muted));
    $('#sound-icon-path').setAttribute('d', muted ? SOUND_OFF_D : SOUND_ON_D);
  };

  $('#restart').onclick = () => {
    void startRound();
  };

  $('#bid-call')?.addEventListener('click', () => {
    void handlePlayerBid(true);
  });
  $('#bid-pass')?.addEventListener('click', () => {
    void handlePlayerBid(false);
  });

  $('#play-submit')?.addEventListener('click', () => {
    void playSelected();
  });
  $('#play-hint')?.addEventListener('click', () => {
    hint();
  });
  $('#play-pass')?.addEventListener('click', () => {
    passSelected();
  });

  $('#settle-again')?.addEventListener('click', () => {
    if (settleClosing) return;
    setTimeout(() => {
      closeSettlementModal(async () => {
        await startRound();
        openPotPanel();
      });
    }, 130);
  });

  const counterEl = $('#dz-counter');
  const counterDrawer = $('#dz-counter-drawer');
  if (counterEl && counterDrawer) {
    counterDrawer.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      audio.buttonDown('default');
      const release = () => {
        window.removeEventListener('pointerup', release);
        window.removeEventListener('pointercancel', release);
        setTimeout(() => audio.buttonUp('default'), 95);
      };
      window.addEventListener('pointerup', release, { once: true });
      window.addEventListener('pointercancel', release, { once: true });
    });
    const toggleCounterDrawer = (fromKeyboard = false) => {
      const collapsed = counterEl.classList.toggle('is-collapsed');
      counterDrawer.setAttribute('aria-expanded', String(!collapsed));
      if (fromKeyboard) {
        audio.buttonDown('default');
        setTimeout(() => audio.buttonUp('default'), 95);
      }
    };
    counterDrawer.addEventListener('click', () => toggleCounterDrawer(false));
    counterDrawer.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleCounterDrawer(true);
      }
    });
  }

  syncWallet();
  window.addEventListener('casino2d-wallet-changed', syncWallet);
}

function showCallout(seat = 0, text = '', { silent = false, autoHideMs = 0 } = {}) {
  const s = Number(seat) || 0;
  clearTimeout(calloutTimers[s]);
  const el = $(`#dz-callout-${s}`);
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.classList.remove('is-popping');
    el.textContent = '';
    return;
  }
  el.textContent = text;
  el.hidden = false;
  el.classList.remove('is-popping');
  void el.offsetWidth;
  el.classList.add('is-popping');
  if (!silent) dzAudio.playCallout(s, text);
  if (autoHideMs > 0) {
    calloutTimers[s] = setTimeout(() => {
      showCallout(s, '', { silent: true });
    }, autoHideMs);
  }
}

function syncWallet() {
  const signEl = document.querySelector('.jelly-wallet-sign');
  if (signEl) signEl.textContent = '¥';
  const el = $('#wallet-val');
  if (!el) return;
  el.textContent = String(chipsToRmb(getBalance('self')));
  if (openingStage === 'idle') {
    configurePotPanel({ preserveValue: true });
  }
}

function clampPotValue(value) {
  const bounded = Math.min(potLimits.max, Math.max(potLimits.min, Number(value) || potLimits.min));
  if (potLimits.max <= potLimits.min) return potLimits.min;
  return Math.min(
    potLimits.max,
    potLimits.min + Math.round((bounded - potLimits.min) / potLimits.step) * potLimits.step,
  );
}

function setPotValue(value, roll = true) {
  const range = $('#dz-pot-range');
  const amountEl = $('#dz-pot-amount');
  const next = clampPotValue(value);
  currentStakeRmb = next;
  if (range) range.value = String(next);
  if (amountEl) amountEl.textContent = `¥${next.toLocaleString('en-US')}`;
  potChip3d?.setValue(next, { roll });
  return next;
}

function configurePotPanel({ preserveValue = true } = {}) {
  const range = $('#dz-pot-range');
  const selfRmb = chipsToRmb(getBalance('self'));
  const max = Math.max(MIN_STAKE_RMB, Math.floor(selfRmb / STAKE_STEP_RMB) * STAKE_STEP_RMB);
  potLimits = { min: MIN_STAKE_RMB, max, step: STAKE_STEP_RMB };
  if (range) {
    range.min = String(potLimits.min);
    range.max = String(potLimits.max);
    range.step = String(potLimits.step);
  }
  const target = preserveValue ? currentStakeRmb : BASE_STAKE_RMB;
  return setPotValue(target, false);
}

function isPotPanelOpen() {
  return Boolean($('#dz-pot-panel')?.classList.contains('is-open'));
}

function openPotPanel() {
  const panel = $('#dz-pot-panel');
  const trigger = $('#start-game');
  if (!panel || openingStage !== 'idle') return false;
  // 若玩家余额不足最小底池，自动像德州/21点一样补充启动金
  if (chipsToRmb(getBalance('self')) < MIN_STAKE_RMB) {
    setBalance('self', 500);
  }
  for (const seat of [1, 2]) {
    const key = getSeatWalletKey(seat);
    if (chipsToRmb(getBalance(key)) < MIN_STAKE_RMB) {
      setBalance(key, DEFAULT_CHIPS);
    }
  }
  configurePotPanel({ preserveValue: true });
  panel.classList.add('is-open');
  panel.setAttribute('aria-hidden', 'false');
  trigger?.setAttribute('aria-expanded', 'true');
  cardAudio.play('ui.RaiserOpen');
  return true;
}

function closePotPanel({ playSound = false } = {}) {
  const panel = $('#dz-pot-panel');
  const trigger = $('#start-game');
  if (!panel) return;
  const wasOpen = panel.classList.contains('is-open');
  panel.classList.remove('is-open');
  panel.setAttribute('aria-hidden', 'true');
  trigger?.setAttribute('aria-expanded', 'false');
  if (wasOpen && playSound) {
    cardAudio.play('ui.cancel');
  }
}

function confirmPotPanel() {
  if (openingStage !== 'idle' || $('#start-game')?.disabled) return Promise.resolve(false);
  const range = $('#dz-pot-range');
  if (range) {
    currentStakeRmb = clampPotValue(range.value);
  }
  closePotPanel({ playSound: false });
  cardAudio.play('ui.confirm');
  return startGame(currentStakeRmb).catch((error) => {
    console.error(error);
    window.__doudizhuError = error.message;
    void startRound();
    return false;
  });
}

function initPotPanel() {
  const panel = $('#dz-pot-panel');
  const range = $('#dz-pot-range');
  const confirmBtn = $('#dz-pot-confirm');
  const cancelBtn = $('#dz-pot-cancel');
  if (!panel || !range) return;

  potChip3d = createAmountChip3D(range);
  configurePotPanel({ preserveValue: false });

  range.addEventListener('input', () => {
    setPotValue(range.value, true);
    const now = performance.now();
    if (now - potLastTickAt >= 36) {
      potLastTickAt = now;
      cardAudio.play('ui.sliderTick');
    }
  });

  panel.querySelectorAll('[data-pot-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cardAudio.play('ui.presetSelect');
      const preset = btn.dataset.potPreset;
      const values = {
        min: potLimits.min,
        quarter: potLimits.max / 4,
        half: potLimits.max / 2,
        max: potLimits.max,
      };
      setPotValue(values[preset] ?? potLimits.min, true);
    });
  });

  confirmBtn?.addEventListener('click', () => {
    void confirmPotPanel();
  });

  cancelBtn?.addEventListener('click', () => {
    closePotPanel({ playSound: true });
  });

  document.addEventListener('click', (event) => {
    if (!isPotPanelOpen()) return;
    if (panel.contains(event.target) || $('#start-game')?.contains(event.target)) return;
    closePotPanel({ playSound: false });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isPotPanelOpen()) {
      closePotPanel({ playSound: true });
    }
  });
}

function bindJellyPress(button, role = 'default') {
  if (!button) return;
  let pressTimer = 0;
  let bounceTimer = 0;
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || button.disabled) return;
    clearTimeout(pressTimer);
    clearTimeout(bounceTimer);
    button.classList.remove('is-bouncing');
    button.classList.add('is-pressed');
    if (role) audio.buttonDown(role);
    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      pressTimer = setTimeout(() => {
        button.classList.remove('is-pressed');
        button.classList.add('is-bouncing');
        if (role) audio.buttonUp(role);
        bounceTimer = setTimeout(() => button.classList.remove('is-bouncing'), 260);
      }, 95);
    };
    window.addEventListener('pointerup', release, { once: true });
    window.addEventListener('pointercancel', release, { once: true });
  });
}

/* ═══════════════════════ 结算面板演出 ═══════════════════════ */

function clearSettleAnim() {
  settleTimers.forEach(clearTimeout);
  settleTimers = [];
  cancelAnimationFrame(settleCountRaf);
  settleCountRaf = 0;
}

function scheduleSettle(fn, ms) {
  const id = setTimeout(fn, ms);
  settleTimers.push(id);
  return id;
}

function formatRmb(val) {
  const n = Math.round(Math.abs(val));
  return `${val >= 0 ? '+' : '-'}¥${n}`;
}

function hideSettlementImmediate() {
  clearSettleAnim();
  settleClosing = false;
  const backdropEl = $('#dz-settle-backdrop');
  const settleEl = $('#dz-settle');
  const cardEl = $('#settle-card');
  const actionsEl = $('#settle-actions');
  const springEl = $('#settle-spring');
  if (backdropEl) {
    backdropEl.hidden = true;
    backdropEl.classList.remove('is-entering', 'is-exiting');
  }
  if (settleEl) settleEl.classList.remove('is-entering', 'is-exiting');
  if (cardEl) cardEl.classList.remove('is-spring-impact');
  if (actionsEl) actionsEl.classList.remove('is-ready');
  if (springEl) {
    springEl.hidden = true;
    springEl.classList.remove('is-shown');
  }
}

function closeSettlementModal(onClosed) {
  const backdropEl = $('#dz-settle-backdrop');
  const settleEl = $('#dz-settle');
  if (!backdropEl || backdropEl.hidden || settleClosing) {
    onClosed?.();
    return;
  }
  settleClosing = true;
  clearSettleAnim();
  backdropEl.classList.remove('is-entering');
  settleEl?.classList.remove('is-entering');
  backdropEl.classList.add('is-exiting');
  settleEl?.classList.add('is-exiting');
  scheduleSettle(() => {
    hideSettlementImmediate();
    onClosed?.();
  }, 240);
}

function buildSettlementPayloadFromState() {
  const landlordSeat = state.landlord !== null && state.landlord >= 0 ? state.landlord : 0;
  const winnerSeat = state.winner ?? 0;
  const landlordWon = winnerSeat === landlordSeat;
  const selfIsLandlord = landlordSeat === 0;
  const selfWon = selfIsLandlord ? landlordWon : !landlordWon;
  const isSpring = Boolean(state.spring);

  const preSpringMult = Math.max(
    1,
    Math.round(Number(state.preSpringMultiplier ?? (isSpring ? (state.multiplier || 2) / 2 : state.multiplier)) || 1),
  );
  const finalTableMult = isSpring ? preSpringMult * 2 : preSpringMult;

  let title;
  if (selfWon) {
    title = landlordWon ? '地主胜' : '农民胜';
  } else {
    title = selfIsLandlord ? '地主败' : '农民败';
  }

  const stakeRmb = Math.max(1, Math.round(Number(currentStakeRmb) || BASE_STAKE_RMB));
  const rows = [0, 1, 2].map((seat) => {
    const isLandlord = seat === landlordSeat;
    const seatWon = isLandlord ? landlordWon : !landlordWon;
    const baseMult = isLandlord ? preSpringMult * 2 : preSpringMult;
    const finalMult = isLandlord ? finalTableMult * 2 : finalTableMult;
    const sign = seatWon ? 1 : -1;
    const amount = sign * stakeRmb * finalMult;
    return {
      seat,
      name: getSeatDisplayName(seat),
      self: seat === 0,
      landlord: isLandlord,
      avatar: getDoudizhuSeatAvatar(seat),
      fallbackAvatar: getDoudizhuSeatFallbackAvatar(seat),
      baseMult,
      finalMult,
      amount,
    };
  });

  return {
    outcome: selfWon ? 'win' : 'lose',
    title,
    spring: isSpring,
    stakeRmb,
    baseMult: preSpringMult,
    finalMult: finalTableMult,
    rows,
  };
}

function openSettlementModal(customData = null, { applyWallet = true, withSound = true } = {}) {
  clearSettleAnim();
  settleClosing = false;
  const data = customData || buildSettlementPayloadFromState();

  const backdropEl = $('#dz-settle-backdrop');
  const settleEl = $('#dz-settle');
  const cardEl = $('#settle-card');
  const titleEl = $('#settle-title');
  const springEl = $('#settle-spring');
  const rowsEl = $('#settle-rows');
  const actionsEl = $('#settle-actions');
  if (!backdropEl || !settleEl || !rowsEl) return data;

  if (applyWallet && Array.isArray(data.rows)) {
    // 先撤下可继续行动的存档，结算后的快照恢复时只重绘弹窗。
    const genuineRound = !customData && state.phase === 'over';
    if (genuineRound) writeGameSave('doudizhu', 'round', null);
    for (const r of data.rows) {
      if (typeof r.seat === 'number' && Number.isFinite(r.amount)) {
        addBalance(getSeatWalletKey(r.seat), r.amount / USD_TO_RMB_RATE);
      }
    }
    if (genuineRound) saveDoudizhuRound({ settled: true });
  }

  if (backdropEl) {
    backdropEl.hidden = false;
    backdropEl.dataset.outcome = data.outcome;
  }
  if ($('#dz-start')) $('#dz-start').hidden = true;
  if ($('#dz-actions')) $('#dz-actions').hidden = true;
  [0, 1, 2].forEach((s) => showCallout(s, '', { silent: true }));
  settleEl.dataset.outcome = data.outcome;
  backdropEl.classList.remove('is-exiting', 'is-entering');
  settleEl.classList.remove('is-exiting', 'is-entering');
  cardEl?.classList.remove('is-spring-impact');
  actionsEl?.classList.remove('is-ready');

  if (titleEl) titleEl.textContent = data.title;
  if (springEl) {
    springEl.hidden = true;
    springEl.classList.remove('is-shown');
  }
  syncTopRightSummary({ revealed: true, overrideMult: data.baseMult });

  // 地主永远固定在第一行，其余保持座位顺序
  const orderedRows = data.rows.slice().sort((a, b) => Number(Boolean(b.landlord)) - Number(Boolean(a.landlord)));

  const rowNodes = orderedRows.map((r) => {
    const row = document.createElement('div');
    row.className = `dz-settle__row${r.self ? ' is-self' : ''}${r.landlord ? ' is-landlord' : ''}`;
    const roleLabel = r.landlord ? '地主' : '农民';
    row.innerHTML = `
      <img class="dz-settle__avatar">
      <span class="dz-settle__name"></span>
      <span class="dz-settle__mult">×${r.baseMult}</span>
      <span class="dz-settle__delta ${r.amount >= 0 ? 'is-win' : 'is-lose'}">${formatRmb(r.amount >= 0 ? 0 : -0)}</span>
    `;
    row.querySelector('.dz-settle__name').textContent = `${r.name}（${roleLabel}）`;
    const imgEl = row.querySelector('.dz-settle__avatar');
    imgEl.alt = r.name;
    if (r.fallbackAvatar) {
      imgEl.addEventListener('error', () => {
        if (imgEl.src !== r.fallbackAvatar) imgEl.src = r.fallbackAvatar;
      }, { once: true });
    }
    imgEl.src = r.avatar;
    return {
      row,
      data: r,
      multEl: row.querySelector('.dz-settle__mult'),
      deltaEl: row.querySelector('.dz-settle__delta'),
    };
  });
  rowsEl.replaceChildren(...rowNodes.map((n) => n.row));

  void settleEl.offsetWidth;
  backdropEl.classList.add('is-entering');
  settleEl.classList.add('is-entering');

  if (withSound) {
    dzAudio.playResult(data.outcome === 'win');
  }

  // Step 2：依次出现头像、名字（地主/农民）与当前基础倍率
  const rowStepDelay = 68;
  const rowStartMs = 150;
  rowNodes.forEach((item, idx) => {
    scheduleSettle(() => {
      item.row.classList.add('is-base-ready');
      if (withSound) {
        audio.playBubbleSingle(0.96 + idx * 0.08);
      }
    }, rowStartMs + idx * rowStepDelay);
  });

  const baseReadyDoneMs = rowStartMs + (rowNodes.length - 1) * rowStepDelay + 220;
  const springWaitMs = 500; // 春天停顿 0.5 秒
  let moneyStartMs = 560;

  // Step 3：若为春天，停顿 0.5 秒后弹出绿色「春天」印章并触发主卡微震 + 倍率翻倍弹跳
  if (data.spring) {
    const springAppearMs = baseReadyDoneMs + springWaitMs;
    scheduleSettle(() => {
      if (springEl) {
        springEl.hidden = false;
        void springEl.offsetWidth;
        springEl.classList.add('is-shown');
      }
      if (cardEl) {
        cardEl.classList.remove('is-spring-impact');
        void cardEl.offsetWidth;
        cardEl.classList.add('is-spring-impact');
      }
      syncTopRightSummary({ revealed: true, bumpMult: true, overrideMult: data.finalMult });
      rowNodes.forEach((item) => {
        item.multEl.textContent = `×${item.data.finalMult}`;
        item.multEl.classList.remove('is-bumping');
        void item.multEl.offsetWidth;
        item.multEl.classList.add('is-bumping');
      });
      if (withSound) {
        audio.playBubbleSingle(1.28);
      }
    }, springAppearMs);

    moneyStartMs = springAppearMs + 380;
  }

  // Step 4：+¥ / -¥ 金额高速滚表 + 定格回弹 + 「再来一局」按钮浮现
  scheduleSettle(() => {
    const duration = 460;
    const startTime = performance.now();
    rowNodes.forEach((item) => {
      item.deltaEl.classList.add('is-counting');
    });

    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - startTime) / duration));
      const ease = 1 - Math.pow(1 - t, 3);
      rowNodes.forEach((item) => {
        const cur = Math.round(item.data.amount * ease);
        item.deltaEl.textContent = `${item.data.amount >= 0 ? '+' : '-'}¥${Math.abs(cur)}`;
      });
      if (t < 1) {
        settleCountRaf = requestAnimationFrame(tick);
      } else {
        rowNodes.forEach((item) => {
          item.deltaEl.textContent = formatRmb(item.data.amount);
          item.deltaEl.classList.remove('is-counting');
          item.deltaEl.classList.add('is-settled');
        });
        if (withSound) {
          audio.playBubbleSingle(1.14);
        }
        actionsEl?.classList.add('is-ready');
      }
    };
    settleCountRaf = requestAnimationFrame(tick);
  }, moneyStartMs);

  return data;
}

/* ═══════════════════════ 一局流程 ═══════════════════════ */

let dzRoundNumber = 0;
let dzSaveQueued = false;
function saveDoudizhuRound({ settled = false } = {}) {
  if (!dzRoundNumber || openingStage !== 'ready' || (state.phase === 'over' && !settled)) return;
  writeGameSave('doudizhu', 'round', { state, number: dzRoundNumber, stake: currentStakeRmb, settled });
}
window.addEventListener('casino2d-table-info-changed', () => {
  if (!dzRoundNumber || dzSaveQueued) return;
  dzSaveQueued = true;
  queueMicrotask(() => { dzSaveQueued = false; saveDoudizhuRound(); });
});
function beginDoudizhuRound(number) {
  dzRoundNumber = beginTableRound('doudizhu', state, {
    getNames: () => [0, 1, 2].map(getSeatDisplayName),
    isFinished: (round) => round.phase === 'over',
    format: formatDoudizhuLog,
    number,
  });
}
async function restoreDoudizhuRound() {
  const saved = readGameSave('doudizhu', 'round');
  const data = saved?.state;
  const cardList = (list) => Array.isArray(list) && list.every((card) => typeof card?.id === 'string' && Number.isInteger(card.rank));
  const seat = (value) => [0, 1, 2].includes(value);
  if (!data || !['bid', 'play', 'over'].includes(data.phase) || !Number.isFinite(saved.stake)
    || !Array.isArray(data.hands) || data.hands.length !== 3 || !data.hands.every(cardList)
    || !cardList(data.bottom) || data.bottom.length !== 3 || !Array.isArray(data.bids) || data.bids.length !== 3
    || !Array.isArray(data.history) || !seat(data.turn) || !seat(data.bidTurn)
    || (data.phase === 'bid' && data.bids.every((bid) => bid === false))
    || (data.phase !== 'bid' && !seat(data.landlord))
    || (data.phase === 'over' && (!saved.settled || !seat(data.winner)))
    || (data.lastPlay && (!seat(data.lastPlay.player) || !cardList(data.lastPlay.cards)))) return false;
  state = data;
  currentStakeRmb = saved.stake;
  openingStage = 'ready';
  infoBottomRevealed = data.phase !== 'bid';
  $('#dz-start').hidden = true;
  $('#hand-panel').hidden = false;
  table.reset();
  table.setBottom(infoBottomRevealed ? [] : state.bottom, false);
  beginDoudizhuRound(saved.number);
  syncTableHands();
  await hand.sync(state.hands[0], { interactive: false, animateAdded: false });
  if (state.lastPlay) await table.setPlay(state.lastPlay.player, state.lastPlay.cards, { animate: false });
  if (state.phase === 'over') {
    busy = true;
    renderControls();
    openSettlementModal(null, { applyWallet: false, withSound: false });
  } else if (state.phase === 'play') {
    afterAction();
  } else {
    const token = epoch;
    busy = state.bidTurn !== 0;
    renderControls();
    if (busy) void (async () => {
      while (token === epoch && state.phase === 'bid' && state.bidTurn !== 0) {
        if (!await runNpcBid(state.bidTurn, token)) return;
      }
    })();
  }
  return true;
}

async function startRound({ keepChat = false } = {}) {
  const token = ++epoch;
  closeTableRound('doudizhu');
  dzRoundNumber = 0;
  writeGameSave('doudizhu', 'round', null);
  modelRequest?.abort();
  modelChat.cancel();
  clearTimeout(aiTimer);
  calloutTimers.forEach(clearTimeout);
  hideSettlementImmediate();
  closePotPanel({ playSound: false });
  dzAudio.stopAll();
  openingStage = 'idle';
  infoBottomRevealed = false;
  window.dispatchEvent(new Event('casino2d-table-info-changed'));
  busy = true;
  [0, 1, 2].forEach((seat) => showCallout(seat, '', { silent: true }));
  $('#dz-actions').hidden = true;
  $('#dz-start').hidden = true;
  $('#hand-panel').hidden = true;
  state = createGame();
  if (!keepChat) chatPanel?.clear();
  selected = new Set();
  hintCursor = 0;
  syncTopRightSummary({ revealed: false });
  syncCardCounter();
  table.reset();
  table.setHands([0, 0, 0]);
  table.setBottom([], false);
  await hand.sync([], { interactive: false, animateAdded: false });
  if (token !== epoch) return;
  configurePotPanel({ preserveValue: true });
  $('#dz-start').hidden = false;
  $('#start-game').disabled = false;
  renderControls();
}

async function startGame(stakeRmb = currentStakeRmb) {
  if (openingStage !== 'idle' || $('#start-game').disabled) return false;
  if (Number.isFinite(Number(stakeRmb)) && Number(stakeRmb) > 0) {
    currentStakeRmb = clampPotValue(stakeRmb);
  }
  closePotPanel({ playSound: false });
  cardAudio.unlock();
  syncCardAudio();
  const token = epoch;
  openingStage = 'dealing';
  busy = true;
  $('#start-game').disabled = true;
  $('#dz-start').hidden = true;
  $('#dz-actions').hidden = true;
  $('#hand-panel').hidden = false;
  // 实际手牌仍由规则引擎决定；演出先按乱序收牌，最后统一理牌。
  const dealtOwn = state.hands[0].slice();
  for (let i = dealtOwn.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [dealtOwn[i], dealtOwn[j]] = [dealtOwn[j], dealtOwn[i]];
  }
  const prepared = await hand.prepare(dealtOwn);
  if (!prepared || token !== epoch) return false;
  const complete = await table.dealOpening({
    bottom: state.bottom,
    hands: state.hands,
    async prepareSelf(count) {
      await hand.sync(dealtOwn.slice(0, count), {
        interactive: false, animateAdded: false, concealAdded: true,
      });
      return hand.project(dealtOwn[count - 1].id);
    },
    receiveSelf(count) {
      hand.reveal(dealtOwn[count - 1].id);
      syncCardCounter({ knownOwnCards: dealtOwn.slice(0, count) });
    },
  });
  if (!complete || token !== epoch) return false;
  openingStage = 'revealing';
  await hand.waitReveals();
  if (token !== epoch) return false;
  openingStage = 'sorting';
  const sorted = await hand.sort(state.hands[0]);
  if (!sorted || token !== epoch) return false;
  // 发完并理好手牌，才让身份照片牌入场和叫地主按钮出现。
  table.setPhotoPlayers({
    landlord: -1,
    avatars: [0, 1, 2].map((s) => getDoudizhuSeatAvatar(s)),
    revealed: false,
    drop: true,
  });
  openingStage = 'ready';
  beginDoudizhuRound();
  saveDoudizhuRound();
  syncCardCounter();
  busy = false;
  renderControls();
  return true;
}

/* ═══════════════════════ 叫地主阶段 ═══════════════════════ */

async function finalizeLandlordAssigned(landlordSeat, token) {
  busy = true;
  renderControls();
  const revealed = await table.revealBottom();
  if (!revealed || token !== epoch) return;
  infoBottomRevealed = true;
  window.dispatchEvent(new Event('casino2d-table-info-changed'));
  syncTopRightSummary({ revealed: true, animateFlip: true });
  syncCardCounter();

  // 三方身份照片牌与底牌飞入地主手牌同步衔接
  table.setPhotoPlayers({
    landlord: landlordSeat,
    avatars: [0, 1, 2].map((s) => getDoudizhuSeatAvatar(s)),
    revealed: true,
    animate: true,
  });

  if (landlordSeat === 0) {
    // 玩家成为地主：先让 17 张手牌平滑让出 3 张底牌的排序空位（底牌槽隐藏），再让桌面 3 张底牌飞入这 3 个槽位
    const slidePromise = hand.sync(state.hands[0], {
      interactive: false,
      selected: new Set(),
      initial: false,
      animateAdded: false,
      hiddenAdded: true,
    });
    const targetScreens = state.bottom.map((card) => hand.project(card.id));
    await Promise.all([
      slidePromise,
      table.collectBottom(0, {
        targetScreens,
        pauseMs: 140,
        onCardArrive(card) {
          if (card?.id) hand.landCard(card.id);
        },
      }),
    ]);
    await new Promise((r) => setTimeout(r, 160));
  } else {
    // AI 成为地主：桌面 3 张底牌依次飞入该 AI 的立式扇形手牌（扇形从 17 张扩充到 20 张）
    const baseCounts = [0, 17, 17];
    await table.collectBottom(landlordSeat, {
      pauseMs: 140,
      onCardArrive(_card, index) {
        baseCounts[landlordSeat] = 18 + index;
        table.setHands(baseCounts.slice());
      },
    });
    table.setHands([0, state.hands[1].length, state.hands[2].length]);
  }
  if (token !== epoch) return;

  // 清掉叫牌阶段残余气泡，进入正式出牌阶段
  setTimeout(() => {
    if (token === epoch && state.phase === 'play') {
      [0, 1, 2].forEach((s) => showCallout(s, '', { silent: true }));
    }
  }, 500);

  if (state.turn === 0) {
    busy = false;
    renderControls();
  } else {
    busy = true;
    renderControls();
    scheduleAi();
  }
}

async function handlePlayerBid(call) {
  if (openingStage !== 'ready' || busy || state.phase !== 'bid' || state.bidTurn !== 0) return false;
  const token = epoch;

  if (call) {
    bidCall(state, 0, true);
    dzAudio.playCallout(0, '叫地主');
    showCallout(0, '叫地主', { silent: true, autoHideMs: 950 });
    await finalizeLandlordAssigned(0, token);
    return true;
  }

  // 玩家选择「不叫」：依次由 1 号位（赫敏）、2 号位（罗恩）思考后决策
  bidCall(state, 0, false);
  busy = true;
  renderControls();
  showCallout(0, '不叫', { autoHideMs: 900 });

  const bidThink1 = 1050 + Math.round(Math.random() * 350);
  aiTimer = setTimeout(async () => {
    const result = await runNpcBid(1, token);
    if (!result || result.landlord === 1 || token !== epoch) return;
    const bidThink2 = 1050 + Math.round(Math.random() * 350);
    aiTimer = setTimeout(() => { void runNpcBid(2, token); }, bidThink2);
  }, bidThink1);

  return true;
}

async function runNpcBid(seat, token) {
  const current = () => token === epoch && state.phase === 'bid' && state.bidTurn === seat;
  if (!current()) return null;
  const reply = await askDoudizhuModel(seat, current);
  if (!current()) return null;
  // 未接模型时，仍沿用2号位兜底叫地主的旧行为。
  const call = reply ? reply.action.type === 'call_landlord' : seat === 2 || shouldCallLandlord(state.hands[seat]);
  const result = bidCall(state, seat, call);
  if (!result.ok) return null;
  showModelChat(reply);
  showCallout(seat, call ? '叫地主' : '不叫', { autoHideMs: 950 });
  if (result.landlord === seat) await finalizeLandlordAssigned(seat, token);
  if (result.redeal && token === epoch) {
    await startRound();
    if (epoch === token + 1) await startGame(currentStakeRmb);
  }
  return result;
}

/* ═══════════════════════ 出牌阶段与 AI 回合 ═══════════════════════ */

function afterAction() {
  selected = new Set();
  hand.setSelected(selected);
  hintCursor = 0;
  syncTableHands();

  if (state.phase === 'over') {
    finishRound();
    return;
  }

  if (state.turn === 0) {
    showCallout(0, '', { silent: true });
    busy = false;
    renderControls();
  } else {
    busy = true;
    renderControls();
    scheduleAi();
  }
}

function scheduleAi() {
  clearTimeout(aiTimer);
  const token = epoch;
  const seat = state.turn;
  const thinkMs = 1150 + Math.round(Math.random() * 500);
  aiTimer = setTimeout(async () => {
    const current = () => token === epoch && state.phase === 'play' && state.turn === seat;
    if (!current()) return;
    const reply = await askDoudizhuModel(seat, current);
    if (!current()) return;

    showCallout(seat, '', { silent: true });
    const hadLastPlay = Boolean(state.lastPlay);
    const prevMult = state.multiplier || 1;
    const choice = reply
      ? (reply.action.type === 'play' ? { cards: reply.action.cards.map((id) => state.hands[seat].find((card) => card.id === id)) } : null)
      : chooseAiPlay(state, seat);

    if (choice) {
      const result = playCards(state, seat, choice.cards);
      if (result.ok) {
        if (!hadLastPlay) {
          [0, 1, 2].forEach((s) => showCallout(s, '', { silent: true }));
        }
        showModelChat(reply);
        dzAudio.playCombo(seat, result.combo, {
          isFollow: hadLastPlay,
          remainingCards: state.hands[seat].length,
        });
        syncTopRightSummary({ bumpMult: (state.multiplier || 1) > prevMult });
        syncTableHands();
        await table.setPlay(seat, choice.cards);
        if (token !== epoch) return;
      }
    } else if (state.lastPlay) {
      if (passTurn(state, seat).ok) {
        showModelChat(reply);
        showCallout(seat, '不出', { autoHideMs: 1100 });
      }
    } else {
      const fallback = state.hands[seat].slice(-1);
      const result = playCards(state, seat, fallback);
      if (result.ok) {
        [0, 1, 2].forEach((s) => showCallout(s, '', { silent: true }));
        dzAudio.playCombo(seat, result.combo, {
          isFollow: false,
          remainingCards: state.hands[seat].length,
        });
        syncTopRightSummary({ bumpMult: (state.multiplier || 1) > prevMult });
        syncTableHands();
        await table.setPlay(seat, fallback);
        if (token !== epoch) return;
      }
    }
    afterAction();
  }, thinkMs);
}

function finishRound() {
  busy = true;
  renderControls();
  syncTableHands();

  const landlordSeat = state.landlord ?? 0;
  const landlordWon = state.winner === landlordSeat;
  const loserSeats = [0, 1, 2].filter(
    (seat) => (seat === landlordSeat ? !landlordWon : landlordWon) && (state.hands[seat]?.length > 0),
  );
  if (loserSeats.includes(0)) {
    void hand.sync([], { interactive: false, animateAdded: false });
  }
  // 终局输家直接把剩余手牌呈扇形丢上桌面展开
  table?.revealOpponentHands?.(state.hands, { loserSeats });

  const token = epoch;
  setTimeout(() => {
    if (token !== epoch || state.phase !== 'over') return;
    openSettlementModal(null, { applyWallet: true, withSound: true });
  }, 820);
}

/* ═══════════════════════ 玩家手牌与出牌操作 ═══════════════════════ */

function toggleSelect(id) {
  if (openingStage !== 'ready' || busy || state.phase !== 'play' || state.turn !== 0) return;
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  hand.setSelected(selected);
  renderControls();
}

function selectedCards() {
  return state.hands[0].filter((card) => selected.has(card.id));
}

function canPlaySelectedCards() {
  if (state.phase !== 'play' || state.turn !== 0) return false;
  const picked = selectedCards();
  if (!picked.length) return false;
  const combo = detectCombo(picked);
  if (!combo) return false;
  if (!state.lastPlay || state.lastPlay.player === 0) return true;
  return canBeat(combo, state.lastPlay.combo);
}

async function playSelected() {
  if (openingStage !== 'ready' || busy || state.phase !== 'play' || state.turn !== 0) return false;
  const picked = selectedCards();
  if (!picked.length) return false;

  const sourcePoints = picked.map((card) => hand.project(card.id));
  const hadLastPlay = Boolean(state.lastPlay && state.lastPlay.player !== 0);
  const prevMult = state.multiplier || 1;
  const result = playCards(state, 0, picked);
  if (!result.ok) return false;

  const token = epoch;
  busy = true;
  selected = new Set();
  hintCursor = 0;
  [0, 1, 2].forEach((s) => showCallout(s, '', { silent: true }));
  renderControls();

  dzAudio.playCombo(0, result.combo, {
    isFollow: hadLastPlay,
  });
  syncTopRightSummary({ bumpMult: (state.multiplier || 1) > prevMult });
  syncCardCounter();

  await Promise.all([
    table.setPlay(0, result.combo.cards, { sourcePoints }),
    hand.sync(state.hands[0], { interactive: false, selected: new Set(), initial: false }),
  ]);
  if (token !== epoch) return false;

  afterAction();
  return true;
}

function passSelected() {
  if (openingStage !== 'ready' || busy || state.phase !== 'play' || state.turn !== 0) return false;
  if (!state.lastPlay || state.lastPlay.player === 0) return false;

  const result = passTurn(state, 0);
  if (!result.ok) return false;

  busy = true;
  selected = new Set();
  hand.setSelected(selected);
  hintCursor = 0;

  showCallout(0, '不出', { autoHideMs: 1100 });
  afterAction();
  return true;
}

function hint() {
  if (openingStage !== 'ready' || busy || state.phase !== 'play' || state.turn !== 0) return false;
  const targetCombo = state.lastPlay?.player === 0 ? null : (state.lastPlay?.combo ?? null);
  const plays = findPlays(state.hands[0], targetCombo);
  if (!plays.length) {
    // 若要不起，自动替玩家执行「不出」
    if (state.lastPlay && state.lastPlay.player !== 0) {
      return passSelected();
    }
    return false;
  }
  const play = plays[hintCursor % plays.length];
  hintCursor += 1;
  selected = new Set(play.cards.map((card) => card.id));
  hand.setSelected(selected);
  renderControls();
  return true;
}

/* ═══════════════════════ 界面刷新 ═══════════════════════ */

function renderControls() {
  const isReady = openingStage === 'ready' && !busy;
  const isBidTurn = isReady && state.phase === 'bid' && state.bidTurn === 0;
  const isPlayTurn = isReady && state.phase === 'play' && state.turn === 0;

  hand?.setInteractive(isPlayTurn);

  const actionsEl = $('#dz-actions');
  const bidCallBtn = $('#bid-call');
  const bidPassBtn = $('#bid-pass');
  const playSubmitBtn = $('#play-submit');
  const playHintBtn = $('#play-hint');
  const playPassBtn = $('#play-pass');

  if (!actionsEl) return;

  if (state.phase === 'bid') {
    actionsEl.dataset.mode = 'bid';
    actionsEl.hidden = openingStage !== 'ready' || state.bidTurn !== 0;
    if (bidCallBtn) {
      bidCallBtn.hidden = false;
      bidCallBtn.disabled = !isBidTurn;
    }
    if (bidPassBtn) {
      bidPassBtn.hidden = false;
      bidPassBtn.disabled = !isBidTurn;
    }
    if (playSubmitBtn) {
      playSubmitBtn.hidden = true;
      playSubmitBtn.disabled = true;
    }
    if (playHintBtn) {
      playHintBtn.hidden = true;
      playHintBtn.disabled = true;
    }
    if (playPassBtn) {
      playPassBtn.hidden = true;
      playPassBtn.disabled = true;
    }
    return;
  }

  if (state.phase === 'play') {
    actionsEl.dataset.mode = 'play';
    actionsEl.hidden = !isPlayTurn;
    if (bidCallBtn) {
      bidCallBtn.hidden = true;
      bidCallBtn.disabled = true;
    }
    if (bidPassBtn) {
      bidPassBtn.hidden = true;
      bidPassBtn.disabled = true;
    }

    const canFollowPass = Boolean(state.lastPlay && state.lastPlay.player !== 0);
    const canPlay = canPlaySelectedCards();

    if (playSubmitBtn) {
      playSubmitBtn.hidden = false;
      playSubmitBtn.disabled = !isPlayTurn || !canPlay;
    }
    if (playHintBtn) {
      playHintBtn.hidden = false;
      playHintBtn.disabled = !isPlayTurn;
    }
    if (playPassBtn) {
      playPassBtn.hidden = !canFollowPass;
      playPassBtn.disabled = !isPlayTurn || !canFollowPass;
    }
    return;
  }

  // state.phase === 'over'
  actionsEl.hidden = true;
  for (const btn of [bidCallBtn, bidPassBtn, playSubmitBtn, playHintBtn, playPassBtn]) {
    if (btn) btn.disabled = true;
  }
}

function syncTableHands() {
  syncTopRightSummary();
  syncCardCounter();
  if (openingStage !== 'ready') return;
  const counts = state.hands.map((list) => list.length);
  table?.setHands([0, counts[1], counts[2]]);
  table?.setPhotoPlayers({
    landlord: state.landlord ?? -1,
    avatars: [0, 1, 2].map((s) => getDoudizhuSeatAvatar(s)),
    revealed: state.landlord !== null && state.landlord >= 0,
  });
}

/* ═══════════════════════ 测试接口 ═══════════════════════ */

function createDebugApi() {
  return {
    snapshot: () => ({
      openingStage,
      phase: state.phase,
      turn: state.turn,
      bidTurn: state.bidTurn,
      landlord: state.landlord,
      winner: state.winner,
      spring: Boolean(state.spring),
      multiplier: state.multiplier ?? 1,
      preSpringMultiplier: state.preSpringMultiplier ?? 1,
      bottom: state.bottom.map((card) => card.id),
      hands: state.hands.map((list) => list.length),
      ownHandIds: state.hands[0].map((card) => card.id),
      bids: state.bids.slice(),
      lastPlay: state.lastPlay
        ? { player: state.lastPlay.player, type: state.lastPlay.combo.type, cards: state.lastPlay.cards.map((card) => card.id) }
        : null,
      selected: [...selected],
      busy,
      stakeRmb: currentStakeRmb,
      walletRmb: chipsToRmb(getBalance('self')),
      potPanelOpen: isPotPanelOpen(),
      settlementOpen: Boolean($('#dz-settle-backdrop') && !$('#dz-settle-backdrop').hidden),
    }),
    table: () => table?.diagnostics(),
    photoPlayers: (players) => table?.setPhotoPlayers(players),
    hand: () => hand?.diagnostics(),
    getCardSkin: () => getConfiguredCardSkin(),
    setCardSkin: async (patch) => {
      window.Casino2dSettings?.store?.update?.((draft) => {
        draft.generalSettings.doudizhuLook = {
          ...(draft.generalSettings.doudizhuLook || {}),
          ...(patch || {}),
        };
      });
      return syncCardSkin();
    },
    audio: () => dzAudio.diagnostics(),
    playComboSound: (seat, cards, opts) => dzAudio.playCombo(seat, cards, opts),
    playCalloutSound: (seat, text) => dzAudio.playCallout(seat, text),
    clearAudioHistory: () => dzAudio.clearHistory(),
    legal: () => findPlays(state.hands[0], state.lastPlay?.player === 0 ? null : (state.lastPlay?.combo ?? null))
      .map((play) => ({ type: play.combo.type, ids: play.cards.map((card) => card.id) })),
    select: (ids) => {
      if (state.phase !== 'play' || state.turn !== 0) return false;
      selected = new Set(ids);
      hand.setSelected(selected);
      renderControls();
      return true;
    },
    play: () => playSelected(),
    pass: () => passSelected(),
    hint: () => hint(),
    bid: (call = true) => handlePlayerBid(call),
    openPot: () => openPotPanel(),
    closePot: () => closePotPanel(),
    setPot: (val) => setPotValue(val, false),
    confirmPot: () => confirmPotPanel(),
    openSettlement: (customData, opts) => openSettlementModal(customData, opts),
    closeSettlement: () => closeSettlementModal(),
    revealLoserFans: (handsBySeat, opts) => table?.revealOpponentHands?.(handsBySeat, opts),
    start: (stakeRmb) => startGame(stakeRmb),
    restart: () => startRound(),
    showCallout: (seat, text) => showCallout(seat, text),
    room: () => room,
    layout: {
      table: (patch) => table?.setLayout(patch),
      hand: (patch) => hand?.setLayout(patch),
      read: () => ({
        camera: {
          eye: room?.seatLayout.homeEye,
          target: room?.seatLayout.homeTarget,
          fov: room?.camera.fov,
        },
        hand: hand?.diagnostics().layout,
        table: table?.layout(),
      }),
    },
  };
}
