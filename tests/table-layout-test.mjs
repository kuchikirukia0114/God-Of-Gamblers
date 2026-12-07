import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TABLE, FELT_BOUNDS, BLACKJACK_PLAYER_REGIONS, buildSeats,
  tableShapeFor, tableHeightFor,
} from '../js/original-stage/layout.mjs';
import { BLACKJACK } from '../js/table/layout.js';
import { HOLDEM_PHYSICAL, holdemBankrollPileAt } from '../js/original-stage/holdem-layout.mjs';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('原牌桌按游戏区分桌型和桌高', () => {
  assert.equal(tableShapeFor('blackjack'), 'semicircle');
  assert.equal(tableShapeFor('holdem'), 'stadium');
  near(tableHeightFor('blackjack'), TABLE.height + TABLE.blackjackLift);
  near(tableHeightFor('holdem'), TABLE.height);
});

test('21点五席恢复半椭圆桌边，下注圈和手牌沿同一法线内收', () => {
  const seats = buildSeats();
  assert.equal(seats.length, 6);
  BLACKJACK_PLAYER_REGIONS.forEach((region, i) => {
    const [x, z] = region.edge;
    const [nx, nz] = region.inward;
    const { halfWidth: w, halfDepth: d } = FELT_BOUNDS;
    near((x / w) ** 2 + ((z + d) / (2 * d)) ** 2, 1);
    near(Math.hypot(nx, nz), 1);
    near(region.bet[0], x + nx * .17);
    near(region.bet[1], z + nz * .17);
    near(seats[i].card[0], region.bet[0] + nx * .12);
    near(seats[i].card[1], region.bet[1] + nz * .12);
    const mirror = BLACKJACK_PLAYER_REGIONS[4 - i];
    near(x, -mirror.edge[0]);
    near(z, mirror.edge[1]);
  });
  assert.equal(seats[2].kind, 'player');
  assert.deepEqual(seats[5].card, [-.055, -.2]);
});

test('21点逻辑牌区和下注锚点恢复原坐标', () => {
  assert.deepEqual(BLACKJACK.dealer, { x: 600, y: 250, step: 32 });
  assert.deepEqual(BLACKJACK.player, { x: 600, y: 400, step: 36 });
  assert.deepEqual(BLACKJACK.bet, { x: 600, y: 566, r: 35 });
});

test('德州保留七席、五张公共牌及沿桌边延伸的资产筹码布局', () => {
  assert.equal(HOLDEM_PHYSICAL.seats.length, 7);
  assert.equal(HOLDEM_PHYSICAL.core.board.length, 5);
  HOLDEM_PHYSICAL.seats.forEach((seat) => {
    for (let slot = 0; slot < 18; slot += 1) {
      const point = holdemBankrollPileAt(seat.id, slot);
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.z));
    }
  });
});
