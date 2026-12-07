/**
 * 七人德州扑克的米制桌面布局。
 *
 * 丝印和实际 3D 扑克/筹码必须共同引用这里，避免“框在一处、牌在另一处”。
 * 跑道周长按 0.7 个荷官单位 + 7 个玩家单位分配；侧位加宽、转角位收窄，
 * 但七名玩家的权重总和仍严格为 7。
 */

import { CARD, TABLE, profileCardEdgeInsetFor } from './layout.mjs';

const PROFILE_INSET = profileCardEdgeInsetFor('holdem');
const L = TABLE.felt.halfLength;
const R = TABLE.felt.radius;
const PERIMETER = 4 * L + 2 * Math.PI * R;
// 视觉轮廓冻结为当前 0.7 / 0.5，座位分配单独扩大到 1.0。
// 这样桌布上的线完全不动，只让靠荷官的静姐、火哥向两侧让开。
const VISUAL_DEALER_UNITS = .7;
const VISUAL_DEALER_JOIN_UNITS = .5;
const LAYOUT_DEALER_UNITS = 1;
const PLAYER_WEIGHTS = [.75, 1.5, .75, 1, .75, 1.5, .75];
const PLAYER_IDS_CLOCKWISE = [4, 5, 6, 0, 1, 2, 3];
const VISUAL_UNIT = PERIMETER / (VISUAL_DEALER_UNITS + 7);
const UNIT = PERIMETER / (LAYOUT_DEALER_UNITS + 7);
const DEALER_JOIN_HALF_WIDTH = VISUAL_UNIT * VISUAL_DEALER_JOIN_UNITS / 2;

// 每个座位资产区使用牌位周长前方(-1)或后方(+1)的空白扇区。
// 按实际第一人称画面逐座位锁定，不再通过世界坐标或透视公式自动猜测：
// 你/老尹/阿钱/静姐在各自扑克左侧；火哥/先生/大山在扑克右侧。
const BANKROLL_ARC_DIRECTION = [1, 1, 1, 1, -1, -1, -1];

// 恢复原先 10cm 牌区宽度；高度继续沿用与 21 点一致的 1.08 倍标准牌高。
const CARD_REGION = { width: .10, depth: CARD.height * 1.08 };
const BET_REGION = { radius: .052 };
const CARD_CENTER_INSET = .130;
const BANKROLL_ARC_OFFSET = .145;
const SELF_BANKROLL_SHIFT_TOWARD_SEAT_CENTER = .05;
const BANKROLL_CENTER_INSET = .042;
const BANKROLL_HAND_CLEARANCE = .105;
// 两张牌完全分开并额外留 12mm 缝，杜绝侧位牌面共面重叠造成的闪烁。
const HOLE_CARD_STEP = CARD.width + .012;

function wrap(s) {
  return ((s % PERIMETER) + PERIMETER) % PERIMETER;
}

/** 从远端左直边起点出发，沿跑道顺时针取点、切线和内法线。 */
function stadiumAt(distance) {
  let s = wrap(distance);

  if (s <= 2 * L) {
    return frame(-L + s, -R, 1, 0);
  }
  s -= 2 * L;

  if (s <= Math.PI * R) {
    const a = -Math.PI / 2 + s / R;
    return frame(L + R * Math.cos(a), R * Math.sin(a), -Math.sin(a), Math.cos(a));
  }
  s -= Math.PI * R;

  if (s <= 2 * L) {
    return frame(L - s, R, -1, 0);
  }
  s -= 2 * L;

  const a = Math.PI / 2 + s / R;
  return frame(-L + R * Math.cos(a), R * Math.sin(a), -Math.sin(a), Math.cos(a));
}

function frame(x, z, tx, tz) {
  const inwardA = { x: -tz, z: tx };
  const inwardB = { x: tz, z: -tx };
  const inward = Math.hypot(x + inwardA.x, z + inwardA.z) < Math.hypot(x + inwardB.x, z + inwardB.z)
    ? inwardA : inwardB;
  return {
    point: { x, z },
    tangent: { x: tx, z: tz },
    inward,
  };
}

function inset(frameAtEdge, amount) {
  return {
    x: frameAtEdge.point.x + frameAtEdge.inward.x * amount,
    z: frameAtEdge.point.z + frameAtEdge.inward.z * amount,
  };
}

const topCenter = L;
const dealerWidth = UNIT * LAYOUT_DEALER_UNITS;
const visualDealerWidth = VISUAL_UNIT * VISUAL_DEALER_UNITS;
const dealerEnd = topCenter + dealerWidth / 2;
const visualDealerStart = topCenter - visualDealerWidth / 2;
const visualDealerEnd = topCenter + visualDealerWidth / 2;
const offsets = PLAYER_WEIGHTS.map((_, index) =>
  PLAYER_WEIGHTS.slice(0, index).reduce((sum, weight) => sum + weight, 0));

