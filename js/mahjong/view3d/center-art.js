/**
 * 桌心的手绘盘面。坐标归一化到 [-1, 1]，轮廓同时供 Canvas 和 3D 底座使用。
 * 四块折角框的轮廓只供实体建模，盘面不再绘制它们的色块、斜面或接缝。
 * 不依赖 three / DOM，绘制函数接收 canvas，便于单独检查布局和颜色。
 */
import { CENTER_PANEL } from '../layout.js';

export const PANEL_INK = Object.freeze({
  outline: '#27252e',
  body: '#57545e',
  well: '#48444e',
  rail: '#77737d',
  railSide: '#706d76',
  screen: '#35404a',
  screenBottom: '#303b44',
  screenFrame: '#686570',
  cyan: '#2fa7b6',
  gold: '#edb34c',
  glowGold: '#ffd21a',
  goldSide: '#99602d',
  wind: '#232b42',
  windGlyph: '#8d929a',
  active: '#bc3039',
  activeGlyph: '#191923',
});

// 桌心的局数/余牌统一用素材里的「深夜食堂」手写体（只打包显示窗用到的字符），
// 缺字时退回项目已有的中文装饰字体。点数是实体挤出字，不走这里。
export const PANEL_FONT = '"Aa Shenye Shitang Panel", "FZFW Zhu", "KaiTi", serif';
export const PANEL_FONT_LOAD = '400 24px "Aa Shenye Shitang Panel"';

/** 旋转的是画布坐标（+Y 向下），用于生成四段结构。 */
export function rotateOutline(points, quarter) {
  const a = quarter * Math.PI / 2;
  const c = Math.cos(a), s = Math.sin(a);
  return points.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}

/**
 * 叶形：左上、右下是大圆角，另两个对角仅收尖，不是四角等圆的按钮。
 * Canvas 与实体共用采样点，避免画的是叶形、几何仍是圆角方块。
 */
const LEAF_ROUND = 0.72;
const LEAF_TIP = 0.035;
function quadraticPoints(from, control, to, steps = 10) {
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps, s = 1 - t;
    return [0, 1].map((axis) => s * s * from[axis]
      + 2 * s * t * control[axis] + t * t * to[axis]);
  });
}

// 从左上弧的左端，经上边、右边走到右下弧底端；也是右上角底座的外轮廓。
const WIND_OUTER_ARC = [
  [-1, -1 + LEAF_ROUND],
  ...quadraticPoints([-1, -1 + LEAF_ROUND], [-1, -1], [-1 + LEAF_ROUND, -1]),
  [1 - LEAF_TIP, -1],
  ...quadraticPoints([1 - LEAF_TIP, -1], [1, -1], [1, -1 + LEAF_TIP], 3),
  [1, 1 - LEAF_ROUND],
  ...quadraticPoints([1, 1 - LEAF_ROUND], [1, 1], [1 - LEAF_ROUND, 1]),
];
export const WIND_OUTLINE = [
  ...WIND_OUTER_ARC,
  [-1 + LEAF_TIP, 1],
  ...quadraticPoints([-1 + LEAF_TIP, 1], [-1, 1], [-1, 1 - LEAF_TIP], 3),
];

const windOffset = CENTER_PANEL.wind.offset / CENTER_PANEL.half;
const socketHalf = 1 - windOffset;
// 把四个风位的承托直接接进同一块底座，不再用缺角 + 四个独立小方块拼接。
const CHASSIS_QUARTER = [
  [-0.53, -0.98], [0.53, -0.98],
  ...WIND_OUTER_ARC.map(([x, y]) => [windOffset + x * socketHalf, -windOffset + y * socketHalf]),
];
export const CHASSIS_OUTLINE = Array.from({ length: 4 }, (_, i) =>
  rotateOutline(CHASSIS_QUARTER, i)).flat();

// 实体框的两端向桌心折回，四块之间留有真实缝隙；不再在底画上描黑接缝。
export const FRAME_SEGMENT = [
  [-0.66, -0.67], [-0.48, -0.85], [0.48, -0.85], [0.66, -0.67],
  [0.52, -0.53], [0.40, -0.68], [-0.40, -0.68], [-0.52, -0.53],
];
export const FRAME_SEGMENTS = Array.from({ length: 4 }, (_, i) => rotateOutline(FRAME_SEGMENT, i));

export function cutCornerOutline(half, cut) {
  return [
    [-half + cut, -half], [half - cut, -half], [half, -half + cut],
    [half, half - cut], [half - cut, half], [-half + cut, half],
    [-half, half - cut], [-half, -half + cut],
  ];
}

// 绘制时使用 200×200 的设计坐标，保证字体大小不落到 1px 以下。
const UNIT = 100;
function beginCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(canvas.width / 200, 0, 0, canvas.height / 200, canvas.width / 2, canvas.height / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return ctx;
}

function polygon(ctx, points, fill, stroke = null, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x * UNIT, y * UNIT);
    else ctx.lineTo(x * UNIT, y * UNIT);
  });
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

/** 固定底画只保留底座与内盘；显示窗、灰框、分数和风位都由实体组件负责。 */
export function drawPanelBackground(canvas) {
  const ctx = beginCanvas(canvas);
  const ink = PANEL_INK;
  // 底座保留深色外沿，不再绘制四边装饰灰细线。
  polygon(ctx, CHASSIS_OUTLINE, ink.body, ink.outline, 2.8);
  polygon(ctx, cutCornerOutline(0.79, 0.25), ink.well, '#35313c', 1.7);
}
