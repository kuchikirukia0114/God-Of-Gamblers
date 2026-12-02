/** 第三方牌谱编码与现有牌面图集之间的纯数据转换。 */
import { sortKey } from './tile.js';
export const faceOf = (code) => (code && code !== '_' ? code[1] + code[0] : null);
export const codeOf = (face) => face[1] + face[0];
export const baseCode = (code) => code.slice(0, 2).replace('0', '5');
export const sortPhysical = (tiles) =>
  [...tiles].sort((a, b) => sortKey(a.face) - sortKey(b.face) || a.id.localeCompare(b.id));
export function parseMeld(code) {
  const tokens = [...code.slice(1).matchAll(/(\d)([+=-]?)/g)];
  const tiles = tokens.map((m) => ({ face: m[1] + code[0], called: Boolean(m[2]) }));
  const direction = code.match(/[+=-]/)?.[0] ?? null;
  const ranks = tiles.map((t) => (t.face[0] === '0' ? '5' : t.face[0]));
  const kind =
    tiles.length === 4 ? (direction ? 'kan' : 'ankan') : new Set(ranks).size === 1 ? 'pon' : 'chi';
  return { code, kind, direction, tiles, added: tiles.length === 4 && /[+=-]\d$/.test(code) };
}
export function concealedCodes(shoupai) {
  const out = [];
  for (const suit of ['m', 'p', 's', 'z']) {
    const b = shoupai._bingpai[suit];
    for (let rank = 1; rank < b.length; rank++) {
      const red = rank === 5 && suit !== 'z' ? b[0] : 0;
      for (let n = 0; n < b[rank]; n++) out.push(suit + (n < red ? 0 : rank));
    }
  }
  return out;
}
