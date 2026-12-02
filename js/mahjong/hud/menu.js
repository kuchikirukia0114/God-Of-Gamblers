import { el } from './dom.js';

/**
 * 麻将开局与终局底部按钮（复用扑克 .poker-actions 样式，不再使用中央欢迎面板）。
 *
 * - state.phase === 'ready'：底部中央显示「开始游戏 · START」，点击调用 start()
 * - state.phase === 'jieju'：整场东风战结束时底部中央显示「再来一场 · NEW MATCH」，点击调用 restart()
 * - 其余对局阶段自动隐藏（.is-hidden）
 */
export function createMenu(root, { start, restart, playSfx } = {}) {
  const wrap = el('section', 'poker-actions mj-start-actions');
  wrap.setAttribute('aria-label', '麻将开局操作');

  const row = el('div', 'poker-actions__row');
  wrap.append(row);

  const btn = el('button', 'poker-action poker-action--check');
  btn.type = 'button';
  btn.dataset.action = 'start';

  const label = el('span', 'poker-action__label', '开始游戏');
  const sub = el('span', 'poker-action__sub', 'START');
  btn.append(label, sub);
  row.append(btn);
  root.append(wrap);

  let currentPhase = 'ready';
  btn.addEventListener('click', () => {
    playSfx?.('ui-appear');
    if (currentPhase === 'jieju') restart?.();
    else start?.();
  });

  return {
    update(state) {
      currentPhase = state.phase;
      const visible = state.phase === 'ready' || state.phase === 'jieju';
      wrap.classList.toggle('is-hidden', !visible);
      wrap.hidden = !visible;
      if (state.phase === 'jieju') {
        btn.dataset.action = 'restart';
        label.textContent = '再来一场';
        sub.textContent = 'NEW MATCH';
      } else {
        btn.dataset.action = 'start';
        label.textContent = '开始游戏';
        sub.textContent = 'START';
      }
    },
    dispose() {
      wrap.remove();
    },
  };
}
