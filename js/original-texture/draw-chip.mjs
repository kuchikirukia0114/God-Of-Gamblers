/**
 * 筹码贴图程序化绘制。
 *
 * 素材清单里筹码是「可以不找」的一项，因为程序化效果很好：
 * 筹码本来就是规则几何体 —— 圆、分割块、内环、面额数字。
 *
 * 产出两种贴图：
 *   face  顶面（正圆俯视）
 *   edge  侧面展开图（包到圆柱侧面，必须水平无缝）
 */

import { createCanvas, withAlpha, mixColor } from './canvas.mjs';

/**
 * 标准赌场筹码配色。
 * 这套颜色是国际惯例，玩家不看数字也能凭颜色认面额。
 */
export const CHIP_DENOMINATIONS = [
  { value: 1, color: '#e8e2d4', accent: '#3a332a', name: '白' },
  { value: 5, color: '#a8281f', accent: '#f2ece0', name: '红' },
  { value: 25, color: '#1f5138', accent: '#f2ece0', name: '绿' },
  { value: 100, color: '#1c1a17', accent: '#e6dcc8', name: '黑' },
  { value: 500, color: '#4a2f66', accent: '#f2ece0', name: '紫' },
  { value: 1000, color: '#c8a24e', accent: '#2a2118', name: '黄' },
];

/** 按面额取配色，非标准面额向下归到最接近的一档 */
export function chipStyleOf(value) {
  // 参考真实金币：主体使用更鲜明的铸金色，高光纹饰使用浅香槟金，
  // 避免此前接近橙色塑料筹码的观感。
  if (value === 'D') {
    return { value: 'D', color: '#e0b83f', accent: '#ffe8a3', name: '庄家' };
  }
  let picked = CHIP_DENOMINATIONS[0];
  for (const d of CHIP_DENOMINATIONS) {
    if (value >= d.value) picked = d;
  }
  return picked;
}

/**
 * 筹码顶面。
 * @param {object} opts
 * @param {number} opts.value 面额
 * @param {number} opts.size  贴图边长
 * @param {object} opts.palette
 */
export function drawChipFace({ value, size = 256, palette }) {
  const { canvas, ctx } = createCanvas(size, size);
  const S = canvas.width;
  const c = S / 2;
  const r = S * 0.48;

  const style = chipStyleOf(value);
  const body = style.color;
  const accent = style.accent;
  const edgeDark = mixColor(body, '#0d0b09', 0.4);

  ctx.clearRect(0, 0, S, S);

  // 主体 + 球面光泽
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();

  const shade = ctx.createRadialGradient(c - r * 0.3, c - r * 0.34, r * 0.1, c, c, r);
  shade.addColorStop(0, 'rgba(255,255,255,0.18)');
  shade.addColorStop(0.62, 'rgba(255,255,255,0)');
  shade.addColorStop(1, withAlpha('#0d0b09', 0.28));
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.restore();

  // 周边分割块：赌场筹码最标志性的特征
  const segments = 6;
  ctx.save();
  ctx.translate(c, c);
  ctx.fillStyle = accent;
  for (let i = 0; i < segments; i += 1) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = a0 + (Math.PI * 2) / segments / 2.35;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.985, a0, a1);
    ctx.arc(0, 0, r * 0.74, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 内环
  ctx.save();
  ctx.strokeStyle = withAlpha(accent, 0.85);
  ctx.lineWidth = S * 0.018;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.66, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = withAlpha(palette.brass ?? '#b98d4e', 0.7);
  ctx.lineWidth = S * 0.01;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.57, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 中心圆盘
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r * 0.52, 0, Math.PI * 2);
  ctx.fillStyle = mixColor(body, '#f2ece0', 0.12);
  ctx.fill();
  ctx.restore();

  // 面额
  ctx.save();
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = String(value);
  // D 按钮需要比单字面额更醒目，但仍留出中心圆盘呼吸空间。
  const ratio = value === 'D' ? 0.40 : text.length >= 4 ? 0.23 : text.length === 3 ? 0.28 : 0.34;
  ctx.font = `700 ${S * ratio}px 'Roboto Mono', 'Consolas', ui-monospace, monospace`;
  ctx.fillText(text, c, c);
  ctx.restore();

  // 外沿暗边：筹码叠成一堆时能看出层数
  ctx.save();
  ctx.strokeStyle = withAlpha(edgeDark, 0.85);
  ctx.lineWidth = S * 0.016;
  ctx.beginPath();
  ctx.arc(c, c, r - ctx.lineWidth / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  return canvas;
}

/**
 * 筹码侧面展开图。
 *
 * 关键：水平方向必须无缝 —— 它要包在圆柱侧面，
 * 接缝处对不上会出现一条很明显的竖线。
 * 所以条纹数取整，从 0 开始正好铺满宽度。
 */
export function drawChipEdge({ value, width = 256, height = 64 }) {
  const { canvas, ctx } = createCanvas(width, height);
  const W = canvas.width;
  const H = canvas.height;

  const style = chipStyleOf(value);

  ctx.fillStyle = style.color;
  ctx.fillRect(0, 0, W, H);

  const stripes = 16;
  const stripeW = W / stripes;
  ctx.fillStyle = withAlpha(style.accent, 0.8);
  for (let i = 1; i < stripes; i += 2) {
    ctx.fillRect(i * stripeW, H * 0.18, stripeW * 0.55, H * 0.64);
  }

  // 上下暗边：模拟圆柱上下边缘的阴影
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, withAlpha('#0d0b09', 0.35));
  shade.addColorStop(0.5, 'rgba(0,0,0,0)');
  shade.addColorStop(1, withAlpha('#0d0b09', 0.4));
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  return canvas;
}
