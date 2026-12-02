/**
 * 画布工具。
 *
 * 为什么不直接用 document.createElement('canvas')：
 *   OffscreenCanvas 不进 DOM、不触发排版，生成几十张牌面时快很多。
 *   但 Safari 老版本没有它，所以这里做一层统一封装。
 *
 * 本文件不引入任何业务概念，只管「弄一块能画的面」。
 */

/**
 * 创建一块离屏画布。
 * @param {number} width
 * @param {number} height
 * @returns {{canvas: any, ctx: any}}
 */
export function createCanvas(width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));

  let canvas;
  if (typeof OffscreenCanvas === 'function') {
    canvas = new OffscreenCanvas(w, h);
  } else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
  } else {
    throw new Error('[texture] 当前环境无法创建画布');
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('[texture] 取不到 2d 上下文');

  return { canvas, ctx };
}

/**
 * 圆角矩形路径。
 * 不用 ctx.roundRect —— 它在部分环境（包括测试用的 stub）不存在。
 */
export function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** 十六进制颜色 → rgba 字符串，用于给主题色加透明度 */
export function withAlpha(hex, alpha) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 颜色混合， t=0 返回 a，t=1 返回 b */
export function mixColor(a, b, t) {
  const pa = parseHex(a);
  const pb = parseHex(b);
  if (!pa || !pb) return a;
  const ch = (i) => Math.round(pa[i] + (pb[i] - pa[i]) * t);
  return `rgb(${ch(0)}, ${ch(1)}, ${ch(2)})`;
}

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
