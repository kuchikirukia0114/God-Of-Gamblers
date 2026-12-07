/**
 * 右下角聊天区
 *
 * 墨迹气泡风：NPC 靠左、自己靠右，底部带输入框。
 *
 * 【不包含战报】
 * 旧版三页签的「战报」已经产品要求删除，本组件不再往界面上写系统日志。
 * 玩法里原有的 panel.log(...) 调用保留为静默记录（只进内存，不上屏），
 * 以后需要排查时从 panel.logs 取。
 *
 * 【输入框】
 * 当前只做好壳子：回车发送 → 把自己的话以墨块形式插入流，并通过 onSubmit
 * 回调抛给上层。接聊天后端时只需在 main.js 传入 onSubmit。
 */

import { readGameSave, writeGameSave } from '../core/game-save.js';

const PORTRAIT_DIR = './assets/portraits/hud/';
const MAX_ITEMS = 100;
const MIN_INPUT_H = 38;
const MAX_INPUT_H = 78; // 3 行高度：9px*2 + 20px*3 = 78px

export function createGameChat(host, game, audio, onAsk, { getSelfAvatar } = {}) {
  const panel = createSidePanel(host, {
    audio,
    game,
    onSubmit: (text) => window.dispatchEvent(new CustomEvent('casino2d-public-table-speech', { detail: { game, seat: 0, text } })),
    onAsk,
    getSelfAvatar,
    sideGame: true,
  });
  return panel;
}

const SEND_ICON_SVG = `<svg class="table-chat__send-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 7v4H5.83l3.58-3.59L8 6l-6 6 6 6 1.41-1.41L5.83 13H21V7h-2z"/></svg>`;

