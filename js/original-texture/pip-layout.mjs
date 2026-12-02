/**
 * 数字牌的花色点位。
 *
 * 坐标系：牌面内区，x ∈ [0,1]（左→右），y ∈ [0,1]（上→下）。
 * `flip: true` 表示这个点要上下倒置 —— 真实扑克牌就是这么印的，
 * 下半部分的花色倒着，这样把牌转 180° 看起来一模一样。
 *
 * 这一点很容易被忽略，但少了它牌面会“不对劲”。
 */

const L = 0.24;
const C = 0.5;
const R = 0.76;

const TOP = 0.10;
const UPPER = 0.265;
const MID_HI = 0.31;
const MID = 0.5;

/** 上半正立、下半倒置的辅助构造 */
const up = (x, y) => ({ x, y, flip: false });
const down = (x, y) => ({ x, y, flip: true });

/** 对称对：同时生成上下两个点 */
const pair = (x, y) => [up(x, y), down(x, 1 - y)];

export const PIP_LAYOUTS = {
  A: [up(C, MID)],

  2: pair(C, TOP),

  3: [...pair(C, TOP), up(C, MID)],

  4: [...pair(L, TOP), ...pair(R, TOP)],

  5: [...pair(L, TOP), ...pair(R, TOP), up(C, MID)],

  6: [...pair(L, TOP), ...pair(R, TOP), up(L, MID), up(R, MID)],

  7: [...pair(L, TOP), ...pair(R, TOP), up(L, MID), up(R, MID), up(C, UPPER)],

  8: [
    ...pair(L, TOP), ...pair(R, TOP),
    up(L, MID), up(R, MID),
    up(C, UPPER), down(C, 1 - UPPER),
  ],

  9: [
    ...pair(L, TOP), ...pair(L, MID_HI),
    ...pair(R, TOP), ...pair(R, MID_HI),
    up(C, MID),
  ],

  10: [
    ...pair(L, TOP), ...pair(L, MID_HI),
    ...pair(R, TOP), ...pair(R, MID_HI),
    up(C, UPPER), down(C, 1 - UPPER),
  ],
};

/** 人像牌不用点位，单独绘制 */
export const COURT_RANKS = ['J', 'Q', 'K'];

export function isCourt(rank) {
  return COURT_RANKS.includes(rank);
}
