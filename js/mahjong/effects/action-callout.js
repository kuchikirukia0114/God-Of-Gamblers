/**
 * 麻将普通行动播报。
 *
 * 这是从 html示例/空白画布.html 拆出的可复用组件，只负责人物与行动字演出；
 * 不读取规则状态，也不创建测试按钮。连续 play() 会先完整取消上一次播放。
 */
const ACTIONS = new Set(['吃', '碰', '杠', '立直', '自摸', '和', '拔北']);
const ENTER_MS = 330;
const HOLD_UNTIL_MS = 1260;
const END_MS = 1440;

export function createActionCallout(host, {
  portrait = './assets/mahjong/effects/hermione-action.png',
  playerName = '赫敏',
} = {}) {
  // 普通播报本体只占画面中央，另设透明全屏层拦截演出期间对牌桌的操作。
const blocker = document.createElement('div');
  blocker.className = 'mj-action-callout__blocker';
  blocker.setAttribute('aria-hidden', 'true');
  host.appendChild(blocker);
const root = document.createElement('div');
  root.className = 'mj-action-callout';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'assertive');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="mj-action-callout__portrait" aria-hidden="true">
      <img src="${escapeAttribute(portrait)}" alt="">
    </div>
    <div class="mj-action-callout__copy">
      <span class="mj-action-callout__name">${escapeHtml(playerName)}</span>
      <svg class="mj-action-callout__graphic" viewBox="0 0 120 120"
        aria-label="吃" preserveAspectRatio="xMidYMid meet">
        <defs>
          ${gradient('mj-action-chi', ['#8ce6b5', '#a8edc8', '#c5f2d8', '#eeeeda', '#f5f0dc'])}
          ${gradient('mj-action-pon', ['#83dce8', '#a3e5eb', '#c3edf0', '#eceede', '#f5f0dc'])}
          ${gradient('mj-action-kan', ['#e2a6d2', '#e9bddd', '#efd2e3', '#f1e9dc', '#f5f0dc'])}
          ${gradient('mj-action-riichi', ['#efa29a', '#f4be9e', '#f8dab0', '#faedbd', '#fbf9c8'], ['0', '.28', '.55', '.8', '1'])}
          ${gradient('mj-action-tsumo', ['#e33773', '#ec6a90', '#f4b0a8', '#f8d3ba', '#fef1cf'], ['0', '.28', '.55', '.8', '1'])}
          ${gradient('mj-action-ron', ['#e56838', '#e88048', '#ebae60', '#ebd67d', '#fcf5d8'], ['0', '.28', '.55', '.8', '1'])}
          ${gradient('mj-action-kita', ['#f1a5c0', '#f4bdd0', '#f5d2dc', '#f5e3df', '#f7f1dc'], ['0', '.28', '.55', '.78', '1'])}
        </defs>
        <text class="mj-action-callout__text" x="60" y="62">吃</text>
      </svg>
    </div>
  `;
  host.appendChild(root);
const portraitImage = root.querySelector('.mj-action-callout__portrait img');
const name = root.querySelector('.mj-action-callout__name');
const graphic = root.querySelector('.mj-action-callout__graphic');
const text = root.querySelector('.mj-action-callout__text');
const timers = new Set();
let disposed = false;
let finish = null;
function later(callback, delay) {
    const id = setTimeout(() => {
      timers.delete(id);
      callback();
    }, delay);
    timers.add(id);
  }

  function stop() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    blocker.classList.remove('is-active');
    root.classList.remove('is-entering', 'is-holding', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    finish?.();
    finish = null;
  }

  function play(action = '吃', presentation = {}) {
    if (disposed) return Promise.resolve();
if (!ACTIONS.has(action)) throw new RangeError(`不支持的麻将行动播报：${action}`);
    stop();

    name.textContent = presentation.playerName ?? playerName;
    portraitImage.src = presentation.portrait ?? portrait;
    text.textContent = action;
    graphic.setAttribute('aria-label', action);
    graphic.dataset.action = action;
const wide = action.length > 1;
    graphic.setAttribute('viewBox', wide ? '0 0 210 120' : '0 0 120 120');
    text.setAttribute('x', wide ? '105' : '60');
    blocker.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');

    // 强制回流，确保连续点击同一个按钮时也从入场第一帧重新开始。
    void root.offsetWidth;
    root.classList.add('is-entering');

    later(() => {
      root.classList.remove('is-entering');
      root.classList.add('is-holding');
    }, ENTER_MS);
    later(() => {
      root.classList.remove('is-holding');
      void root.offsetWidth;
      root.classList.add('is-leaving');
    }, HOLD_UNTIL_MS);
return new Promise((resolve) => {
      finish = resolve;
      later(() => {
        blocker.classList.remove('is-active');
        root.classList.remove('is-leaving');
        root.setAttribute('aria-hidden', 'true');
        finish?.();
        finish = null;
      }, END_MS);
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
    blocker.remove();
    root.remove();
  }

  return { root, play, stop, dispose };
}

function gradient(id, colors, offsets = ['0', '.24', '.5', '.74', '1']) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${colors
    .map((color, index) => `<stop offset="${offsets[index]}" stop-color="${color}"/>`)
    .join('')}</linearGradient>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function escapeAttribute(value) {
  return escapeHtml(value);
}
