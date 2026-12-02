/**
 * 牌桌丝印（桌布上那层白色印刷图案）。
 *
 * 为什么单独一层而不是合进绒布贴图：
 *   绒布的布纹要按**物理尺度平铺**（一张 1024 贴图代表 ≈ 0.4m），
 *   而丝印是**整张铺满牌桌**。两者 UV 尺度不同，无法共用一张图。
 *   所以丝印做成一层透明贴纸（decal），叠在绒布上面。
 *
 * 为什么不放在 texture 模块：
 *   丝印的坐标完全由牌桌布局决定（座位在哪、注区在哪），
 *   这是 stage3d 的知识。放到 texture 去会造成两边都得维护一份坐标表。
 *
 * 本文件只用 Canvas 2D，不引入 three。
 */

import { BLACKJACK_BET_SPOTS, FELT_BOUNDS, feltToPixel } from './layout.mjs';
import { HOLDEM_PHYSICAL } from './holdem-layout.mjs';

/**
 * 画一张丝印贴图。
 *
 * @param {object} opts
 * @param {object} opts.palette 主题色板
 * @param {number} [opts.width] 画布宽度（高度按牌桌比例自动算）
 * @returns {HTMLCanvasElement|OffscreenCanvas}
 */
export function drawFeltPrint({ gameId = 'blackjack', palette, width = 2048 }) {
  const W = Math.round(width);
  const H = Math.round((width * FELT_BOUNDS.depth) / FELT_BOUNDS.width);

  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // 关键：背景必须透明，只画线条与文字
  ctx.clearRect(0, 0, W, H);

  // 一米对应多少像素 —— 所有线宽都按物理尺寸算，
  // 这样换贴图分辨率时线粗不会变
  const PPM = W / FELT_BOUNDS.width;
  const mm = (v) => (v / 1000) * PPM;

  const brass = palette.brass ?? '#b98d4e';
  const ink = palette.card ?? '#f2ece0';

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (gameId === 'holdem') {
    drawHoldemPrint(ctx, { W, H, mm, ink });
    return canvas;
  }

  /* ═════ 21 点弧形规则牌区（仅白色轮廓，不含文字） ═════ */

  drawBlackjackArcSign(ctx, { W, H, mm, ink });

  /* ═════ 下注圈 ═════ */

  for (const [index, bet] of BLACKJACK_BET_SPOTS.entries()) {
    const [x, z] = bet;
    const { px, py } = feltToPixel(x, z, W, H);
    const r = 0.035 * PPM;

    // 外圈
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.strokeStyle = withAlpha(ink, 0.40);
    ctx.lineWidth = mm(2.6);
    ctx.stroke();

    // 内圈（两道线比一道贵气，真牌桌也都是双线）
    ctx.beginPath();
    ctx.arc(px, py, r - mm(4.5), 0, Math.PI * 2);
    ctx.strokeStyle = withAlpha(brass, 0.34);
    ctx.lineWidth = mm(1.2);
    ctx.stroke();

    // 座位号
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = withAlpha(ink, 0.30);
    ctx.font = `600 ${Math.round(mm(15))}px ui-serif, Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(index + 1), 0, mm(0.5));
    ctx.restore();
  }

  /* ═════ 发牌靶 / 弃牌区字样 ═════ */

  label(ctx, '发　牌', 0.635, -0.155, { W, H, mm, ink });
  label(ctx, '弃　牌', -0.635, -0.155, { W, H, mm, ink });

  return canvas;
}

/** 七人德州丝印：与实际 3D 扑克和筹码共用同一份米制布局。 */
function drawHoldemPrint(ctx, { W, H, mm, ink }) {
  const { core, dealerEdge } = HOLDEM_PHYSICAL;
  const toPx = (point) => feltToPixel(point.x, point.z, W, H);

  // 单一连续轮廓：荷官桌边占 0.7 个玩家区，向内收至 0.5 个玩家区后
  // 直接落在公共区胶囊的两个上方切点，避免额外折点和内凹。
  const outerLeft = toPx(dealerEdge.left);
  const outerRight = toPx(dealerEdge.right);
  const leftJoin = feltToPixel(-core.dealerJoinHalfWidth, -core.halfDepth, W, H);
  const rightJoin = feltToPixel(core.dealerJoinHalfWidth, -core.halfDepth, W, H);
  const topTangentX = core.halfWidth - core.radius;
  const leftTop = feltToPixel(-topTangentX, -core.halfDepth, W, H);
  const rightTop = feltToPixel(topTangentX, -core.halfDepth, W, H);
  const rightEdge = feltToPixel(core.halfWidth, 0, W, H);
  const rightBottom = feltToPixel(core.halfWidth - core.radius, core.halfDepth, W, H);
  const leftBottom = feltToPixel(-core.halfWidth + core.radius, core.halfDepth, W, H);
  const leftEdge = feltToPixel(-core.halfWidth, 0, W, H);

  ctx.beginPath();
  ctx.moveTo(outerLeft.px, outerLeft.py);
  ctx.lineTo(outerRight.px, outerRight.py);
  ctx.lineTo(rightJoin.px, rightJoin.py);
  ctx.lineTo(rightTop.px, rightTop.py);
  ctx.quadraticCurveTo(rightEdge.px, rightTop.py, rightEdge.px, rightEdge.py);
  ctx.quadraticCurveTo(rightEdge.px, rightBottom.py, rightBottom.px, rightBottom.py);
  ctx.lineTo(leftBottom.px, leftBottom.py);
  ctx.quadraticCurveTo(leftEdge.px, leftBottom.py, leftEdge.px, leftEdge.py);
  ctx.quadraticCurveTo(leftEdge.px, leftTop.py, leftTop.px, leftTop.py);
  ctx.lineTo(leftJoin.px, leftJoin.py);
  ctx.closePath();
  // 复合区域仅保留普通浅色轮廓。
  ctx.strokeStyle = withAlpha(ink, .46);
  ctx.lineWidth = mm(2.2);
  ctx.stroke();
}

/* ═════ 子图元 ═════ */

/**
 * 21 点桌中央的等宽弧形牌区。
 *
 * 几何基于 html示例/21点白色弧形区域.html，并针对 3D 视角微调：
 *   · 参考桌面边界为 x=80..920、y=58..478；
 *   · 内弧半径增至 280、跨度延长为 126°；
 *   · 靠近玩家的外弧半径为 290、跨度保持 136°；
 *   · 内外弧中央间距由约 40px 收窄到约 25px；
 *   · 整块图形已向荷官侧内移 90px；
 *   · 两端直接以短直线闭合，没有文字、折角或额外装饰线。
 *
 * 参考页和 3D 丝印的宽高比略有不同，因此分别映射 X/Y：圆弧在桌面
 * 物理坐标中会成为极轻微的椭圆弧。这正是把参考稿等比铺进 1.72×0.92m
 * 绒布包围盒后的结果，位置和两侧留白会与参考页保持一致。
 */
function drawBlackjackArcSign(ctx, { W, H, mm, ink }) {
  const TABLE_LEFT = 80;
  const TABLE_TOP = 58;
  const TABLE_WIDTH = 840;
  const TABLE_DEPTH = 420;
  const INSET_Y = 90;

  const px = (x) => ((x - TABLE_LEFT) / TABLE_WIDTH) * W;
  const py = (y) => ((y - INSET_Y - TABLE_TOP) / TABLE_DEPTH) * H;
  const rx = (r) => (r / TABLE_WIDTH) * W;
  const ry = (r) => (r / TABLE_DEPTH) * H;

  // 内弧圆心沿用参考稿。外弧相对内弧下移 15px；内弧半径增至 280，
  // 使两弧中央间距缩到约 25px，同时保留玩家侧外弧更强的曲率。
  const cx = px(500);
  const innerCy = py(110);
  const outerCy = py(125);
  const outerRadius = 290;
  const innerRadius = 280;

  // Canvas 的 Y 轴向下。外弧从左到右逆时针经过下方；
  // 内弧从右到左顺时针经过下方，最终由 closePath 直接封住左端。
  const outerLeftAngle = (158 * Math.PI) / 180;
  const outerRightAngle = (22 * Math.PI) / 180;
  const innerRightAngle = (27 * Math.PI) / 180;
  const innerLeftAngle = (153 * Math.PI) / 180;

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, outerCy, rx(outerRadius), ry(outerRadius), 0,
    outerLeftAngle, outerRightAngle, true);
  ctx.lineTo(
    cx + rx(innerRadius) * Math.cos(innerRightAngle),
    innerCy + ry(innerRadius) * Math.sin(innerRightAngle),
  );
  ctx.ellipse(cx, innerCy, rx(innerRadius), ry(innerRadius), 0,
    innerRightAngle, innerLeftAngle, false);
  ctx.closePath();
  // 与下注筹码圈完全相同的白线强度，避免弧区抢过牌和筹码。
  ctx.strokeStyle = withAlpha(ink, 0.40);
  ctx.lineWidth = mm(2.6);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // 文字沿弧形区域的中线排列；不是水平文字，也不是整句统一旋转。
  // 长句使用可用弧长与区域高度共同限制字号，尽可能铺满区域但不压线。
  drawTextOnEllipse(ctx, 'PAYS 2 TO 1 ✦ INSURANCE ✦ PAYS 2 TO 1', {
    cx,
    cy: (innerCy + outerCy) / 2,
    radiusX: rx((outerRadius + innerRadius) / 2),
    radiusY: ry((outerRadius + innerRadius) / 2),
    fontFamily: '"Garamond Bold", Georgia, serif',
    maxFontSize: mm(23),
    maxArcAngle: (120 * Math.PI) / 180,
    color: withAlpha(ink, 0.48),
    tracking: mm(0.3),
  });
  ctx.restore();
}

/**
 * 将一行文字逐字排在椭圆下半部，并以底部中心为文字中心。
 * Canvas 没有原生 textPath，因此根据每个字符的实际宽度换算弧长，
 * 再让字符按当前位置的椭圆切线旋转。
 */
function drawTextOnEllipse(ctx, text, {
  cx, cy, radiusX, radiusY, fontFamily, maxFontSize, maxArcAngle, color, tracking = 0,
}) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = [...text];
  // 计算允许文字占用的中心弧长，再将字号从上限逐步缩小至整句刚好放下。
  const arcLength = ellipseArcLength(radiusX, radiusY,
    Math.PI / 2 + maxArcAngle / 2,
    Math.PI / 2 - maxArcAngle / 2);
  let fontSize = maxFontSize;
  let widths;
  let totalLength;
  do {
    ctx.font = `700 ${Math.round(fontSize)}px ${fontFamily}`;
    widths = chars.map((char) => ctx.measureText(char).width + tracking);
    totalLength = widths.reduce((sum, width) => sum + width, 0) - tracking;
    if (totalLength <= arcLength * 0.96) break;
    fontSize -= 0.5;
  } while (fontSize > 8);

  // 从左向右经过椭圆底部：参数角从大到小。
  // 用数值步进按实际弧长定位，避免椭圆上直接用“宽度 / 半径”导致字距不均。
  const speedAt = (angle) => Math.hypot(
    radiusX * Math.sin(angle),
    radiusY * Math.cos(angle),
  );
  const advance = (angle, distance) => {
    let moved = 0;
    let current = angle;
    const step = 0.0015;
    while (moved < distance) {
      moved += speedAt(current) * step;
      current -= step;
    }
    return current;
  };

  // 先从底部中心反向走半个文本长度，得到左侧起点。
  let leftAngle = Math.PI / 2;
  let moved = 0;
  const step = 0.0015;
  while (moved < totalLength / 2) {
    moved += speedAt(leftAngle) * step;
    leftAngle += step;
  }

  let angle = leftAngle;
  for (let i = 0; i < chars.length; i += 1) {
    angle = advance(angle, widths[i] / 2);
    const x = cx + radiusX * Math.cos(angle);
    const y = cy + radiusY * Math.sin(angle);
    // 文字行进方向是参数角递减，对应切向量 (rx·sinθ, -ry·cosθ)。
    const rotation = Math.atan2(-radiusY * Math.cos(angle), radiusX * Math.sin(angle));

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();

    angle = advance(angle, widths[i] / 2);
  }
  ctx.restore();
}

/** 用数值积分计算椭圆上一段弧长。 */
function ellipseArcLength(radiusX, radiusY, startAngle, endAngle) {
  const steps = 320;
  const span = Math.abs(startAngle - endAngle);
  const step = span / steps;
  let length = 0;
  for (let i = 0; i < steps; i += 1) {
    const angle = Math.min(startAngle, endAngle) + (i + 0.5) * step;
    length += Math.hypot(
      radiusX * Math.sin(angle),
      radiusY * Math.cos(angle),
    ) * step;
  }
  return length;
}

/** 小字样（发牌区 / 弃牌区） */
function label(ctx, str, x, z, { W, H, mm, ink }) {
  const { px, py } = feltToPixel(x, z, W, H);
  ctx.save();
  ctx.translate(px, py);
  // 荷官侧的字对着荷官，所以相对玩家是倒的
  ctx.rotate(Math.PI);
  ctx.fillStyle = withAlpha(ink, 0.16);
  ctx.font = `600 ${Math.round(mm(11))}px ui-serif, Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, 0, 0);
  ctx.restore();
}

/* ═════ 工具 ═════ */

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function withAlpha(hex, alpha) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 丝印贴图的建议尺寸（按画质分档） */
export function printSizeFor(tier) {
  if (tier === 'low') return 1024;
  if (tier === 'medium') return 1536;
  return 2048;
}

/** 丝印层仅抬离绒布 0.1mm。扑克底面约在 0.755m 以上，能够稳定遮挡丝印。 */
export const PRINT_LIFT = 0.0001;
