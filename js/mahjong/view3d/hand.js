/** 四家手牌摆放，只依赖观察快照，不读规则库。单位米、座位本地坐标。 */
import { BOARD, TILE, MAT_SURFACE_Y } from '../layout.js';
import { handTiles } from './hand-row.js';

/** 和牌桌面前置演出的统一时序，供牌桌布局与效果运行时共同使用。 */
export const WIN_TABLE_TIMING = Object.freeze({
  calloutDuration: 1440,
  slamDuration: 200,
  revealDelayAfterSlam: 250,
  handDuration: 240,
  calloutDelayAfterReveal: 180,
  opponentFoldDelayAfterReveal: 320,
  pauseBeforeFold: 320,
  pauseBeforeEffect: 260,
  postCalloutDelay: 260,
});

export function handSlots(player) {
  const { values, hasDrawn } = handTiles(player);
  const laidDown = Boolean(player.laidDown);
  const faceDown = Boolean(player.faceDown) && !laidDown;
  // 自摸演出：摸的那张先甩到手牌右侧摸牌手边，其余牌随后再摊开。
  const slam = laidDown && Boolean(player.tsumoSlam) && hasDrawn;

  /*
   * 左端是固定不动点，不随张数也不随副露变（原因见 hand-row.js 头注）。
   * 所以第 i 张的位置只由 i 决定：摸牌、打牌、碰牌都不会推动已有的牌。
   */
  const left = BOARD.hand.left;

  /*
   * 正常对局时四家手牌都应竖着且牌面朗各自座位外侧，而不是朗桌心。
   * 我方沿本地 +Z 朗外；对手公开牌也遵循相同方向。只有和牌者在结算时
   * 才把整手牌推倒摊开。+90° 保持图案正立，不能额外绕Y翻转。
   */
  const uprightRotation = Math.PI / 2;

  return values.map((t, i) => {
    const isDrawn = hasDrawn && i === values.length - 1;
    const x =
      left + TILE.width / 2 + i * BOARD.hand.step + (isDrawn ? BOARD.hand.tsumoGap : 0);
    if (slam && isDrawn) {
      // 自摸牌：从落点正上方高处直坠，砸在手牌右端外侧稍靠桌心处。
      return {
        key: t.key ? `hand-${t.key}` : `hand-${t.id}`,
        tileId: t.id,
        isDrawn,
        region: 'slam',
        face: t.face,
        x: x + 0.04,
        y: MAT_SURFACE_Y + TILE.depth / 2,
        z: BOARD.hand.forward - TILE.height,
        rx: 0,
        ry: -0.3,
        rz: 0,
        scale: 1,
        durationMs: WIN_TABLE_TIMING.slamDuration,
        delay: WIN_TABLE_TIMING.calloutDuration,
        arc: 0,
        spawn: { x: x + 0.04, y: MAT_SURFACE_Y + 0.35, z: BOARD.hand.forward - TILE.height },
      };
    }
    return {
      key: t.key ? `hand-${t.key}` : `hand-${t.id}`,
      tileId: t.id,
      isDrawn,
      region: 'hand',
      face: t.face,
      x,
      y: MAT_SURFACE_Y + (laidDown || faceDown ? TILE.depth / 2 : TILE.height / 2),
      z: BOARD.hand.forward,
      // 和牌者牌面朝上摊开；其余三家向桌面盖牌，牌面朝下。
      rx: laidDown ? 0 : faceDown ? Math.PI : uprightRotation,
      // 不额外翻转：牌面朗本地 +Z（各席位的桌外方向），文字保持正立。
      ry: 0,
      rz: 0,
      scale: 1,
      // 新和牌流程：先播“和/自摸”出字，再推倒赢家手牌；自摸还要等砸牌落地。
      delay: laidDown && slam
        ? WIN_TABLE_TIMING.calloutDuration + WIN_TABLE_TIMING.revealDelayAfterSlam
        : laidDown
          ? WIN_TABLE_TIMING.calloutDuration
        : faceDown
            ? (player.faceDownDelay ?? 0)
            : 0,
      durationMs: laidDown || faceDown ? WIN_TABLE_TIMING.handDuration : undefined,
    };
  });
}
