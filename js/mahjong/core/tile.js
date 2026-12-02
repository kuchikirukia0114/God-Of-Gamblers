/**
 * 牌的编码。
 *
 * 一张牌用两个字符表示：「数字 + 花色」。
 *
 *   1m~9m   万子（萬）
 *   1p~9p   筒子（鳥）
 *   1s~9s   索子（索）
 *   1z~7z   字牌：東南西北白發中
 *   0m/0p/0s 赤五（赤ドラ）
 *
 * 为什么赤五用 0 而不是另加一个标记位：
 *   天凤/雀魂的牌谱历史上就是这么写的，跟外部工具对拷方便；
 *   而且一个字符串就能当 Map 的 key，不用自定义相等判断。
 *   代价是算张数时必须先过一道 baseOf()，否则 0m 会被当成第五种五万。
 *
 * 图集（assets/mahjong/tiles/faces.json）用的就是这套编码，
 * 所以牌码可以直接当牌面名用。
 */

/** 花色排序：万 → 筒 → 索 → 字 */
export const SUIT_ORDER = ['m', 'p', 's', 'z'];

/** 字牌只有 7 种，数牌各 9 种 */
const SUIT_RANKS = { m: 9, p: 9, s: 9, z: 7 };

/** 赤五对应的花色 */
export const RED_SUITS = ['m', 'p', 's'];

/**
 * 34 种基本牌型（不含赤五）。
 *
 * 向聴、役种这些计算全部基于这 34 种；
 * 赤五只影响算点和渲染，不影响牌形。
 */
export const TILE_TYPES = SUIT_ORDER.flatMap(
  (suit) => Array.from({ length: SUIT_RANKS[suit] }, (_, i) => `${i + 1}${suit}`),
);

/** 是不是赤五 */
export function isRedFive(code) {
  return code.charCodeAt(0) === 48; // '0'
}

/**
 * 归一成基本牌型：0m → 5m。
 *
 * 凡是「这张牌能不能组成面子」的判断都得先调这个。
 */
export function baseOf(code) {
  return isRedFive(code) ? `5${code[1]}` : code;
}

export function suitOf(code) {
  return code[1];
}

/** 牌的数字。赤五返回 5，不是 0 */
export function rankOf(code) {
  const n = code.charCodeAt(0) - 48;
  return n === 0 ? 5 : n;
}

/**
 * 排序权重。
 *
 * 花色优先，同花色按数字；三张五之中赤五排最前。
 * 赤五放前面是为了让它在手牌里位置固定、一眼能找到，
 * 官方规则并没规定同数牌内部的次序。
 */
export function sortKey(code) {
  return SUIT_ORDER.indexOf(suitOf(code)) * 100
    + rankOf(code) * 10
    + (isRedFive(code) ? 0 : 1);
}

/** 排序。不改入参，返回新数组 */
export function sortTiles(codes) {
  return [...codes].sort((a, b) => sortKey(a) - sortKey(b));
}
