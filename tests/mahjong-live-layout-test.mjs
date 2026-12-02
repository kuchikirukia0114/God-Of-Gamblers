import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Vector3, PerspectiveCamera, Ray } from '../vendor/three/three.module.js';
import { BOARD, TILE, MAT_SURFACE_Y, SEAT_ANGLES, tableCamera, TABLE } from '../js/mahjong/layout.js';
import { handSlots, WIN_TABLE_TIMING } from '../js/mahjong/view3d/hand.js';
import { pondSlots } from '../js/mahjong/view3d/pond.js';
import { meldSlots } from '../js/mahjong/view3d/melds.js';
import { handTiles } from '../js/mahjong/view3d/hand-row.js';
import { wallSlots } from '../js/mahjong/view3d/wall-view.js';
import { parseMeld } from '../js/mahjong/core/notation.js';
const cases = [
  [1440, 900],
  [1920, 1080],
  [1877, 912],
  [1024, 768],
  [390, 844],
];
function toBox(d, seat) {
  const upright = Math.abs(d.rx - Math.PI / 2) < 1e-6,
    sideways = Math.abs(d.ry - Math.PI / 2) < 1e-6;
  const raw = upright
    ? [TILE.width, TILE.height, TILE.depth]
    : sideways
      ? [TILE.height, TILE.depth, TILE.width]
      : [TILE.width, TILE.depth, TILE.height];
  const size = raw.map((v) => v * d.scale);
  if (seat % 2) [size[0], size[2]] = [size[2], size[0]];
  const a = SEAT_ANGLES[seat],
    c = Math.cos(a),
    s = Math.sin(a);
  return {
    key: `${seat}/${d.key}`,
    box: new Box3().setFromCenterAndSize(
      new Vector3(d.x * c + d.z * s, d.y, d.z * c - d.x * s),
      new Vector3(...size),
    ),
  };
}
function fixtures(pondCount = 24, meldCount = 0) {
  const wall = Array.from({ length: 136 }, (_, slot) => ({ slot, face: null }));
  return Array.from({ length: 4 }, (_, seat) => {
    const melds = Array.from({ length: meldCount }, (_, i) => {
      const code = ['m1111+', 'p2222-', 's3333=', 'z5555'][i];
      const m = parseMeld(code);
      return { ...m, tiles: m.tiles.map((t, j) => ({ ...t, id: `meld${i}:${j}` })) };
    });
    const count = 14 - meldCount * 3;
    const p = {
      hand:
        seat === 0
          ? Array.from({ length: count - 1 }, (_, i) => ({ id: `h${i}`, face: '1m' }))
          : [],
      drawn: seat === 0 ? { id: 'drawn', face: '2m' } : null,
      handCount: count,
      drawnVisible: true,
      melds,
      pond: Array.from({ length: pondCount }, (_, i) => ({
        id: `p${i}`,
        face: '3m',
        called: false,
        riichi: i === 4,
      })),
    };
    return [...handSlots(p), ...pondSlots(p), ...meldSlots(p), ...wallSlots(wall, seat)].map((d) =>
      toBox(d, seat),
    );
  }).flat();
}
test('三家暗手牌不共享伪造物理ID', () => {
  const hands = Array.from({ length: 3 }, (_, seat) => handSlots({
    id: seat + 1,
    hand: [],
    drawn: null,
    handCount: 13,
    drawnVisible: false,
    melds: [],
  }));
  assert.ok(hands.flat().every(tile => tile.tileId == null), '暗牌不应伪造 tileId');
  const keys = hands.flatMap((hand, seat) => hand.map(tile => `${seat + 1}/${tile.key}`));
  assert.equal(new Set(keys).size, 39, '三家暗手牌应生成39个互不冲突的合批键');
});
test('公开的对手真实手牌竖立朝座位外侧且保留物理ID', () => {
  const slots = handSlots({
    id: 2,
    revealed: true,
    hand: Array.from({ length: 13 }, (_, i) => ({ id: `real-${i}`, face: `${(i % 9) + 1}m` })),
    drawn: null,
    handCount: 13,
    drawnVisible: false,
    melds: [],
  });
  assert.equal(slots.length, 13);
  assert.ok(slots.every((tile, i) => tile.tileId === `real-${i}` && tile.face));
  assert.ok(slots.every(tile => tile.rx === Math.PI / 2));
  assert.ok(slots.every(tile => tile.ry === 0), '牌面应朝座位外侧且文字正立');
  assert.ok(slots.every(tile => tile.y === MAT_SURFACE_Y + TILE.height / 2));
});
test('只有和牌者的手牌推倒摊开', () => {
  const slots = handSlots({
    id: 2,
    revealed: true,
    laidDown: true,
    hand: Array.from({ length: 13 }, (_, i) => ({ id: `win-${i}`, face: `${(i % 9) + 1}p` })),
    drawn: { id: 'win-drawn', face: '1z' },
    handCount: 14,
    drawnVisible: true,
    melds: [],
  });
  assert.equal(slots.length, 14);
  assert.ok(slots.every(tile => tile.rx === 0));
  assert.ok(slots.every(tile => tile.y === MAT_SURFACE_Y + TILE.depth / 2));
});
test('和牌时其余三家手牌盖到桌面且牌面朝下', () => {
  const slots = handSlots({
    id: 1,
    revealed: true,
    faceDown: true,
    faceDownDelay: 1490,
    hand: Array.from({ length: 13 }, (_, i) => ({ id: `fold-${i}`, face: `${(i % 9) + 1}s` })),
    drawn: null,
    handCount: 13,
    drawnVisible: false,
    melds: [],
  });
  assert.equal(slots.length, 13);
  assert.ok(slots.every(tile => tile.rx === Math.PI));
  assert.ok(slots.every(tile => tile.y === MAT_SURFACE_Y + TILE.depth / 2));
  assert.ok(slots.every(tile => tile.delay === 1490));
  assert.ok(slots.every(tile => tile.durationMs === WIN_TABLE_TIMING.handDuration));
});



