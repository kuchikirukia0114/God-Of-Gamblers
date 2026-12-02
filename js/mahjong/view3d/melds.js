/**
 * 副露（吃碰杠）摆在右手边的固定位置，从右端向左一组组排开；
 * 来源牌横置，加杠叠在原横牌上。
 */
import { BOARD, TILE, MAT_SURFACE_Y } from '../layout.js';
import { meldLine } from './hand-row.js';

export function meldSlots(player) {
  /*
   * 右端是固定不动点，不跟着手牌跑（原因见 hand-row.js 头注）。
   * 第一组副露永远落在同一处，后续组向左排，所以又吃又碰也不会把已有的
   * 副露推走，只在左侧长出新的一组。
   */
  let right = BOARD.meld.right;
  const out = [];

  (player.melds ?? []).forEach((meld, mi) => {
    const { kind, line, sidewaysIndex, span } = meldLine(meld);
    let x = right - span;
    let calledX = 0;

    line.forEach((t, i) => {
      const sideways = i === sidewaysIndex || t.stacked;
      const width = sideways ? TILE.height : TILE.width;
      // 加杠那张不占新位置，直接对齐到它要叠上去的那张横牌。
      const cx = t.stacked ? calledX : x + width / 2;
      if (i === sidewaysIndex) calledX = cx;

      out.push({
        key: `meld-${mi}-${t.id}`,
        tileId: t.id,
        region: 'meld',
        // 暗杠首尾两张盖着，不给牌面也翻过来。
        face: kind === 'ankan' && (i === 0 || i === 3) ? null : t.face,
        x: cx,
        y: MAT_SURFACE_Y + TILE.depth / 2 + (t.stacked ? TILE.depth : 0),
        z: BOARD.hand.forward,
        rx: kind === 'ankan' && (i === 0 || i === 3) ? Math.PI : 0,
        ry: sideways ? Math.PI / 2 : 0,
        scale: 1,
      });

      if (!t.stacked) x += width + BOARD.meld.tileGap;
    });

    right -= span + BOARD.meld.groupGap;
  });

  return out;
}
