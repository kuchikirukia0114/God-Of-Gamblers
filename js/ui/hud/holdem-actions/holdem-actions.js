/**
 * 德州底部操作 HUD。
 * 只负责渲染原型按钮并把动作 id 回传给牌局，不包含加注弹窗。
 */
export function createHoldemActions(host, audio, { ariaLabel = '德州操作' } = {}) {
  const root = document.createElement('section');
  root.className = 'poker-actions';
  root.setAttribute('aria-label', ariaLabel);

  const row = document.createElement('div');
  row.className = 'poker-actions__row';
  root.appendChild(row);
  host.appendChild(root);

  const resetListeners = new Set();

  function notifyReset() {
    resetListeners.forEach((listener) => listener());
  }

  function set(items, onAction) {
    // 操作集变化意味着上一回合已经结束；同步关闭依附于旧按钮的浮层。
    notifyReset();
    root.classList.toggle('has-next-hand', items.some((item) => item.id === 'next'));
    row.replaceChildren();

    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `poker-action poker-action--${item.tone ?? toneFor(item.id)}`;
      button.dataset.action = item.id;
      button.disabled = Boolean(item.disabled);
      if (item.id === 'raise') {
        button.setAttribute('aria-expanded', 'false');
      }

      const label = document.createElement('span');
      label.className = 'poker-action__label';
      label.textContent = item.label;

      const sub = document.createElement('span');
      sub.className = 'poker-action__sub';
      sub.textContent = item.sub;

      button.append(label, sub);
      button.addEventListener('click', () => {
        if (button.disabled) {
          audio?.play('ui.blocked');
          return;
        }
        const sound = item.sound === undefined ? soundFor(item.id) : item.sound;
        if (sound) audio?.play(sound);
        onAction(item.id);
      });
      row.appendChild(button);
    }

    root.classList.toggle('is-hidden', items.length === 0);
  }

  function clear() {
    notifyReset();
    row.replaceChildren();
    root.classList.remove('has-next-hand');
    root.classList.add('is-hidden');
  }

  function buttonFor(id) {
    return [...row.children].find((button) => button.dataset.action === id) ?? null;
  }

  function setExpanded(id, expanded) {
    const button = buttonFor(id);
    if (!button) return;
    button.classList.toggle('is-open', expanded);
    button.setAttribute('aria-expanded', String(expanded));
  }

  /** 保留按钮原有布局槽位，只切换可见性与可交互性。 */
  function setSlotVisible(id, visible) {
    const button = buttonFor(id);
    if (!button) return;
    button.classList.toggle('is-slot-hidden', !visible);
    button.setAttribute('aria-hidden', String(!visible));
    button.disabled = !visible;
    button.tabIndex = visible ? 0 : -1;
  }

  function onReset(listener) {
    resetListeners.add(listener);
    return () => resetListeners.delete(listener);
  }

  function destroy() {
    notifyReset();
    resetListeners.clear();
    root.remove();
  }

  clear();
  return { root, set, clear, buttonFor, setExpanded, setSlotVisible, onReset, destroy };
}

function soundFor(id) {
  if (id === 'fold') return 'ui.cancel';
  if (id === 'hit' || id === 'stand' || id === 'check') return 'ui.click';
  if (id === 'double' || id === 'allin') return 'ui.raiseConfirm';
  if (id === 'next' || id === 'start') return 'round.next';
  if (id === 'insurance' || id === 'even-money') return 'blackjack.insuranceAccept';
  if (id === 'decline-insurance') return 'blackjack.insuranceDecline';
  return 'ui.confirm';
}

function toneFor(id) {
  if (id === 'fold') return 'fold';
  if (id === 'checkcall' || id === 'start' || id === 'next') return 'check';
  if (id === 'raise' || id === 'reload') return 'raise';
  if (id === 'allin') return 'all-in';
  return 'fold';
}