/* ═════ 手牌钉左端、副露钉右端，两头都是不动点 ═════ */

/** 造一家：handCount 张手牌 + 指定副露；drawn 决定末尾是否带摸牌 */
function withMelds(codes, handCount, drawn = false) {
  return {
    hand: Array.from({ length: handCount }, (_, i) => ({ id: `h${i}`, face: '1m' })),
    drawn: drawn ? { id: 'drawn', face: '2m' } : null,
    handCount,
    drawnVisible: drawn,
    melds: codes.map((code, i) => {
      const m = parseMeld(code);
      return { ...m, tiles: m.tiles.map((t, j) => ({ ...t, id: `m${i}:${j}` })) };
    }),
  };
}

/** 牌在 x 轴上的半宽：横置的占牌长，竖置/正放的占牌宽 */
const xHalf = (slot) => (Math.abs(slot.ry - Math.PI / 2) < 1e-6 ? TILE.height : TILE.width) / 2;

const MELD_CASES = [
  ['p222-'],
  ['p222-', 's333='],
  ['p222-', 's333=', 'm444+'],
  ['m1111+', 'p2222-', 's3333=', 'z5555'],
];

/*
 * 最强的一条：任何牌数/副露组合下，第 i 张手牌的 x 必须完全相同。
 *
 * 这直接把「左边的牌不动」编码成不变量：只要有人把锚点改回按张数
 * 居中（-span/2）或按副露数切换，这条必红。旧版居中时摸一张全排
 * 移 16.3mm、碰一次移 19.3mm（更早的写死锚点版本是 86mm）。
 */
test('手牌槽位绝对固定：摸牌、打牌、碰牌都不推动已有的牌', () => {
  const cases = [
    ['门清 13 张', withMelds([], 13)],
    ['门清 13 张 + 摸牌', withMelds([], 13, true)],
    ['打完一张（12张）', withMelds([], 12)],
    ...MELD_CASES.map((codes) => [
      `${codes.length} 组副露`,
      withMelds(codes, 13 - codes.length * 3),
    ]),
    ...MELD_CASES.map((codes) => [
      `${codes.length} 组副露 + 摸牌`,
      withMelds(codes, 13 - codes.length * 3, true),
    ]),
  ];

  // 以「门清 13 张」的槽位为基准，其余每种形态都必须逐槽对得上。
  const base = handSlots(withMelds([], 13)).map((t) => t.x);

  for (const [label, player] of cases) {
    const slots = handSlots(player);
    const { values, hasDrawn } = handTiles(player);
    slots.forEach((slot, i) => {
      // 摸牌那一张自己多让一道缝，不在「槽位不变」的约束内。
      if (hasDrawn && i === values.length - 1) return;
      assert.ok(
        Math.abs(slot.x - base[i]) < 1e-12,
        `${label} 第${i}张偏移 ${((slot.x - base[i]) * 1000).toFixed(2)}mm`,
      );
    });
  }
});

