/**
 * 程序化绘制牌面（图集缺失时的兜底）。
 *
 * 目标不是“以假乱真”，而是“干净、可读、风格不出戏”。
 * 人像牌用花体字母 + 双向镜像布局，而不是硬画一个差劲的国王头像。
 *
 * 所有尺寸都按牌面宽度比例计算，换分辨率不需要改代码。
 */

import { createCanvas, roundRectPath, withAlpha } from './canvas.mjs';
import { drawSuit, isRed } from './suits.mjs';
import { PIP_LAYOUTS, isCourt } from './pip-layout.mjs';
import { createValueNoise, fbm } from './noise.mjs';

/**
 * @param {object} opts
 * @param {string} opts.suit  S/H/D/C，大小王传 'X'
 * @param {string} opts.rank  A~K，大小王传 'JR'/'JB'
 * @param {number} opts.width
 * @param {number} opts.height
 * @param {object} opts.palette 主题色板
 * @param {object} opts.rng     可播种随机（做旧纹理用）
 */
export function drawCardFace({ suit, rank, width, height, palette, rng }) {
  const { canvas, ctx } = createCanvas(width, height);
  const W = canvas.width;
  const H = canvas.height;

  const paper = palette.card ?? '#f2ece0';
  const ink = isRed(suit) ? (palette.suitRed ?? '#a8281f') : (palette.suitBlack ?? '#1c1a17');

  drawPaper(ctx, W, H, paper, palette, rng);

  if (rank === 'JR' || rank === 'JB') {
    drawJoker(ctx, W, H, rank === 'JR' ? (palette.suitRed ?? '#a8281f') : (palette.suitBlack ?? '#1c1a17'), palette);
    drawBorder(ctx, W, H, palette);
    return canvas;
  }

  drawCorners(ctx, W, H, rank, suit, ink);

  if (isCourt(rank)) {
    drawCourt(ctx, W, H, rank, suit, ink, palette);
  } else {
    drawPips(ctx, W, H, rank, suit, ink);
  }

  drawBorder(ctx, W, H, palette);
  return canvas;
}

/* ═════ 背景 ═════ */

/** 纸底：微黄底色 + 一层极淡的噪声，避免大片死白 */
function drawPaper(ctx, W, H, paper, palette, rng) {
  const radius = W * 0.06;

  ctx.save();
  roundRectPath(ctx, 0, 0, W, H, radius);
  ctx.clip();

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  // 纸纹：分形噪声，强度极低，只是为了去掉“纯色塑料感”
  const noise = createValueNoise(rng, 16);
  const step = Math.max(2, Math.round(W / 96));
  ctx.fillStyle = withAlpha(palette.wood ?? '#5a3a24', 0.05);
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      const n = fbm(noise, (x / W) * 12, (y / H) * 12, 3);
      if (n > 0.62) ctx.fillRect(x, y, step, step);
    }
  }

  // 四边微暗，模拟旧牌边缘发黄
  const vignette = ctx.createRadialGradient(W / 2, H / 2, W * 0.2, W / 2, H / 2, W * 0.78);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, withAlpha(palette.wood ?? '#5a3a24', 0.12));
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();
}

/** 外框：一条淡灰边，让牌在绿呢桌上有轮廓 */
function drawBorder(ctx, W, H, palette) {
  const radius = W * 0.06;
  ctx.save();
  ctx.strokeStyle = withAlpha(palette.suitBlack ?? '#1c1a17', 0.18);
  ctx.lineWidth = Math.max(1, W * 0.006);
  roundRectPath(ctx, ctx.lineWidth / 2, ctx.lineWidth / 2, W - ctx.lineWidth, H - ctx.lineWidth, radius);
  ctx.stroke();
  ctx.restore();
}

/* ═════ 角标 ═════ */

/**
 * 四个角的“点数 + 小花色”。
 * 只画左上与右下（右下旋转 180°），这是真实扑克牌的做法，
 * 手牌扇开时只需看左上角就能认牌。
 */
