/**
 * 发牌与牌山的纯数据测试。
 *
 * 为什么值得单独测：牌数错了几乎看不出来。
 * 桌上少一张、或者同一种牌出现五次，靠眼睛扫截图是发现不了的，
 * 但到了规则引擎那一步会变成奇怪的向聴结果。
 *
 * 跑：node tests/mahjong-deal-test.mjs
 */

import assert from 'node:assert/strict';

import {
  TILE_TYPES, baseOf, isRedFive, sortTiles, sortKey,
} from '../js/mahjong/core/tile.js';
import {
  dealStaticBoard, buildTileSet, TOTAL_TILES, TOTAL_STACKS, STACKS_PER_SIDE,
} from '../js/mahjong/core/wall.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`✓ ${name}`);
}

/** 把一局里所有牌收集起来，不管它在手里、河里还是山里 */
function collectAll(board) {
  const all = [...board.hands.flat(), board.tsumo, ...board.discards.flat()];
  for (const stack of board.wall.flat()) {
    if (!stack) continue;
    all.push(stack.lower);
    if (stack.upper) all.push(stack.upper);
  }
  return all;
}

test('34 种基本牌型', () => {
  assert.equal(TILE_TYPES.length, 34);
  assert.equal(TILE_TYPES[0], '1m');
  assert.equal(TILE_TYPES[33], '7z');
  assert.equal(new Set(TILE_TYPES).size, 34);
});

test('一副牌 136 张、赤五 3 张', () => {
  const deck = buildTileSet();
  assert.equal(deck.length, TOTAL_TILES);
  assert.deepEqual(deck.filter(isRedFive).sort(), ['0m', '0p', '0s']);

  // 归一后每种必须正好 4 张——赤五不能把五万吃成 3 张
  const count = new Map();
  for (const code of deck) {
    const key = baseOf(code);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  assert.equal(count.size, 34);
  for (const [key, n] of count) {
    assert.equal(n, 4, `${key} 有 ${n} 张`);
  }
});

test('摆盘后牌数仍是 136，且每种仍是 4 张', () => {
  const board = dealStaticBoard({});
  assert.equal(board.counts.total, TOTAL_TILES);

  const all = collectAll(board);
  assert.equal(all.length, TOTAL_TILES);

  const count = new Map();
  for (const code of all) {
    const key = baseOf(code);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  assert.equal(count.size, 34);
  for (const [key, n] of count) {
    assert.equal(n, 4, `${key} 有 ${n} 张`);
  }
  assert.deepEqual(all.filter(isRedFive).sort(), ['0m', '0p', '0s']);
});

test('四家各 13 张手牌且已排序', () => {
  const board = dealStaticBoard({});
  assert.equal(board.hands.length, 4);
  for (const hand of board.hands) {
    assert.equal(hand.length, 13);
    assert.deepEqual(hand, sortTiles(hand));
  }
});

test('赤五排在同数牌最前', () => {
  assert.ok(sortKey('0m') < sortKey('5m'));
  assert.deepEqual(sortTiles(['5m', '0m', '4m']), ['4m', '0m', '5m']);
});

test('摸了奇数张时前沿只剩下层一张', () => {
  const board = dealStaticBoard({});
  // 手牌 52 + 牌河 24 + 摸牌 1 = 77，奇数
  assert.equal(board.counts.halfStack, true);

  const half = board.wall.flat().filter((s) => s && s.upper === null);
  assert.equal(half.length, 1, '只允许前沿那一幢是半幢');
});

test('牌山幢数对得上取走的牌', () => {
  const board = dealStaticBoard({});
  const left = board.wall.flat().filter(Boolean);
  assert.equal(left.length, board.counts.stacksLeft);

  // 剩下的牌 = 整幢×2 减掉半幢那一张
  const expect = left.length * 2 - (board.counts.halfStack ? 1 : 0);
  assert.equal(board.counts.wall, expect);
  assert.ok(left.length <= TOTAL_STACKS);
});

test('同一道牌山最多 17 幢，且取牌是连续的', () => {
  const board = dealStaticBoard({});
  for (const side of board.wall) {
    assert.equal(side.length, STACKS_PER_SIDE);
  }

  /*
   * 牌山是一幢一幢按顺序消耗的，不会东一幢西一幢地穿洞。
   * 把取牌顺序展平后，已取走的必须全在前面、剩下的全在后面。
   */
  const order = [];
  for (let k = 0; k < 4; k += 1) {
    const seat = (board.breakSeat + k) % 4;
    for (let i = 0; i < STACKS_PER_SIDE; i += 1) order.push(board.wall[seat][i]);
  }
  const firstLeft = order.findIndex(Boolean);
  assert.ok(firstLeft >= 0);
  assert.ok(
    order.slice(firstLeft).every(Boolean),
    '剩下的牌山中间不应该有空洞',
  );
});

test('同一个 seed 必须得到同一副牌', () => {
  const a = dealStaticBoard({ seed: 777 });
  const b = dealStaticBoard({ seed: 777 });
  assert.deepEqual(collectAll(a), collectAll(b));

  const c = dealStaticBoard({ seed: 778 });
  assert.notDeepEqual(collectAll(a), collectAll(c));
});

test('牌河张数可调，牌数仍然平', () => {
  for (const n of [0, 1, 4, 6, 12, 17]) {
    const board = dealStaticBoard({ discardsPerSeat: n });
    assert.equal(board.counts.total, TOTAL_TILES, `牌河 ${n} 张时牌数不平`);
    assert.equal(collectAll(board).length, TOTAL_TILES);
  }
});

console.log(`\n✓ ${passed} 项全部通过`);
