/**
 * 桌心计分盘要显示的内容与朝向。
 *
 * 纯函数、不碰 three 和 canvas，方便在 Node 里测：
 * 「哪家的字往哪边转」「风位牌落在哪个角」这类方向错误肉眼很难察觉，
 * 每家都要在自己座位上读着是正的。
 *
 * 坐位本地坐标（同 board.js）：+Z 朝这一家外侧，+X 是这一家右手边。
 */

import { SEAT_ANGLES } from '../layout.js';

/** 引擎给的是简体风字，桌心照参考图用日文汉字 */
const WIND_GLYPH = { 东: '東', 南: '南', 西: '西', 北: '北' };

export function windGlyph(text) {
  return String(text ?? '').replace(/[东南西北]/g, (c) => WIND_GLYPH[c]);
}

/**
 * 显示窗两行字。
 *
 * 开局前引擎没有牌山，余牌是 0，显示「余0」会让人以为流局了，
 * 所以待机时换成场次名和占位符。
 */
export function windowLines(state) {
  if (state.phase === 'ready') return { line1: '四人東', line2: '— —' };
  return { line1: windGlyph(state.round), line2: `余${state.remaining}` };
}

/**
 * 把坐位本地的平面坐标转到桌面世界坐标（x, z）。
 *
 * 和 Group.rotation.y = SEAT_ANGLES[seat] 的效果一致，
 * 这样贴图里算出的位置与 3D 里挂在坐位组下的实体能对上。
 */
export function seatToWorld(seat, localX, localZ) {
  const a = SEAT_ANGLES[seat];
  const c = Math.cos(a), s = Math.sin(a);
  return {
    x: localX * c + localZ * s,
    z: -localX * s + localZ * c,
  };
}

/**
 * 在「x 向右、y 向下」的画布里，让文字对着某一家是正的，需要转多少弧度。
 *
 * 画布的下边缘对着自家（+Z），所以自家不转；右家读字时字头朝画面左边，
 * 在 y 向下的画布里那是逆时针 90°，也就是 -SEAT_ANGLES。
 */
export function canvasRotation(seat) {
  return -SEAT_ANGLES[seat];
}

/**
 * 四家点数的位置与朝向（世界 x/z，单位米）。
 *
 * 点数放在自家那条边的中点、显示窗和内盘边缘之间。
 */
export function scorePlacements(state, radius) {
  return state.players.map((p) => ({
    seat: p.id,
    text: String(p.score),
    ...seatToWorld(p.id, 0, radius),
    rotation: canvasRotation(p.id),
  }));
}

/**
 * 四块风位牌。
 *
 * 每家的牌在自己**左手边**那个角（参考图：自家东在左下、右家南在右下），
 * 所以本地坐标是 (-offset, +offset)。红底表示当前场风，不表示行动者；
 * 当前行动者由对应方向的金色框表示。
 */
export function windPlacements(state, offset) {
  const live = state.phase !== 'ready';
  const prevailing = windGlyph(state.round).match(/[東南西北]/)?.[0] ?? '';
  return state.players.map((p) => ({
    seat: p.id,
    glyph: windGlyph(p.wind),
    // active 仅指场风红底；行动框单独使用 state.turn，不能共用这个标记。
    active: live && windGlyph(p.wind) === prevailing,
    local: { x: -offset, z: offset },
    ...seatToWorld(p.id, -offset, offset),
    rotation: canvasRotation(p.id),
  }));
}