function drawCorners(ctx, W, H, rank, suit, ink) {
  const inset = W * 0.085;
  const fontSize = W * (rank === '10' ? 0.20 : 0.235);

  const draw = () => {
    ctx.fillStyle = ink;
    ctx.font = `700 ${fontSize}px ${NUMBER_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(rank, 0, 0);
    drawSuit(ctx, suit, 0, fontSize * 0.62, W * 0.13, ink);
  };

  ctx.save();
  ctx.translate(inset + W * 0.055, inset + fontSize * 0.82);
  draw();
  ctx.restore();

  ctx.save();
  ctx.translate(W - inset - W * 0.055, H - inset - fontSize * 0.82);
  ctx.rotate(Math.PI);
  draw();
  ctx.restore();
}

/* ═════ 数字牌 ═════ */

function drawPips(ctx, W, H, rank, suit, ink) {
  const layout = PIP_LAYOUTS[rank];
  if (!layout) return;

  // 内区：避开两侧角标
  const x0 = W * 0.20;
  const x1 = W * 0.80;
  const y0 = H * 0.11;
  const y1 = H * 0.89;

  const size = rank === 'A' ? W * 0.34 : W * 0.155;

  for (const pip of layout) {
    const px = x0 + (x1 - x0) * pip.x;
    const py = y0 + (y1 - y0) * pip.y;
    ctx.save();
    ctx.translate(px, py);
    if (pip.flip) ctx.rotate(Math.PI);
    drawSuit(ctx, suit, 0, 0, size, ink);
    ctx.restore();
  }
}

/* ═════ 人像牌 ═════ */

/**
 * J/Q/K。
 *
 * 不硬画人像 —— Canvas 画出来的国王只会很差。
 * 改用“中央花框 + 花体字母 + 上下镜像”，既符合扑克牌的对称传统，
 * 也和复古主题契合。
 */
function drawCourt(ctx, W, H, rank, suit, ink, palette) {
  const boxX = W * 0.17;
  const boxY = H * 0.135;
  const boxW = W - boxX * 2;
  const boxH = H - boxY * 2;

  // 花框
  ctx.save();
  ctx.strokeStyle = withAlpha(ink, 0.55);
  ctx.lineWidth = Math.max(1, W * 0.008);
  roundRectPath(ctx, boxX, boxY, boxW, boxH, W * 0.045);
  ctx.stroke();

  ctx.strokeStyle = withAlpha(palette.brass ?? '#b98d4e', 0.6);
  ctx.lineWidth = Math.max(1, W * 0.004);
  roundRectPath(ctx, boxX + W * 0.022, boxY + W * 0.022, boxW - W * 0.044, boxH - W * 0.044, W * 0.03);
  ctx.stroke();
  ctx.restore();

  // 中线（分隔镜像两半）
  ctx.save();
  ctx.strokeStyle = withAlpha(ink, 0.25);
  ctx.lineWidth = Math.max(1, W * 0.004);
  ctx.beginPath();
  ctx.moveTo(boxX + W * 0.03, H / 2);
  ctx.lineTo(boxX + boxW - W * 0.03, H / 2);
  ctx.stroke();
  ctx.restore();

  // 上下两个镜像的字母 + 花色
  const half = (flip) => {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    if (flip) ctx.rotate(Math.PI);
    ctx.translate(0, -boxH * 0.235);

    ctx.fillStyle = ink;
    ctx.font = `700 ${W * 0.30}px ${TITLE_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rank, 0, 0);

    drawSuit(ctx, suit, 0, boxH * 0.165, W * 0.115, ink);
    ctx.restore();
  };

  half(false);
  half(true);
}

/* ═════ 大小王 ═════ */

function drawJoker(ctx, W, H, ink, palette) {
  ctx.save();
  ctx.strokeStyle = withAlpha(palette.brass ?? '#b98d4e', 0.7);
  ctx.lineWidth = Math.max(1, W * 0.008);
  roundRectPath(ctx, W * 0.13, H * 0.11, W * 0.74, H * 0.78, W * 0.05);
  ctx.stroke();
  ctx.restore();

  // 小丑帽：三个角 + 三个铃铛，比画人脸靠谱得多
  ctx.save();
  ctx.translate(W / 2, H * 0.40);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(-W * 0.24, W * 0.06);
  ctx.quadraticCurveTo(-W * 0.30, -W * 0.20, -W * 0.14, -W * 0.16);
  ctx.quadraticCurveTo(-W * 0.06, -W * 0.34, 0, -W * 0.20);
  ctx.quadraticCurveTo(W * 0.06, -W * 0.34, W * 0.14, -W * 0.16);
  ctx.quadraticCurveTo(W * 0.30, -W * 0.20, W * 0.24, W * 0.06);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = withAlpha(palette.brass ?? '#b98d4e', 0.95);
  for (const bx of [-W * 0.20, 0, W * 0.20]) {
    ctx.beginPath();
    ctx.arc(bx, bx === 0 ? -W * 0.24 : -W * 0.19, W * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = ink;
  ctx.font = `700 ${W * 0.155}px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('JOKER', W / 2, H * 0.68);
  ctx.restore();
}

/* ═════ 字体 ═════ */

// Canvas 不能使用 CSS var()，这里保留与正式界面一致的字体回退链。
const NUMBER_FONT = "'Roboto Mono', 'Consolas', ui-monospace, monospace";
const TITLE_FONT = "'Playfair Display', Georgia, 'Songti SC', serif";
