/** 固定物理槽位的四道牌山。公开信息只有槽位和宝牌指示牌。 */
import { BOARD, TILE, MAT_SURFACE_Y } from '../layout.js';
export function wallSlots(wall, seat) {
  return wall
    .filter((t) => Math.floor(t.slot / 34) === seat)
    .map((t) => {
      const stack = Math.floor((t.slot % 34) / 2),
        layer = t.slot % 2 === 0 ? 1 : 0;
      return {
        key: `wall-${t.slot}`,
        region: 'wall',
        face: t.face,
        x: (stack - 8) * BOARD.wall.step + BOARD.wall.pinwheel,
        y: MAT_SURFACE_Y + TILE.depth * (layer + 0.5),
        z: BOARD.wall.forward,
        rx: t.face ? 0 : Math.PI,
        ry: 0,
        scale: 1,
      };
    });
}
