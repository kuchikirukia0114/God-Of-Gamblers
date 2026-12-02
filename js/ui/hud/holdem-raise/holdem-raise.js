import { createAmountChip3D } from '../amount-chip-3d/amount-chip-3d.js';

/** 德州白色加注弹窗。金额语义是本轮总下注目标（raise to）。 */
export function createHoldemRaise(host, { audio = null, onOpenChange } = {}) {
  const panel = document.createElement('div');
  panel.className = 'raise-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '选择加注金额');
  panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML = `
    <div class="raise-panel__title">加注至 <span class="raise-panel__amount"></span></div>
    <div class="amount-slider-3d">
      <input class="raise-panel__range amount-slider-3d__range" type="range" aria-label="加注金额">
    </div>
    <div class="raise-panel__quick" aria-label="快捷加注金额">
      <button type="button" data-raise-preset="min">最小</button>
      <button type="button" data-raise-preset="half">半池</button>
      <button type="button" data-raise-preset="pot">满池</button>
      <button type="button" data-raise-preset="max">全下</button>
    </div>
    <div class="raise-panel__actions">
      <button class="raise-panel__confirm" type="button">确认加注</button>
      <button class="raise-panel__cancel" type="button">收手</button>
    </div>
  `;
  host.appendChild(panel);

  const range = panel.querySelector('.raise-panel__range');
  const amount = panel.querySelector('.raise-panel__amount');
  const amountChip = createAmountChip3D(range);
  let limits = { min: 0, max: 0, step: 1, pot: 0 };
  let confirm = null;
  let lastTickAt = 0;

  function clamp(value) {
    const bounded = Math.min(limits.max, Math.max(limits.min, Number(value)));
    if (limits.max <= limits.min) return limits.min;
    return Math.min(limits.max, limits.min + Math.round((bounded - limits.min) / limits.step) * limits.step);
  }

  function setValue(value, roll = true) {
    const next = clamp(value);
    range.value = String(next);
    amount.textContent = `$${next.toLocaleString('en-US')}`;
    amountChip.setValue(next, { roll });
  }

  function isOpen() {
    return panel.classList.contains('is-open');
  }

  function open({ min, max, step, pot, value = min, onConfirm }) {
    limits = { min, max, step: Math.max(1, step), pot };
    confirm = onConfirm;
    range.min = String(min);
    range.max = String(max);
    range.step = String(limits.step);
    setValue(value, false);
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    audio?.play('ui.RaiserOpen');
    onOpenChange?.(true);
  }

  function close({ playSound = false } = {}) {
    const changed = isOpen();
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    confirm = null;
    if (changed && playSound) audio?.play('ui.cancel');
    if (changed) onOpenChange?.(false);
  }

  range.addEventListener('input', () => {
    setValue(range.value);
    const now = performance.now();
    if (now - lastTickAt >= 36) {
      lastTickAt = now;
      audio?.play('ui.sliderTick');
    }
  });
  panel.querySelectorAll('[data-raise-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      audio?.play('ui.presetSelect');
      const values = {
        min: limits.min,
        half: limits.pot / 2,
        pot: limits.pot,
        max: limits.max,
      };
      setValue(values[button.dataset.raisePreset]);
    });
  });
  const confirmBtn = panel.querySelector('.raise-panel__confirm');
  const cancelBtn = panel.querySelector('.raise-panel__cancel');
  confirmBtn.addEventListener('click', () => {
    const selected = Number(range.value);
    const callback = confirm;
    close();
    audio?.play('ui.raiseConfirm');
    callback?.(selected);
  });
  cancelBtn.addEventListener('click', () => close({ playSound: true }));

  // 与视觉原型一致：面板外点击或 Escape 都会收起；点击面板自身不受影响。
  function handleDocumentClick(event) {
    if (!isOpen() || panel.contains(event.target)) return;
    const action = event.target?.closest?.('[data-action="raise"]');
    if (!action) close();
  }

  function handleDocumentKeydown(event) {
    if (event.key === 'Escape') close();
  }

  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleDocumentKeydown);

  function destroy() {
    close();
    document.removeEventListener('click', handleDocumentClick);
    document.removeEventListener('keydown', handleDocumentKeydown);
    amountChip.destroy();
    panel.remove();
  }

  return { panel, open, close, isOpen, destroy };
}
