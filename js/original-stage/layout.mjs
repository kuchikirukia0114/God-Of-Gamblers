/**
 * 舞台尺寸基准 —— 整个 3D 场景的**唯一尺寸定义处**。
 *
 * 两个原则：
 *
 * 1. **真实世界尺度**，1 单位 = 1 米。
 *    牌就是真扑克的 63.5×88.9mm，筹码就是 39mm。
 *    不搞“看着差不多就行”的拍脑数值 —— 一旦尺度失真，
 *    镜头透视、阴影软度、景深全都会跟着假，而且很难调回来。
 *
 * 2. **不引入 three**。
 *    本文件只有数字与纯函数，所以能在 Node 里直接单测
 *    （比如“每个座位的牌位是不是都在绒布范围内”）。
 *
 * 坐标约定：
 *   +X 向右、+Y 向上、+Z 向近（朝玩家）
 *   玩家坐在 +Z 侧，荷官在 -Z 侧
 */

/* ═════ 房间 ═════ */

export const ROOM = {
  /** 包厢就该小。房间一大，吹灯的光就围不住，“只照亮牌桌”的感觉就没了 */
  width: 5.6,
  depth: 5.6,
  height: 2.85,

  /** 下半墙护墙板的高度（真实装修通常 0.9~1.1m） */
  wainscot: 1.06,
  /** 踢脚线 */
  skirting: 0.11,
  /** 黄铜腰线的断面高度 */
  chairRail: 0.035,
};

/* ═════ 地毯 ═════ */

export const CARPET = {
  width: 3.4,
  depth: 2.8,
  corner: 0.18,
  /** 贴地，只抬 4mm，避免与地板 z-fighting */
  y: 0.004,
  /** 内框宽度 */
  border: 0.14,
};

/* ═════ 牌桌 ═════ */

/**
 * 牌桌外形是**跑道形（stadium）**：中间一段直边 + 两头半圆。
 *
 * 这是**德州/斗地主这类玩家互相对坐**玩法的桌型，两边都能坐人。
 * 21 点例外：它是“荷官对所有人”，用真实赌场的半圆（D 字）桌，
 * 见下方 tableShapeFor。两种桌型共用同一个包围盒，
 * 因此丝印贴图、UV 归一化与所有既有座位坐标都不需要改。
 *
 * 外轮廓与绒布轮廓共用同一个 halfLength，
 * 这样四周木沿宽度自动处处相等（= outer.radius - felt.radius）。
 */
export const TABLE = {
  /** 绒布表面高度。真实牌桌 0.75~0.78 */
  height: 0.755,

  /** 外轮廓（含木沿）：1.72 × 1.16 */
  outer: { halfLength: 0.40, radius: 0.58 },
  /** 绒布区：1.72 × 0.92 */
  felt: { halfLength: 0.40, radius: 0.46 },

  /** 木沿（手靠）的几何参数 */
  rail: {
    baseY: 0.738,
    depth: 0.030,
    bevel: 0.008,
  },

  /**
   * 21 点半圆桌的专用木沿。
   *
   * 绒布半宽 0.86m，外沿半宽 0.915m，所以可见木沿约 5.5cm；
   * 原跑道桌是 12cm。厚度与倒角也同步减小，避免形成笨重凸起。
   * 这里不改变绒布尺寸、牌位、镜头或其他玩法的桌型。
   */
  blackjackRail: {
    outer: { halfLength: 0.40, radius: 0.515 },
    baseY: 0.740,
    depth: 0.022,
    bevel: 0.005,
  },

  /** 黄铜镶边：卡在木沿与绒布之间的一道细缝 */
  inlay: { width: 0.009, y: 0.7585 },

  /**
   * 裙板（沿下那圈木头）。
   *
   * 顶面故意比木沿底面高出 3mm，让两者**微量重叠**而不是刚好对齐 ——
   * 严严对齐的两个面在斜视角下会露出一条黑缝，看起来像桌子裂了。
   */
  apron: { baseY: 0.652, depth: 0.089 },


  /** 中柱与底座 */
  pedestal: { radiusTop: 0.11, radiusBottom: 0.15, top: 0.652 },
  base: { radius: 0.36, height: 0.055 },

  /** 21 点桌专用抬升量：加长中柱，底座仍保持贴地。 */
  blackjackLift: 0.08,
};

/** 绒布包围盒（计算丝印贴图与 UV 要用） */
export const FELT_BOUNDS = {
  halfWidth: TABLE.felt.halfLength + TABLE.felt.radius, // 0.86
  halfDepth: TABLE.felt.radius,                          // 0.46
  get width() {
    return this.halfWidth * 2;
  },
  get depth() {
    return this.halfDepth * 2;
  },
};

