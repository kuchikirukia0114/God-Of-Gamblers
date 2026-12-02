/**
 * 四个花色的矢量路径。
 *
 * 统一约定：每个花色都画在以原点为中心、边长 1 的方框里。
 * 调用方先 translate + scale，再调这里的函数，不用管尺寸。
 *
 * 为什么不用 Unicode 字符 ♣♦♥♠：
 *   不同系统字体里这四个字符的字形、粗细、基线差别很大，
 *   Windows 上甚至可能渲染成彩色 emoji。牌面必须处处一致，所以自己画。
 */

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** 红花色（红桃、方块） */
export function isRed(suit) {
  return suit === 'H' || suit === 'D';
}

/** 把花色路径写进当前上下文（不填不描，由调用方决定） */
function suitPath(ctx, suit) {
  switch (suit) {
    case 'H':
      heartPath(ctx);
      break;
    case 'D':
      diamondPath(ctx);
      break;
    case 'C':
      clubPath(ctx);
      break;
    default:
      spadePath(ctx);
  }
}

/** 画一个花色：居中于 (x,y)，宽高为 size */
export function drawSuit(ctx, suit, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.fillStyle = color;
  suitPath(ctx, suit);
  ctx.fill();
  ctx.restore();
}

/* ═════ 具体形状 ═════ */

/** 红桃：尖朝下 */
function heartPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(0, 0.46);
  ctx.bezierCurveTo(-0.16, 0.28, -0.52, 0.02, -0.52, -0.16);
  ctx.bezierCurveTo(-0.52, -0.38, -0.30, -0.48, -0.14, -0.38);
  ctx.bezierCurveTo(-0.06, -0.33, -0.02, -0.26, 0, -0.20);
  ctx.bezierCurveTo(0.02, -0.26, 0.06, -0.33, 0.14, -0.38);
  ctx.bezierCurveTo(0.30, -0.48, 0.52, -0.38, 0.52, -0.16);
  ctx.bezierCurveTo(0.52, 0.02, 0.16, 0.28, 0, 0.46);
  ctx.closePath();
}

/** 黑桃：红桃翻转 + 梯形花茂 */
function spadePath(ctx) {
  ctx.beginPath();
  // 主体（尖朝上）
  ctx.moveTo(0, -0.48);
  ctx.bezierCurveTo(0.16, -0.30, 0.52, -0.04, 0.52, 0.14);
  ctx.bezierCurveTo(0.52, 0.34, 0.30, 0.42, 0.16, 0.34);
  ctx.bezierCurveTo(0.10, 0.31, 0.06, 0.26, 0.05, 0.22);
  // 花茂：从主体底部向下展开
  ctx.bezierCurveTo(0.07, 0.34, 0.12, 0.44, 0.20, 0.48);
  ctx.lineTo(-0.20, 0.48);
  ctx.bezierCurveTo(-0.12, 0.44, -0.07, 0.34, -0.05, 0.22);
  ctx.bezierCurveTo(-0.06, 0.26, -0.10, 0.31, -0.16, 0.34);
  ctx.bezierCurveTo(-0.30, 0.42, -0.52, 0.34, -0.52, 0.14);
  ctx.bezierCurveTo(-0.52, -0.04, -0.16, -0.30, 0, -0.48);
  ctx.closePath();
}

/** 方块：四边形，边略向内凹一点才像印刷体 */
function diamondPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(0, -0.5);
  ctx.quadraticCurveTo(0.14, -0.18, 0.36, 0);
  ctx.quadraticCurveTo(0.14, 0.18, 0, 0.5);
  ctx.quadraticCurveTo(-0.14, 0.18, -0.36, 0);
  ctx.quadraticCurveTo(-0.14, -0.18, 0, -0.5);
  ctx.closePath();
}

/** 梅花：三圆 + 花茂 */
function clubPath(ctx) {
  const r = 0.20;
  ctx.beginPath();
  ctx.arc(0, -0.22, r, 0, Math.PI * 2);
  ctx.closePath();

  ctx.moveTo(-0.20 + r, 0.08);
  ctx.arc(-0.22, 0.08, r, 0, Math.PI * 2);
  ctx.closePath();

  ctx.moveTo(0.22 + r, 0.08);
  ctx.arc(0.22, 0.08, r, 0, Math.PI * 2);
  ctx.closePath();

  // 花茂
  ctx.moveTo(0.05, 0.10);
  ctx.bezierCurveTo(0.07, 0.30, 0.12, 0.44, 0.20, 0.49);
  ctx.lineTo(-0.20, 0.49);
  ctx.bezierCurveTo(-0.12, 0.44, -0.07, 0.30, -0.05, 0.10);
  ctx.closePath();
}
