/**
 * 程序化牌背。
 *
 * 构图：白边 → 彩底 → 菱格网 → 涡卷四角 → 中央菱形章。
 * 这是传统牌背最常见的结构，程序化能做得很接近真牌。
 *
 * 关键：菱格必须被彩底区域裁切，不能溢到白边上，否则牌背一眼就假。
 */

import { createCanvas, roundRectPath, withAlpha, mixColor } from './canvas.mjs';

/**
 * @param {object} opts
 * @param {'red'|'blue'} opts.variant
 * @param {number} opts.width
 * @param {number} opts.height
 * @param {object} opts.palette
 */
export function drawCardBack({ variant = 'red', width, height, palette }) {
  const { canvas, ctx } = createCanvas(width, height);
  const W = canvas.width;
  const H = canvas.height;

  const base = variant === 'blue' ? '#25406b' : (palette.suitRed ?? '#a8281f');
  const deep = mixColor(base, '#0d0b09', 0.45);
  const light = mixColor(base, palette.card ?? '#f2ece0', 0.28);
  const brass = palette.brass ?? '#b98d4e';
  const paper = palette.card ?? '#f2ece0';

  // 白边
  ctx.fillStyle = paper;
  roundRectPath(ctx, 0, 0, W, H, W * 0.06);
  ctx.fill();

  // 彩底
  const margin = W * 0.07;
  ctx.save();
  roundRectPath(ctx, margin, margin, W - margin * 2, H - margin * 2, W * 0.04);
  ctx.clip();

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, light);
  grad.addColorStop(0.5, base);
  grad.addColorStop(1, deep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  drawLattice(ctx, W, H, paper);
  drawCorners(ctx, W, H, margin, brass);
  drawCenterMedal(ctx, W, H, { paper, brass, deep });

  ctx.restore();

  // 内框金线
  ctx.strokeStyle = withAlpha(brass, 0.75);
  ctx.lineWidth = Math.max(1, W * 0.008);
  roundRectPath(ctx, margin, margin, W - margin * 2, H - margin * 2, W * 0.04);
  ctx.stroke();

  // 外框
  ctx.strokeStyle = withAlpha('#1c1a17', 0.2);
  ctx.lineWidth = Math.max(1, W * 0.006);
  roundRectPath(
    ctx,
    ctx.lineWidth / 2,
    ctx.lineWidth / 2,
    W - ctx.lineWidth,
    H - ctx.lineWidth,
    W * 0.06,
  );
  ctx.stroke();

  return canvas;
}

/** 菱格网：两组 45度 斜线互相交叉 */
function drawLattice(ctx, W, H, paper) {
  const gap = W * 0.075;
  ctx.save();
  ctx.strokeStyle = withAlpha(paper, 0.22);
  ctx.lineWidth = Math.max(1, W * 0.007);

  ctx.beginPath();
  for (let i = -H; i < W + H; i += gap) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i + H, H);
  }
  for (let i = -H; i < W + H; i += gap) {
    ctx.moveTo(i, H);
    ctx.lineTo(i + H, 0);
  }
  ctx.stroke();
  ctx.restore();
}

/** 四角涡卷：四分之一圆弧 + 两个小点，镜像到四个角 */
function drawCorners(ctx, W, H, margin, brass) {
  const size = W * 0.16;

  const one = () => {
    ctx.strokeStyle = withAlpha(brass, 0.85);
    ctx.lineWidth = Math.max(1, W * 0.011);
    ctx.beginPath();
    ctx.arc(size, size, size * 0.72, Math.PI, Math.PI * 1.5);
    ctx.stroke();

    ctx.fillStyle = withAlpha(brass, 0.85);
    ctx.beginPath();
    ctx.arc(size * 0.34, size * 0.34, W * 0.014, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(size * 1.06, size * 0.3, W * 0.009, 0, Math.PI * 2);
    ctx.fill();
  };

  const corners = [
    { x: margin, y: margin, sx: 1, sy: 1 },
    { x: W - margin, y: margin, sx: -1, sy: 1 },
    { x: margin, y: H - margin, sx: 1, sy: -1 },
    { x: W - margin, y: H - margin, sx: -1, sy: -1 },
  ];

  for (const c of corners) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.sx, c.sy);
    one();
    ctx.restore();
  }
}

/** 中央菱形章 */
function drawCenterMedal(ctx, W, H, { paper, brass, deep }) {
  const cx = W / 2;
  const cy = H / 2;
  const rx = W * 0.235;
  const ry = H * 0.20;

  const diamond = (scaleX, scaleY) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry * scaleY);
    ctx.lineTo(cx + rx * scaleX, cy);
    ctx.lineTo(cx, cy + ry * scaleY);
    ctx.lineTo(cx - rx * scaleX, cy);
    ctx.closePath();
  };

  ctx.save();

  diamond(1, 1);
  ctx.fillStyle = withAlpha(deep, 0.9);
  ctx.fill();
  ctx.strokeStyle = withAlpha(brass, 0.9);
  ctx.lineWidth = Math.max(1, W * 0.012);
  ctx.stroke();

  diamond(0.72, 0.72);
  ctx.strokeStyle = withAlpha(paper, 0.55);
  ctx.lineWidth = Math.max(1, W * 0.007);
  ctx.stroke();

  diamond(0.4, 0.4);
  ctx.fillStyle = withAlpha(brass, 0.55);
  ctx.fill();

  ctx.restore();
}