/**
 * 某一层轮廓（outer / felt）的包围盒半尺寸。
 *
 * 跑道形与 D 字桌共用同一个包围盒，切换桌型时只换轮廓、不换尺寸，
 * 于是牌位、注区、丝印像素映射全部保持原样。
 *
 * @param {{halfLength:number, radius:number}} section
 */
export function sectionBounds(section) {
  return {
    halfWidth: section.halfLength + section.radius,
    halfDepth: section.radius,
  };
}

/**
 * 玩法对应的桌面轮廓。
 *
 * 'semicircle' —— 荷官侧一条平直桌边 + 玩家侧一整条圆弧（真实 21 点桌）
 * 'stadium'    —— 中间直边 + 两头半圆的跑道形长桌
 *
 * @param {string} gameId
 * @returns {'semicircle'|'stadium'}
 */
export function tableShapeFor(gameId) {
  return gameId === 'blackjack' ? 'semicircle' : 'stadium';
}

/** 玩法专用桌面抬升量。 */
export function tableLiftFor(gameId) {
  return gameId === 'blackjack' ? TABLE.blackjackLift : 0;
}

/** 玩法对应的实际桌面高度。 */
export function tableHeightFor(gameId) {
  return TABLE.height + tableLiftFor(gameId);
}

/* ═════ 牌与筹码 ═════ */

export const CARD = {
  /** 国际扑克牌标准：63.5 × 88.9 mm */
  width: 0.0635,
  height: 0.0889,
  /** 真牌约 0.3mm。这里给 0.55mm：太薄的盒体在斜视角下会闪，而且看不出叠牌层数 */
  thickness: 0.00055,
  cornerRadius: 0.0035,
  /** 牌面/牌背贴片与牌体的迷你间距，防 z-fighting */
  skin: 0.00004,
};

export const CHIP = {
  /** 真筹码直径 39mm、厚 3.3mm */
  radius: 0.0195,
  thickness: 0.0033,
  /** 叠牌时每层的实际间趾（略大于厚度，否则看起来像一根满柱） */
  stackStep: 0.0035,
  /** 侧面滚花贴图绕一周重复几次 */
  edgeRepeat: 5,
};

/* ═════ 相机机位 ═════ */

/**
 * 机位预设。
 * target 是看向点，position 是机位。均为世界坐标。
 */
export const VIEWS = {
  /** 默认：玩家坐姿。俯角约 23°，能同时看到桌面与对面的人 */
  player: {
    position: [0, 1.44, 1.58],
    target: [0, 0.79, -0.10],
    fov: 42,
  },
  /** 俯视：看清全桌，斗地主/德州用 */
  top: {
    position: [0, 2.02, 0.42],
    target: [0, 0.755, 0],
    fov: 44,
  },
  /** 特写：推到桌面，看牌面细节与绒毛 */
  closeup: {
    position: [0, 1.02, 0.86],
    target: [0, 0.755, 0.16],
    fov: 34,
  },
  /** 全景：拉出来看整个包厢 */
  room: {
    position: [1.62, 1.78, 2.32],
    target: [0, 0.86, -0.20],
    fov: 48,
  },
};

/** 拖拽环绕的限制。不限制的话玩家一拖就钻到桌子底下去了 */
export const ORBIT = {
  minDistance: 0.70,
  maxDistance: 3.20,
  /** 仅允许 ±28° 水平环绕：保住“我坐在这个位置”的代入感 */
  azimuth: (28 * Math.PI) / 180,
  /**
   * 俯仰硬限制。
   *
   * 注意这是**绝对上下限**，必须宽于所有机位预设 ——
   * 否则切到某个机位后会被默默夹断，镜头到不了设计位置。
   * top 机位的俯角已接近 18°，所以下限取 14°。
   * 上限 78°：再低镜头就贴到桌面上，什么都看不见。
   */
  minPolar: (14 * Math.PI) / 180,
  maxPolar: (78 * Math.PI) / 180,

};

/* ═════ 座位 ═════ */

/** 手牌位从下注圈沿席位法线向桌心缩进，五席使用完全相同的几何关系。 */
const BLACKJACK_CARD_INSET_FROM_BET = 0.12;
/** 手牌从固定锚点沿各席切线叠放，4cm 间距可保留点数并形成适度覆盖。 */
const BLACKJACK_CARD_SPACING = 0.04;

/**
 * 21 点半圆桌的五个玩家区域。
 *
 * 不能直接等分 X 或椭圆参数角：半椭圆各处曲率不同，那样看起来仍像横排。
 * 玩家占用半圆弧中央 88% 的弧长，两肩各留 6% 空白；再在这段有效弧
 * 内按真实弧长均分五席。这样 1、5 号不会贴住桌肩，五个人也更像围坐在
 * 同一张桌前。下注圈从各自区域中心沿椭圆内法线向桌心缩进 17cm。
 */