test('副露右端绝对固定：又吃又碰只向左生长', () => {
  for (const codes of MELD_CASES) {
    const player = withMelds(codes, 13 - codes.length * 3);
    const melds = meldSlots(player);
    const right = Math.max(...melds.map((t) => t.x + xHalf(t)));
    assert.ok(
      Math.abs(right - BOARD.meld.right) < 1e-9,
      `${codes.length} 组副露的右端应钉在 ${(BOARD.meld.right * 1000).toFixed(1)}mm，实际 ${(right * 1000).toFixed(1)}mm`,
    );
  }
});

test('副露落在手牌右侧且永不相接', () => {
  for (const codes of MELD_CASES)
    for (const drawn of [false, true]) {
      const player = withMelds(codes, 13 - codes.length * 3, drawn);
      const hand = handSlots(player);
      const melds = meldSlots(player);
      const handRight = Math.max(...hand.map((t) => t.x + xHalf(t)));
      const meldLeft = Math.min(...melds.map((t) => t.x - xHalf(t)));
      assert.ok(
        meldLeft > handRight,
        `${codes.length} 组副露${drawn ? '+摸牌' : ''}：副露左端 ${(meldLeft * 1000).toFixed(1)}mm 应在手牌右端 ${(handRight * 1000).toFixed(1)}mm 之右`,
      );
    }
});

test('四组杠仍在垫面开口内', () => {
  const player = withMelds(['m1111+', 'p2222-', 's3333=', 'z5555'], 1, true);
  const all = [...handSlots(player), ...meldSlots(player)];
  for (const slot of all)
    assert.ok(
      Math.abs(slot.x) + xHalf(slot) <= TABLE.mat.openingHalf,
      `${slot.key} 越出垫面`,
    );
});




for (const count of [6, 18, 24, 30, 42])
  for (const melds of [0, 1, 4]) {
    test(`${count}张牌河与${melds}组副露：无实体穿插、无桌外牌`, () => {
      const all = fixtures(count, melds);
      for (let i = 0; i < all.length; i++) {
        const a = all[i];
        for (const axis of ['x', 'z'])
          assert.ok(
            a.box.min[axis] >= -TABLE.mat.openingHalf && a.box.max[axis] <= TABLE.mat.openingHalf,
            a.key,
          );
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j];
          const overlaps = ['x', 'y', 'z'].every(
            (axis) =>
              Math.min(a.box.max[axis], b.box.max[axis]) -
                Math.max(a.box.min[axis], b.box.min[axis]) >
              1e-8,
          );
          assert.ok(!overlaps, `${a.key} 与 ${b.key} 穿插`);
        }
      }
    });
  }
for (const [w, h] of cases)
  test(`${w}×${h}：完整牌山、四排横牌及四组杠副露取景/牌河视线`, () => {
    const view = tableCamera(w / h),
      camera = new PerspectiveCamera(view.fov, w / h, 0.05, 40);
    camera.position.set(...view.position);
    camera.lookAt(...view.target);
    camera.updateMatrixWorld(true);
    const all = fixtures(24, 4),
      ray = new Ray(),
      hit = new Vector3();
    for (const item of all) {
      for (const x of [item.box.min.x, item.box.max.x])
        for (const y of [item.box.min.y, item.box.max.y])
          for (const z of [item.box.min.z, item.box.max.z]) {
            const p = new Vector3(x, y, z).project(camera);
            assert.ok(
              p.x >= -1 && p.x <= 1 && p.y <= 1 && 0.5 - p.y / 2 < 0.84,
              `出框 ${item.key}`,
            );
          }
      if (!item.key.includes('/pond-')) continue;
      const center = item.box.getCenter(new Vector3());
      center.y = item.box.max.y;
      for (const target of [
        center,
        new Vector3(item.box.min.x, item.box.max.y, item.box.max.z),
        new Vector3(item.box.max.x, item.box.max.y, item.box.max.z),
      ]) {
        const distance = camera.position.distanceTo(target);
        ray.set(camera.position, target.clone().sub(camera.position).normalize());
        for (const other of all) {
          if (other === item || !ray.intersectBox(other.box, hit)) continue;
          assert.ok(
            camera.position.distanceTo(hit) >= distance - 1e-8,
            `${item.key} 被 ${other.key} 挡住`,
          );
        }
      }
    }
  });