export function createSidePanel(host, { audio, onSubmit, onAsk, game, getSelfAvatar, sideGame = false } = {}) {
  const el = document.createElement('aside');
  el.className = sideGame ? 'table-chat table-chat--side-game' : 'table-chat';
  el.setAttribute('aria-label', '牌桌角色对话');

  el.innerHTML = `
    <div class="table-chat__stream" role="log" aria-live="polite"></div>
    <form class="table-chat__composer" autocomplete="off">
      <textarea class="table-chat__input" rows="1" maxlength="240" placeholder="输入台词，回车发送…" aria-label="聊天输入"></textarea>
      <button class="table-chat__send" type="submit" title="发送 (Enter)">
        <span class="table-chat__send-text">发送</span>${SEND_ICON_SVG}
      </button>
    </form>
  `;

  host.appendChild(el);

  const $stream = el.querySelector('.table-chat__stream');
  const $form = el.querySelector('.table-chat__composer');
  const $input = el.querySelector('.table-chat__input');
  const $send = el.querySelector('.table-chat__send');
  if (onAsk) $send.title = '点击发送并与 AI 聊天；回车仅发送';

  /** 已上屏的聊天条数（战报不计） */
  let count = 0;
  /** 静默日志缓冲，供排查用，不上屏 */
  const logs = [];
  const messages = [];
  let restoring = false;

  /* ═════ 滚动与裁剪 ═════ */

  function scrollDown() {
    // 用 rAF 等布局算完，否则 scrollHeight 还是旧值
    requestAnimationFrame(() => {
      $stream.scrollTop = $stream.scrollHeight;
    });
  }

  function trim() {
    while ($stream.children.length > MAX_ITEMS) $stream.firstChild.remove();
  }

  /* ═════ 输入框高度 ═════ */

  function syncInputHeight() {
    const maxHeight = Number.parseFloat(getComputedStyle($input).maxHeight) || MAX_INPUT_H;
    $input.style.height = `${MIN_INPUT_H}px`;
    const nextH = Math.min(Math.max($input.scrollHeight, MIN_INPUT_H), maxHeight);
    $input.style.height = `${nextH}px`;
    $input.style.overflowY = $input.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }

  /* ═════ 聊天 ═════ */

  /**
   * 一条聊天。
   * @param {object} o
   * @param {string} o.name
   * @param {string} o.text
   * @param {string} [o.avatar] 头像文件名（不带扩展名，在 assets/portraits/hud/ 下）
   * @param {boolean} [o.self]  是否为自己发言（靠右）
   */
  function say({ name, text, avatar, self = false }) {
    const clean = String(text ?? '').trim();
    if (!clean) return null;

    const isSelf = Boolean(self || avatar === 'self' || name === '您' || name === '你');

    const item = document.createElement('div');
    item.className = `chat-item${isSelf ? ' is-self' : ''}`;

    const portrait = document.createElement('div');
    portrait.className = 'chat-item__portrait';
    const portraitName = String(avatar || (isSelf ? 'self' : '')).trim();
    if (portraitName) {
      const img = document.createElement('img');
      img.src = (
        portraitName.startsWith('data:') ||
        portraitName.startsWith('http://') ||
        portraitName.startsWith('https://') ||
        portraitName.startsWith('./') ||
        portraitName.startsWith('../') ||
        portraitName.includes('/')
      )
        ? portraitName
        : `${PORTRAIT_DIR}${portraitName}.png`;
      img.alt = '';
      img.loading = 'lazy';
      // 缺图时不显示破图图标，留一块墨色
      img.addEventListener('error', () => img.remove(), { once: true });
      portrait.appendChild(img);
    }

    const box = document.createElement('div');
    box.className = 'chat-item__box';

    const nameplate = document.createElement('div');
    nameplate.className = 'chat-item__nameplate';
    nameplate.textContent = name || '牌客';

    const bubble = document.createElement('div');
    bubble.className = 'chat-item__bubble';
    // 用 textContent：以后接 LLM 时输入不可信
    bubble.textContent = clean;

    box.append(nameplate, bubble);
    item.append(portrait, box);
    $stream.appendChild(item);

    count += 1;
    if (game) {
      messages.push({ name, text: clean, avatar, self: isSelf });
      if (messages.length > MAX_ITEMS) messages.shift();
      if (!restoring) writeGameSave(game, 'chat', messages);
    }
    trim();
    if (!restoring) scrollDown();
    return item;
  }

  /**
   * 战报。
   *
   * 界面已不再展示战报，这里只把内容收进内存缓冲，不上 DOM。
   * 保留这个方法是因为玩法里大量调用它，删掉会直接报错。
   */
  function log(html) {
    logs.push(String(html));
    if (logs.length > MAX_ITEMS) logs.shift();
    return null;
  }

  function clear() {
    $stream.replaceChildren();
    count = 0;
    logs.length = 0;
    messages.length = 0;
    if (game) writeGameSave(game, 'chat', null);
  }

  /* ═════ 发送 ═════ */

  function submit(viaButton = false) {
    const text = $input.value.trim();
    if (!text || (viaButton && $send.disabled)) return;
    audio?.play('chat.send');
    const selfName = String(window.Casino2dSettings?.store?.get?.()?.userProfile?.name || '').trim() || '您';
    say({ name: selfName, text, self: true, avatar: getSelfAvatar?.() });
    $input.value = '';
    syncInputHeight();
    onSubmit?.(text);
    if (viaButton && onAsk) void askModel(text);
  }

  async function askModel(text) {
    $send.disabled = true;
    $send.setAttribute('aria-busy', 'true');
    try {
      await onAsk(text);
    } finally {
      $send.disabled = false;
      $send.removeAttribute('aria-busy');
    }
  }

  $input.addEventListener('input', syncInputHeight);
  $input.addEventListener('keydown', (e) => {
    // isComposing：中文输入法选词时按回车不能当成发送
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });

  $form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit(Boolean(e.submitter));
  });

  const saved = game ? readGameSave(game, 'chat') : null;
  if (Array.isArray(saved)) {
    restoring = true;
    for (const message of saved.slice(-MAX_ITEMS)) {
      if (typeof message?.text === 'string') say({
        text: message.text,
        name: typeof message.name === 'string' ? message.name : undefined,
        avatar: (message.self === true ? getSelfAvatar?.() : undefined) ?? (typeof message.avatar === 'string' ? message.avatar : undefined),
        self: message.self === true,
      });
    }
    restoring = false;
  }
  syncInputHeight();
  // 恢复完历史再直接定位到最新消息，不播放滚动动画。
  if (count > 0) $stream.scrollTo({ top: $stream.scrollHeight, behavior: 'instant' });

  return {
    el,
    say,
    log,
    clear,
    /** 静默日志快照，排查用 */
    get logs() {
      return [...logs];
    },
    /** 已上屏的聊天条数 */
    get count() {
      return count;
    },
    /** 聚焦输入框，供快捷键调用 */
    focusInput() {
      $input.focus();
    },
  };
}
