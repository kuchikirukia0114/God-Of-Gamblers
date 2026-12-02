/**
 * 玩法切换栏（扑克 / 麻将共用）
 *
 * 结构（从左到右）：
 *   [$ 2000 | 21点][德州][麻将]  [自定义按钮…]  [音效]  [设置]
 *
 * 两种摆放：
 *   align: 'left'  —— 扑克页沿用，贴左上角。
 *   align: 'right' —— 麻将页使用，贴右上角；麻将左上角被宝牌/点棒面板占着，
 *                     切换栏放右上才不会互相压住。
 *
 * 音效按钮通过 sound 适配器工作，避免这里直接依赖某一种音频实现：
 *   sound = {
 *     isMuted(): boolean,        // 当前是否静音
 *     setMuted(value): void,     // 切换静音
 *     play(): void,              // 播放确认音（可省略）
 *     unlock(): void,            // 用户手势里解锁 WebAudio（可省略）
 *   }
 */

import { formatWalletHud, getBalance } from '../core/wallet.js';

const SOUND_ON_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5zm4.5 3.5a5 5 0 010 7l1.4 1.4a7 7 0 000-9.8l-1.4 1.4zm2.8-2.8a9 9 0 010 12.6l1.4 1.4a11 11 0 000-15.4l-1.4 1.4z"/></svg>';
const SOUND_OFF_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5zm9.7 3.7l-1.4-1.4L16.5 10l-2.8-2.7-1.4 1.4 2.8 2.8-2.8 2.8 1.4 1.4 2.8-2.7 2.8 2.7 1.4-1.4-2.8-2.8 2.8-2.8z"/></svg>';
const SETTINGS_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 00.12-.64l-1.92-3.32a.5.5 0 00-.6-.22l-2.39.96a7.14 7.14 0 00-1.63-.94l-.36-2.54A.49.49 0 0013.9 2h-3.8a.49.49 0 00-.49.42l-.36 2.54c-.58.23-1.13.54-1.63.94l-2.39-.96a.5.5 0 00-.6.22L2.71 8.48a.5.5 0 00.12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 00-.12.64l1.92 3.32c.13.22.39.31.6.22l2.39-.96c.5.4 1.05.71 1.63.94l.36 2.54c.05.24.25.42.49.42h3.8c.24 0 .44-.18.49-.42l.36-2.54c.58-.23 1.13-.54 1.63-.94l2.39.96c.22.09.47 0 .6-.22l1.92-3.32a.5.5 0 00-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1112 8.5a3.5 3.5 0 010 7z"/></svg>';

/** 玩法项。en 只是拉丁小标，不影响主标题。 */
const GAMES = [
  { id: 'blackjack', zh: '21点', en: '21' },
  { id: 'holdem', zh: '德州', en: "HOLD'EM" },
  { id: 'mahjong', zh: '麻将', en: 'RIICHI' },
  { id: 'uno', zh: 'UNO', en: '' },
  { id: 'doudizhu', zh: '斗地主', en: '' },
];

export function createGameNav({
  host,
  active = 'blackjack',
  sound = null,
  align = 'left',
  extraButtons = [],
  onSettings = null,
} = {}) {
  const nav = document.createElement('nav');
  nav.className = `game-nav${align === 'right' ? ' game-nav--right' : ''}`;
  nav.setAttribute('aria-label', '玩法切换');

  const group = document.createElement('div');
  group.className = 'game-nav__group';

  /* ── 通用钱包余额：放在「21点」标签左侧，作为顶栏 HUD 的一部分 ── */
  const $wallet = document.createElement('span');
  $wallet.className = 'game-nav__wallet';
  $wallet.title = '通用筹码余额（三玩法互通，麻将 100 点棒 = 1 筹码）';
  $wallet.setAttribute('aria-label', '当前筹码余额');
  const $walletSign = document.createElement('span');
  $walletSign.className = 'game-nav__wallet-sign';
  $walletSign.textContent = '$';
  const $walletVal = document.createElement('span');
  $walletVal.className = 'game-nav__wallet-val';
  $wallet.append($walletSign, $walletVal);
  const syncWallet = () => {
    const num = Number(getBalance('self'));
    const safe = Number.isFinite(num) ? Math.max(0, Math.round(num)) : 2000;
    $walletVal.textContent = String(safe);
  };
  syncWallet();
  window.addEventListener('casino2d-wallet-changed', syncWallet);
  group.append($wallet);

  for (const game of GAMES) {
    // 当前玩法不做成链接：点自己只会白白刷新一次页面。
    const isOn = game.id === active;
    const node = document.createElement(isOn ? 'span' : 'a');
    node.className = `game-nav__item${isOn ? ' is-on' : ''}`;
    node.dataset.game = game.id;
    if (isOn) node.setAttribute('aria-current', 'page');
    else {
      node.href = game.id === 'uno'
        ? 'uno.html'
        : game.id === 'doudizhu'
          ? 'doudizhu.html'
          : game.id === 'mahjong'
            ? `?game=mahjong&return=${active}` // 麻将页的「返回」依赖这个参数
            : `?game=${game.id}`;
      // 切玩法会整页重载，先播一下确认音
      node.addEventListener('click', () => sound?.play?.());
    }
    const zh = document.createElement('span');
    zh.textContent = game.zh;
    const en = document.createElement('span');
    en.className = 'game-nav__item-en';
    en.textContent = game.en;
    node.append(zh);
    if (game.en) node.append(en);
    group.append(node);
  }
  nav.append(group);

  /** 自定义图标按钮（麻将的「重开」），排在音效左边 */
  for (const item of extraButtons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `game-nav__icon${item.className ? ` ${item.className}` : ''}`;
    btn.title = item.label;
    btn.setAttribute('aria-label', item.label);
    btn.innerHTML = item.svg;
    btn.addEventListener('click', () => item.onClick?.());
    nav.append(btn);
  }

  /* ── 音效开关 ── */
  const $sound = document.createElement('button');
  $sound.type = 'button';
  $sound.className = 'game-nav__sound';
  nav.append($sound);

  function syncSound() {
    const muted = Boolean(sound?.isMuted?.());
    $sound.classList.toggle('is-off', muted);
    $sound.innerHTML = muted ? SOUND_OFF_SVG : SOUND_ON_SVG;
    $sound.title = muted ? '开启音效' : '关闭音效';
    $sound.setAttribute('aria-label', muted ? '开启音效' : '关闭音效');
    $sound.setAttribute('aria-pressed', String(muted));
  }

  $sound.addEventListener('click', () => {
    // 顺序和原来一致：先播确认声再上锁，否则一按就哑。
    sound?.unlock?.();
    if (sound?.isMuted?.()) {
      sound.setMuted(false);
      sound.play?.();
    } else {
      sound.play?.();
      sound.setMuted(true);
    }
    syncSound();
  });

  /* ── 设置齿轮 ── */
  const $settings = document.createElement('button');
  $settings.type = 'button';
  $settings.className = 'game-nav__settings';
  $settings.title = '设置';
  $settings.setAttribute('aria-label', '设置');
  $settings.setAttribute('aria-expanded', 'false');
  $settings.innerHTML = SETTINGS_SVG;
  nav.append($settings);
  onSettings?.($settings);

  syncSound();
  host.append(nav);

  return {
    el: nav,
    syncSound,
    syncWallet,
    dispose() {
      window.removeEventListener('casino2d-wallet-changed', syncWallet);
      nav.remove();
    },
  };
}