const BLACKJACK_PLAYER_COUNT = 5;
const BLACKJACK_PLAYER_ARC_MARGIN = 0.06;
const BLACKJACK_BET_INSET = 0.17;

// 牌底留白从绒布边线量起，内收量另加半张牌的高度。
const PROFILE_CARD_LAYOUT = {
  blackjack: { width: .05, height: .075, edgeGap: .025 },
  holdem: { width: .055, height: .082, edgeGap: .04 },
};

export function profileCardLayoutFor(gameId) {
  return gameId === 'blackjack' ? PROFILE_CARD_LAYOUT.blackjack : PROFILE_CARD_LAYOUT.holdem;
}

export function profileCardEdgeInsetFor(gameId) {
  const { height, edgeGap } = profileCardLayoutFor(gameId);
  return height / 2 + edgeGap;
}

const BLACKJACK_PROFILE_INSET = profileCardEdgeInsetFor('blackjack');

/** 玩家侧半椭圆在参数 angle（0=左角，π/2=玩家中央，π=右角）处的点和内法线。 */
function blackjackEdgeAt(angle) {
  const halfWidth = FELT_BOUNDS.halfWidth;
  const halfDepth = FELT_BOUNDS.halfDepth;
  const x = -halfWidth * Math.cos(angle);
  const z = -halfDepth + halfDepth * 2 * Math.sin(angle);
  // 椭圆梯度是外法线；取反并归一化就是指向桌内的法线。
  const nx0 = -x / (halfWidth * halfWidth);
  const nz0 = -(z + halfDepth) / (4 * halfDepth * halfDepth);
  const length = Math.hypot(nx0, nz0);
  return { x, z, inward: { x: nx0 / length, z: nz0 / length } };
}

/**
 * 用高密度采样表把“弧长比例”反查为椭圆参数角。
 * 该表只在模块初始化时计算一次，误差远低于 0.1mm。
 */
const BLACKJACK_ARC_STEPS = 2048;
const blackjackArcLengths = (() => {
  const steps = BLACKJACK_ARC_STEPS;
  const lengths = new Float64Array(steps + 1);
  let previous = blackjackEdgeAt(0);
  for (let i = 1; i <= steps; i += 1) {
    const point = blackjackEdgeAt((Math.PI * i) / steps);
    lengths[i] = lengths[i - 1] + Math.hypot(point.x - previous.x, point.z - previous.z);
    previous = point;
  }
  return lengths;
})();

function blackjackAngleAtArcFraction(fraction, offset = 0) {
  const steps = BLACKJACK_ARC_STEPS;
  const lengths = blackjackArcLengths;
  const total = lengths[steps];
  const target = Math.max(0, Math.min(total, total * fraction + offset));
  let low = 0;
  let high = steps;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (lengths[middle] < target) low = middle;
    else high = middle;
  }
  const span = lengths[high] - lengths[low];
  const mix = span > 0 ? (target - lengths[low]) / span : 0;
  return Math.PI * (low + mix) / steps;
}

/** 五个收拢后的玩家区域中心；桌布丝印和实体筹码共同引用。 */
export const BLACKJACK_PLAYER_REGIONS = Array.from({ length: BLACKJACK_PLAYER_COUNT }, (_, index) => {
  const usableArc = 1 - BLACKJACK_PLAYER_ARC_MARGIN * 2;
  const fraction = BLACKJACK_PLAYER_ARC_MARGIN
    + usableArc * (index + 0.5) / BLACKJACK_PLAYER_COUNT;
  const edge = blackjackEdgeAt(blackjackAngleAtArcFraction(fraction));
  // 右侧沿半椭圆走 15cm，再沿身份牌所在点的法线内收，不沿原座位切线硬推。
  const profileEdge = blackjackEdgeAt(blackjackAngleAtArcFraction(fraction, .15));
  const { x: nx, z: nz } = profileEdge.inward;
  return {
    index,
    profile: {
      x: profileEdge.x + nx * BLACKJACK_PROFILE_INSET,
      z: profileEdge.z + nz * BLACKJACK_PROFILE_INSET,
      yaw: Math.atan2(-nx, -nz),
    },
    edge: [edge.x, edge.z],
    inward: [edge.inward.x, edge.inward.z],
    bet: [
      edge.x + edge.inward.x * BLACKJACK_BET_INSET,
      edge.z + edge.inward.z * BLACKJACK_BET_INSET,
    ],
  };
});

export const BLACKJACK_BET_SPOTS = BLACKJACK_PLAYER_REGIONS.map((region) => [...region.bet]);

