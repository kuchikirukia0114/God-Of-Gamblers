import { el, faceName } from './dom.js';

/** 左上局况面板：宝牌指示牌 + 供托/本场点棒。设计源：html示例/麻将HUD设计.html */
const TILE_DIR = './assets/mahjong/tiles/hud/';
const SLOTS = 5;
// 百点棒：两列八个黑点（静态SVG，无用户输入）
const H_DOTS =
  '<svg viewBox="0 0 9 28" aria-hidden="true"><g fill="#1a1a1a">' +
  '<circle cx="3.1" cy="6" r="1.05"/><circle cx="5.9" cy="6" r="1.05"/>' +
  '<circle cx="3.1" cy="11.4" r="1.05"/><circle cx="5.9" cy="11.4" r="1.05"/>' +
  '<circle cx="3.1" cy="16.8" r="1.05"/><circle cx="5.9" cy="16.8" r="1.05"/>' +
  '<circle cx="3.1" cy="22.2" r="1.05"/><circle cx="5.9" cy="22.2" r="1.05"/>' +
  '</g></svg>';

export function createInfo(root) {
  const panel = el('section', 'mj-info');
  const dora = el('div', 'dora');
  const sticks = el('div', 'sticks');
  panel.append(dora, sticks);
  const imgs = [];
  const slots = [];
  for (let i = 0; i < SLOTS; i++) {
    const slot = el('span', 'slot');
    const img = el('img', 'tile');
    imgs.push(img);
    slots.push(slot);
    slot.append(img);
    dora.append(slot);
  }
  const counts = {};
  for (const [key, kind, svg] of [
    ['sticks', 'k1', ''],
    ['honba', 'h1', H_DOTS],
  ]) {
    const group = el('div', 'stick-group');
    const stick = el('span', `stick ${kind}`);
    if (svg) stick.innerHTML = svg;
    const label = el('span', 'stick-label');
    counts[key] = el('span', 'n', '0');
    label.append(el('span', 'x', '×'), counts[key]);
    group.append(stick, label);
    sticks.append(group);
  }
  root.append(panel);
  return {
    update(state) {
      panel.hidden = state.phase === 'ready';
      imgs.forEach((img, i) => {
        const face = state.dora[i];
        img.src = TILE_DIR + (face ?? 'back') + '.png';
        img.alt = face ? faceName(face) : '未翻开';
        slots[i].classList.toggle('is-dora', Boolean(face));
      });
      counts.sticks.textContent = state.sticks;
      counts.honba.textContent = state.honba;
    },
    dispose() {
      panel.remove();
    },
  };
}
