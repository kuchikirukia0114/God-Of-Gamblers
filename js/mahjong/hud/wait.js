import { el } from './dom.js';

/**
 * 待张面板：立直选牌或吃/碰后的强制出牌阶段，悬停合法手牌时显示
 * 打出后听什么牌、可见信息下还剩几张；舍张振听使用红标。
 */
const TILE_DIR = './assets/mahjong/tiles/hud/';

export function createWait(root) {
  const panel = el('section', 'mj-pick');
  const box = el('div', 'mj-pick-box');
  const items = el('div', 'mj-pick-items');
  box.append(items);
  panel.append(box);
  panel.hidden = true;
  root.append(panel);
  return {
    /**
     * waits: [{ face:'9m', count:4 }]，可带 furiten（舍张振听）
     * 或 noYaku（牌型成立但无役，不能和）。
     */
    show(waits) {
      items.replaceChildren();
      for (const w of waits) {
        const item = el('div', 'mj-pick-item');
        const img = el('img');
        img.src = TILE_DIR + w.face + '.png';
        img.alt = w.face;
        // 振听优先提示；其次提示无役；都没有时显示剩余张数。
        const state = w.furiten ? 'furiten' : w.noYaku ? 'noYaku' : 'count';
        const count = el(
          'span',
          `count${state === 'furiten' ? ' is-furiten' : state === 'noYaku' ? ' is-no-yaku' : ''}`,
          state === 'furiten' ? '振听' : state === 'noYaku' ? '无役' : `${w.count}张`,
        );
        item.append(img, count);
        items.append(item);
      }
      panel.hidden = false;
    },
    hide() {
      panel.hidden = true;
    },
    dispose() {
      panel.remove();
    },
  };
}