const seats = PLAYER_WEIGHTS.map((weight, order) => {
  const centerDistance = dealerEnd + (offsets[order] + weight / 2) * UNIT;
  const edge = stadiumAt(centerDistance);
  const handCenter = inset(edge, CARD_CENTER_INSET);
  const id = PLAYER_IDS_CLOCKWISE[order];
  // 使用明确座位映射选择牌区旁边的大块空白扇区。
  // 各席筹码沿桌边靠近本席中线；我方额外收 5cm。
  const bankrollArcDirection = BANKROLL_ARC_DIRECTION[id];
  const bankrollOffset = BANKROLL_ARC_OFFSET - (id === 0 ? SELF_BANKROLL_SHIFT_TOWARD_SEAT_CENTER : 0);
  const bankrollDistance = centerDistance + bankrollArcDirection * bankrollOffset;
  const bankrollFrame = stadiumAt(
    bankrollDistance,
  );
  const bankroll = inset(bankrollFrame, BANKROLL_CENTER_INSET);
  // 在筹码对侧沿跑道边取点，按该点的局部切线对齐，所有席位留边一致。
  const profileFrame = stadiumAt(centerDistance - bankrollArcDirection * .15);
  const profile = {
    ...inset(profileFrame, PROFILE_INSET),
    yaw: Math.atan2(-profileFrame.inward.x, -profileFrame.inward.z),
  };
  const bet = inset(edge, .255);
  const yaw = Math.atan2(edge.tangent.z, edge.tangent.x);

  return {
    id,
    order,
    weight,
    edge: edge.point,
    inward: edge.inward,
    tangent: edge.tangent,
    handCenter,
    handStep: {
      x: edge.tangent.x * HOLE_CARD_STEP,
      z: edge.tangent.z * HOLE_CARD_STEP,
    },
    bankroll,
    bankrollTangent: bankrollFrame.tangent,
    bankrollInward: bankrollFrame.inward,
    bankrollDistance,
    bankrollArcDirection,
    profile,
    bet,
    yaw,
  };
}).sort((a, b) => a.id - b.id);

const dealerLeft = stadiumAt(visualDealerStart).point;
const dealerRight = stadiumAt(visualDealerEnd).point;

/**
 * 计算某座位第 slot 摞资产的位置。
 *
 * 每三个槽位组成一列，后续列只沿该座位指定的扑克左侧/右侧继续延伸。
 * 使用 stadiumAt 重新采样桌边而非固定切线直推，转角座位资产很多时也会
 * 贴着跑道形桌边转弯，不会直线冲出绒布或折回覆盖手牌区。
 */
export function holdemBankrollPileAt(seatId, slot) {
  const seat = seats[seatId];
  if (!seat) throw new RangeError(`不存在的德州座位：${seatId}`);
  const safeSlot = Math.max(0, Math.floor(slot));
  const rows = 3;
  const column = Math.floor(safeSlot / rows);
  const row = safeSlot % rows;
  // 筹码直径 39mm，单枚还有最多约 ±1.8mm 的自然偏移；45mm 中心距既紧凑，
  // 极端相向偏移后仍保留约 2.4mm 净空，不会让相邻筹码摞互相穿模。
  const columnSpacing = .045;
  const rowSpacing = .045;
  const stagger = row === 1 ? columnSpacing / 2 : 0;
  const bankrollOffset = BANKROLL_ARC_OFFSET - (seatId === 0 ? SELF_BANKROLL_SHIFT_TOWARD_SEAT_CENTER : 0);
  // 外排靠桌沿，可以更接近座位中线；内两排要给底牌留空。
  const rowOffset = row === 0 ? stagger : Math.max(stagger, BANKROLL_HAND_CLEARANCE - bankrollOffset);
  const distance = seat.bankrollDistance
    + seat.bankrollArcDirection * (column * columnSpacing + rowOffset);
  return inset(stadiumAt(distance), BANKROLL_CENTER_INSET + row * rowSpacing);
}

export const HOLDEM_PHYSICAL = {
  perimeter: PERIMETER,
  unit: UNIT,
  dealerUnits: VISUAL_DEALER_UNITS,
  dealerJoinUnits: VISUAL_DEALER_JOIN_UNITS,
  layoutDealerUnits: LAYOUT_DEALER_UNITS,
  dealerWidth,
  visualDealerWidth,
  dealerJoinWidth: VISUAL_UNIT * VISUAL_DEALER_JOIN_UNITS,
  playerWeights: [...PLAYER_WEIGHTS],
  cardRegion: CARD_REGION,
  betRegion: BET_REGION,
  dealerEdge: {
    left: dealerLeft.x < dealerRight.x ? dealerLeft : dealerRight,
    right: dealerLeft.x < dealerRight.x ? dealerRight : dealerLeft,
  },
  core: {
    halfWidth: .48,
    halfDepth: .15,
    radius: .15,
    dealerJoinHalfWidth: DEALER_JOIN_HALF_WIDTH,
    board: [-2, -1, 0, 1, 2].map((i) => [i * .076, .016]),
    // 公池在庄家区散落；公共区左右仅留给弃牌。
    potArea: [0, -.285],
    discardAreas: [
      [-.365, 0],
      [.365, 0],
    ],
  },
  seats,
};
