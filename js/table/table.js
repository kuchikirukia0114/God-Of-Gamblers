/**
 * 牌桌坐标系
 *
 * 【核心思路】固定设计尺寸 + 整体缩放
 *
 * 桌子内部永远是 1200×700 这个坐标系。所有布局数字（牌放哪、
 * 筹码放哪）都直接写死，不用算百分比、不用写响应式。
 *
 * 窗口变化时只改一个 CSS 变量 --scale，整张桌子等比缩放。
 * 好处：
 *   · 手机上不会出现“牌跑到桌外”
 *   · 牌面不会因为屏幕小而变模糊（缩放的是矢量层，图片依旧取原分辨率）
 *   · 换玩法只用换一份坐标表
 */

import { createOriginalRuntime } from '../stage3d/original-runtime.js';

/**
 * 设计尺寸。一切坐标都在这个空间里。
 *
 * 宽 1200 而不是 1280：右侧要给对话区留 300px，
 * 桌子本体稍窄一点，比例反而更接近真牌桌。
 */
export const DESIGN = { w: 1200, h: 700 };

export async function createTable(host, audio, gameId = 'blackjack') {
  const root = document.createElement('div');
  root.className = 'room';

  root.innerHTML = `
    <div class="table">
      <div class="layer layer--print"></div>
      <div class="layer layer--chip"></div>
      <div class="layer layer--card"></div>
      <div class="layer layer--hud"></div>
    </div>
  `;

  host.appendChild(root);

  const table = root.querySelector('.table');
  table.style.setProperty('--design-w', `${DESIGN.w}px`);
  table.style.setProperty('--design-h', `${DESIGN.h}px`);

  const layers = {
    print: root.querySelector('.layer--print'),
    chip: root.querySelector('.layer--chip'),
    card: root.querySelector('.layer--card'),
    hud: root.querySelector('.layer--hud'),
  };

  const stage = await createOriginalRuntime(table, audio, gameId);

  /* ═════ 自适应 ═════ */

  let scale = 1;

  function fit() {
    const aw = root.clientWidth;
    const ah = root.clientHeight;

    // 完整 3D 场景使用 cover：优先填满窗口，不再为了“完整装下 1200×700”
    // 而在超宽屏两侧留下黑柱。超出的部分只会在上下或左右少量裁切。
    scale = Math.max(aw / DESIGN.w, ah / DESIGN.h);

    // cover 在超宽屏会裁掉设计画布的上下边。把裁切量换算回设计坐标，
    // 供底部操作台和顶部状态栏避让，避免画面铺满后 UI 被切掉。
    const visibleW = aw / scale;
    const visibleH = ah / scale;
    const safeX = Math.max(0, (DESIGN.w - visibleW) / 2);
    const safeY = Math.max(0, (DESIGN.h - visibleH) / 2);

    table.style.setProperty('--scale', scale);
    table.style.setProperty('--safe-x', `${safeX}px`);
    table.style.setProperty('--safe-y', `${safeY}px`);

    // CSS transform 不会触发原版 renderer 内部的 ResizeObserver。
    // 主动按 cover 后的实际屏幕尺寸重建 WebGL 绘制缓冲，避免把
    // 1200×700 的旧缓冲直接拉伸到 1900×900 而导致地毯/木纹发糊。
    requestAnimationFrame(() => {
      stage.resize?.();
      stage.requestRender?.(120);
    });
  }

  fit();
  new ResizeObserver(fit).observe(root);

  /* ═════ 对外 ═════ */

  return {
    root,
    table,
    layers,
    stage,

    get scale() {
      return scale;
    },

    /**
     * 屏幕坐标 → 桌面设计坐标。
     * 固定相机的好处：这就是一个除法，不用射线拾取。
     */
    toTable(clientX, clientY) {
      const r = table.getBoundingClientRect();
      return {
        x: (clientX - r.left) / scale,
        y: (clientY - r.top) / scale,
      };
    },

    /** 在丝印层画一个下注圈 */
    addSpot({ x, y, r = 46, label = '' }) {
      const el = document.createElement('div');
      el.className = 'spot';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.width = `${r * 2}px`;
      el.style.height = `${r * 2}px`;
      el.textContent = label;
      layers.print.appendChild(el);
      return el;
    },

    /** 在丝印层画一个牌位虚框 */
    addSlotMark({ x, y, w, h }) {
      const el = document.createElement('div');
      el.className = 'slot-mark';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      layers.print.appendChild(el);
      return el;
    },

    clearLayer(name) {
      layers[name].innerHTML = '';
    },
  };
}
