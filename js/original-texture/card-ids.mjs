/**
 * 牌的 id 与解析。
 *
 * id 格式：花色字母 + 点数，如 SA、H10、DQ。
 * 大小王特例：JR（大王/红）、JB（小王/黑）。
 *
 * 这套命名必须与 `assets/cards/3d-atlas/card-atlas.json` 的 frames 键完全一致，
 * 否则图集查不到就会静默降级到程序化绘制，很难发现。
 */

import { SUITS, RANKS } from './suits.mjs';

export const JOKER_RED = 'JR';
export const JOKER_BLACK = 'JB';

/** 全部 54 张牌的 id，顺序与图集烘焙时一致 */
export function allCardIds() {
  const ids = [];
  for (const s of SUITS) {
    for (const r of RANKS) ids.push(`${s}${r}`);
  }
  ids.push(JOKER_RED, JOKER_BLACK);
  return ids;
}

/**
 * 解析 id。
 * @returns {{suit:string, rank:string, joker:boolean}}
 */
export function parseCardId(id) {
  if (id === JOKER_RED) return { suit: 'X', rank: JOKER_RED, joker: true };
  if (id === JOKER_BLACK) return { suit: 'X', rank: JOKER_BLACK, joker: true };

  const suit = id.slice(0, 1);
  const rank = id.slice(1);

  if (!SUITS.includes(suit) || !RANKS.includes(rank)) {
    throw new Error(`[texture] 非法牌 id "${id}"，例：SA / H10 / DQ / JR / JB`);
  }
  return { suit, rank, joker: false };
}

/** 中文名，调试面板与日志用 */
export function cardLabel(id) {
  if (id === JOKER_RED) return '大王';
  if (id === JOKER_BLACK) return '小王';
  const { suit, rank } = parseCardId(id);
  const names = { S: '♠', H: '♥', D: '♦', C: '♣' };
  return `${names[suit]}${rank}`;
}
