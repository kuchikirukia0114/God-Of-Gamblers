import { createAmountChip3D } from '../amount-chip-3d/amount-chip-3d.js';

/** Blackjack 的 BET 入口按钮与押注弹窗。 */
export function createBlackjackBet(host, audio, onConfirm) {
  const root = document.createElement('section');
  root.className = 'blackjack-bet';
  root.innerHTML = `
    <button class="blackjack-bet__trigger" type="button">
      <span class="blackjack-bet__label">押注</span>
      <span class="blackjack-bet__sub">BET</span>
    </button>
    <div class="blackjack-bet__panel" role="dialog" aria-label="选择押注金额" aria-hidden="true">
      <div class="blackjack-bet__title">押注 <span class="blackjack-bet__amount"></span></div>
      <div class="amount-slider-3d">
        <input class="blackjack-bet__range amount-slider-3d__range" type="range" aria-label="押注金额">
      </div>
      <div class="blackjack-bet__quick">
        <button type="button" data-bet-preset="min">最小</button>
        <button type="button" data-bet-preset="quarter">1/4</button>
        <button type="button" data-bet-preset="half">1/2</button>
        <button type="button" data-bet-preset="max">全下</button>
      </div>
      <div class="blackjack-bet__actions">
        <button class="blackjack-bet__confirm" type="button">确认押注</button>
        <button class="blackjack-bet__cancel" type="button">取消</button>
      </div>
    </div>
  `;
  host.appendChild(root);

  const trigger = root.querySelector('.blackjack-bet__trigger');
  const panel = root.querySelector('.blackjack-bet__panel');
  const range = root.querySelector('.blackjack-bet__range');
  const amount = root.querySelector('.blackjack-bet__amount');
  const amountChip = createAmountChip3D(range);
  let limits = { min: 5, max: 5, step: 5 };
  let lastTickAt = 0;

  function clamp(value) {
    const bounded = Math.min(limits.max, Math.max(limits.min, Number(value)));
    return Math.min(limits.max, limits.min + Math.round((bounded - limits.min) / limits.step) * limits.step);
  }

  function setValue(value) {
    range.value = String(clamp(value));
    amount.textContent = `$${Number(range.value).toLocaleString('en-US')}`;
    amountChip.setValue(range.value);
  }

  function configure({ min, max, step, value }) {
    limits = { min, max, step };
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    setValue(value);
  }

  function open() {
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    trigger.setAttribute('aria-expanded', 'true');
    audio?.play('ui.RaiserOpen');
  }

  function close() {
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    trigger.setAttribute('aria-expanded', 'false');
  }

  function show(on) {
    root.classList.toggle('is-hidden', !on);
    if (!on) close();
  }

  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', open);
  range.addEventListener('input', () => {
    setValue(range.value);
    const now = performance.now();
    if (now - lastTickAt >= 36) {
      lastTickAt = now;
      audio?.play('ui.sliderTick');
    }
  });
  root.querySelectorAll('[data-bet-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      audio?.play('ui.presetSelect');
      const values = {
        min: limits.min,
        quarter: limits.max / 4,
        half: limits.max / 2,
        max: limits.max,
      };
      setValue(values[button.dataset.betPreset]);
    });
  });
  const confirmBtn = root.querySelector('.blackjack-bet__confirm');
  const cancelBtn = root.querySelector('.blackjack-bet__cancel');
  confirmBtn.addEventListener('click', () => {
    const value = Number(range.value);
    close();
    audio?.play('ui.confirm');
    onConfirm(value);
  });
  cancelBtn.addEventListener('click', () => {
    close();
    audio?.play('blackjack.betCancel');
  });

  function destroy() {
    amountChip.destroy();
    root.remove();
  }

  show(false);
  return { root, configure, show, open, close, destroy };
}
