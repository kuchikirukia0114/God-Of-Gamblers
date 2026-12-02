/**
 * 牌山：造牌、洗牌、发牌。
 *
 * 这一层是纯数据，不知道 three.js 的存在。
 * 好处是可以直接用 node 跑测试，不用开浏览器。
 */

import { TILE_TYPES, RED_SUITS, sortTiles } from './tile.js';

/** 一副牌 136 张：34 种 × 4 */
export const TOTAL_TILES = 136;

/** 牌山一共 68 幢，每家面前 17 幢 */
export const STACKS_PER_SIDE = 17;
export const SIDES = 4;
export const TOTAL_STACKS = STACKS_PER_SIDE * SIDES;

/**
 * 造一副牌。
 *
 * 每种 4 张；万/筒/索的四张五里抽一张换成赤五。
 * 这是日麻「赤ドラ 3 枚」的标配，总数仍然是 136。
 */
export function buildTileSet() {
  const tiles = [];
  for (const type of TILE_TYPES) {
    for (let copy = 0; copy < 4; copy += 1) tiles.push(type);
  }

  for (const suit of RED_SUITS) {
    const i = tiles.indexOf(`5${suit}`);
    if (i < 0) throw new Error(`牌堆里找不到 5${suit}，无法换赤五`);
    tiles[i] = `0${suit}`;
  }

  if (tiles.length !== TOTAL_TILES) {
    throw new Error(`牌数不对：${tiles.length}，应为 ${TOTAL_TILES}`);
  }
  return tiles;
}

/**
 * 可重现的随机数（mulberry32）。
 *
 * 为什么不用 Math.random：静态摆盘要能被自动验收反复比对，
 * 每次刷新都变一副牌的话，截图就没法做回归基准。
 * 同一个 seed 必须永远得到同一副牌。
 */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates。就地洗 */
export function shuffleInPlace(list, rng) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * 摆一局静态牌面出来。
 *
 * 这不是对局流程，只是「假如现在打到了第几循，桌上该是什么样」。
 * P1 只验收摆盘观感，规则引擎是 P3 的事。
 *
 * 发牌顺序直接沿用洗好的序列：
 *   前 52 张 → 四家手牌（每家 13）
 *   接下来 4×discardsPerSeat → 四家牌河
 *   再 1 张      → 自家刚摸上手的那张
 *   剩下的      → 留在牌山里
 *
 * 真实发牌是「每家一次拿两幢、转三圈再拿尾牌」，跟这里不一样。
 * 但牌堆本身是随机的，两种取法得到的分布完全等价，
 * 而前者会把发牌细节提前绑进摆盘代码里，等 P3 真做流程时反而要拆。
 *
 * @param {number} seed              牌序种子
 * @param {number} discardsPerSeat   每家已打出几张
 * @param {number} breakSeat         从哪家的牌山开始取牌
 */
export function dealStaticBoard({
  seed = 20240501,
  discardsPerSeat = 6,
  breakSeat = 1,
} = {}) {
  const deck = shuffleInPlace(buildTileSet(), createRng(seed));

  let cursor = 0;
  const take = (n) => deck.slice(cursor, (cursor += n));

  // 手牌排好序：真人打牌也不会把手牌乱着放
  const hands = Array.from({ length: SIDES }, () => sortTiles(take(13)));

  /*
   * 牌河不排序：它是打出牌的时间序列，
   * 排了反而把「第几循打的什么」这个信息给弄丢了。
   */
  const discards = Array.from({ length: SIDES }, () => take(discardsPerSeat));

  // 自家手上那张摸牌。它让牌山出现一个单张幢，正好验证半幢能不能摆对
  const [tsumo] = take(1);

  const drawn = cursor;
  const rest = deck.slice(cursor);

  /*
   * 牌山取牌顺序。
   *
   * 从 breakSeat 开始，一家一家往下转；同一道牌山内从左到右。
   * 同一幢先拿上层再拿下层——所以取了奇数张时，
   * 前沿那幢会只剩下层孤零零一张。真牌桌上就是这个样子，
   * 所以这里不去把它凑成整幢。
   *
   * 骰子定开门位置是 P3 的事，P1 固定一个开门点就够了。
   */
  const order = [];
  for (let k = 0; k < SIDES; k += 1) {
    const seat = (breakSeat + k) % SIDES;
    for (let i = 0; i < STACKS_PER_SIDE; i += 1) order.push({ seat, index: i });
  }

  // wall[seat][index] = null （整幢已取走）| { lower, upper } ，upper 可为 null
  const wall = Array.from(
    { length: SIDES },
    () => Array.from({ length: STACKS_PER_SIDE }, () => null),
  );

  const fullStacksGone = Math.floor(drawn / 2);
  const halfStack = drawn % 2 === 1;

  let fill = 0;
  for (let p = fullStacksGone; p < order.length; p += 1) {
    const { seat, index } = order[p];
    // 只有前沿那一幢可能缺上层
    const upperGone = halfStack && p === fullStacksGone;
    const lower = rest[fill]; fill += 1;
    let upper = null;
    if (!upperGone) { upper = rest[fill]; fill += 1; }
    wall[seat][index] = { lower, upper };
  }

  if (fill !== rest.length) {
    throw new Error(`牌山摆不平：剩 ${rest.length} 张，只摆下 ${fill} 张`);
  }

  const counts = {
    hands: hands.reduce((n, h) => n + h.length, 0),
    tsumo: 1,
    discards: discards.reduce((n, d) => n + d.length, 0),
    wall: rest.length,
    stacksLeft: order.length - fullStacksGone,
    halfStack,
  };
  counts.total = counts.hands + counts.tsumo + counts.discards + counts.wall;

  /*
   * 一张不能多也不能少。
   *
   * 牌数对不上往往不会报错，只会在桌上悤悤少一张、
   * 或者同一张牌出现五次——那种 bug 靠眼睛看几乎不可能发现。
   */
  if (counts.total !== TOTAL_TILES) {
    throw new Error(
      `牌数对不上：手牌 ${counts.hands} + 摸牌 1 + 牌河 ${counts.discards}`
      + ` + 牌山 ${counts.wall} = ${counts.total}，应为 ${TOTAL_TILES}`,
    );
  }

  return { hands, tsumo, discards, wall, counts, seed, breakSeat };
}