/**
 * 座位锚点表。
 *
 * 为什么把这些写成数据而不是散在各处：
 *   发牌动画、丝印下注圈、名牌、气泡投影、拾取热区全部要用同一组坐标。
 *   分散写就会出现“牌落在圈外”这种对不齐。
 *
 * @typedef {object} Seat
 * @property {number} index
 * @property {'player'|'npc'|'dealer'} kind
 * @property {string} label
 * @property {[number,number]} card      第一张牌的落点 [x, z]
 * @property {[number,number]} cardStep  后续每张牌的偏移
 * @property {[number,number]} bet       下注圈中心
 * @property {number} yaw                牌面的朝向（弧度，绕 Y 轴）
 */
export function buildSeats() {
  const seats = BLACKJACK_PLAYER_REGIONS.map((region, i) => {
    const [inwardX, inwardZ] = region.inward;
    // 与席位法线垂直的单位切线；中央席为 +X，左右席严格镜像。
    const tangentX = -inwardZ;
    const tangentZ = inwardX;
    return {
      index: i,
      // 中间那个位子是玩家自己
      kind: i === 2 ? 'player' : 'npc',
      label: i === 2 ? '你' : `座 ${i + 1}`,
      // 所有手牌都在“下注圈 → 桌心”的同一条法线上。
      card: [
        region.bet[0] + inwardX * BLACKJACK_CARD_INSET_FROM_BET,
        region.bet[1] + inwardZ * BLACKJACK_CARD_INSET_FROM_BET,
      ],
      cardStep: [tangentX * BLACKJACK_CARD_SPACING, tangentZ * BLACKJACK_CARD_SPACING],
      bet: [...BLACKJACK_BET_SPOTS[i]],
      // 牌的长轴沿席位法线；取朝玩家的一端，避免牌面相对座位上下颠倒。
      yaw: Math.atan2(-inwardX, -inwardZ),
    };
  });

  seats.push({
    index: seats.length,
    kind: 'dealer',
    label: '庄家',
    // 庄家的牌在自己身前偏内，与筹码盘保持一张牌的间距
    card: [-0.055, -0.200],
    cardStep: [0.0185, 0.0],
    bet: [0, -0.085],
    // 荷官的牌对着自己，所以相对玩家是倒的
    yaw: Math.PI,
  });

  return seats;
}

/** 发牌靶（牌靴）位置。牌从这里飞出去 */
export const SHOE = {
  /** 荷官右手边 */
  position: [0.635, -0.255],
  width: 0.105,
  height: 0.155,
  bodyHeight: 0.072,
  /** 牌飞出的初始高度（相对绒布） */
  exitY: 0.022,
};

/** 弃牌盘 */
export const DISCARD = {
  position: [-0.635, -0.255],
  width: 0.105,
  height: 0.155,
  bodyHeight: 0.030,
};

/** 荷官筹码盘 */
export const CHIP_TRAY = {
  // 贴着荷官侧边缘。它很宽（0.4m），但绒布在 X 方向也长，四角仍在跑道形内
  position: [0, -0.365],
  width: 0.40,
  depth: 0.085,
  height: 0.036,
};

/* ═════ 发牌动画 ═════ */

export const DEAL = {
  /** 从牌堆顶抬起、摆正后再飞出的准备时长（毫秒） */
  pickupDuration: 145,
  /** 单张牌飞行时长（毫秒） */
  flyDuration: 420,
  /** 翻牌时长 */
  flipDuration: 260,
  /** 发一轮时两张牌的间隔 */
  gap: 130,
  /** 弧线最高点（相对绒布）。太高就像抛物，太低像拖地 */
  arcHeight: 0.115,
  /** 飞行中的自旋圈数 */
  spin: 1.5,
};

/* ═════ 校验 ═════ */

/**
 * 点 (x, z) 是否在绒布跑道形内。
 *
 * 跑道形 = 线段 ⊕ 圆，所以判定就是“到中心线段的距离 ≤ 半径”。
 * 单测用这个确保所有牌位/注区不会跑到木沿上。
 *
 * @param {number} x
 * @param {number} z
 * @param {number} [margin] 向内收的安全边距
 */
export function insideFelt(x, z, margin = 0) {
  const { halfLength, radius } = TABLE.felt;
  const dx = Math.max(0, Math.abs(x) - halfLength);
  return Math.hypot(dx, z) <= radius - margin;
}

/** 绒布坐标 → 丝印贴图的像素坐标 */
export function feltToPixel(x, z, canvasWidth, canvasHeight) {
  return {
    px: ((x + FELT_BOUNDS.halfWidth) / FELT_BOUNDS.width) * canvasWidth,
    py: ((z + FELT_BOUNDS.halfDepth) / FELT_BOUNDS.depth) * canvasHeight,
  };
}

/** 绒布坐标 → 三维世界坐标（抬高 lift 米） */
export function onFelt(x, z, lift = 0) {
  return [x, TABLE.height + lift, z];
}
