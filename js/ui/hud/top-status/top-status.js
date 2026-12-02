/**
 * 独立顶部文字 HUD。
 *
 * 组件不理解牌局阶段，也不保存状态表；玩法只负责显示一段文字或隐藏。
 */
export function createTopStatus(host) {
  const el = document.createElement('div');
  el.className = 'top-status';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  el.setAttribute('aria-hidden', 'true');
  host.appendChild(el);

  function show(text, { english = false, error = false } = {}) {
    el.textContent = String(text);
    el.lang = english ? 'en' : 'zh-CN';
    el.classList.toggle('is-english', english);
    el.classList.toggle('is-error', error);
    el.classList.remove('is-hidden');
    el.setAttribute('aria-hidden', 'false');
  }

  function hide() {
    el.classList.add('is-hidden');
    el.setAttribute('aria-hidden', 'true');
  }

  hide();
  return { el, show, hide, destroy: () => el.remove() };
}
