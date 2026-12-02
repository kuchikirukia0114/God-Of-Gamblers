/** 牌河：从中央盘向外增长，横牌按实际宽度占位。超过24张时整体等比收紧。 */
import { BOARD, TILE, MAT_SURFACE_Y } from '../layout.js';
export function pondSlots(player) {
  const discards = player.pond.filter((t) => !t.called);
  const rows = Math.max(1, Math.ceil(discards.length / BOARD.pond.perRow));
  const scale = Math.min(1, 4 / rows);
  const gap = BOARD.pond.colStep - TILE.width;
  const inner = BOARD.pond.firstRowForward - TILE.height / 2;
  let x = 0;
  return discards.map((t, i) => {
    const row = Math.floor(i / BOARD.pond.perRow),
      col = i % BOARD.pond.perRow;
    if (!col) x = (-((BOARD.pond.perRow - 1) * BOARD.pond.colStep + TILE.width) / 2) * scale;
    const width = (t.riichi ? TILE.height : TILE.width) * scale;
    const result = {
      key: `pond-${t.id}`,
      tileId: t.id,
      region: 'pond',
      face: t.face,
      x: x + width / 2,
      y: MAT_SURFACE_Y + (TILE.depth * scale) / 2,
      z: inner + (TILE.height * scale) / 2 + row * BOARD.pond.rowStep * scale,
      rx: 0,
      ry: t.riichi ? Math.PI / 2 : 0,
      scale,
    };
    x += width + gap * scale;
    return result;
  });
}
