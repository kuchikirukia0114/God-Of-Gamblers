import assert from 'node:assert/strict';
import {
  handValue, dealerShouldHit, settle, canDouble, shouldDouble,
  insuranceStake, insurancePayout, evenMoneySettlement, changeSourceValue,
} from '../js/games/blackjack/rules.js';
import { evaluate, compareScores, findWinners, buildPots } from '../js/games/holdem/rules.js';
import { formatHoldemHand } from '../js/ui/hud/holdem-player-overview/holdem-player-overview.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

// ── 21 点 ──
test('A 会在爆牌时从 11 降为 1', () => {
  assert.deepEqual(handValue(['SA', 'HK', 'D5']), {
    total: 16, soft: false, bust: false, blackjack: false,
  });
});

test('双 A 正确计算', () => {
  assert.equal(handValue(['SA', 'HA', 'D9']).total, 21);
});

test('两张 21 是 blackjack，三张不是', () => {
  assert.equal(handValue(['SA', 'HK']).blackjack, true);
  assert.equal(handValue(['S7', 'H7', 'D7']).blackjack, false);
});

test('庄家软 17 要牌，硬 17 停牌', () => {
  assert.equal(dealerShouldHit(['SA', 'H6']), true);
  assert.equal(dealerShouldHit(['SK', 'H7']), false);
});

test('黑杰克按 3:2 结算', () => {
  assert.equal(settle(['SA', 'HK'], ['D10', 'C9']).payout, 2.5);
});

test('保险额为半注并向上取整，庄家黑杰克时按 2:1 支付', () => {
  assert.equal(insuranceStake(20), 10);
  assert.equal(insuranceStake(5), 3);
  assert.equal(insurancePayout(10, true), 30);
  assert.equal(insurancePayout(10, false), 0);
});

test('13 点保险先保留两枚 5，只拆多余的一枚 5 补足尾数', () => {
  const counts = new Map([
    [500, 3], [100, 4], [25, 3], [5, 5], [1, 0],
  ]);
  assert.equal(changeSourceValue([1000, 500, 100, 25, 5, 1], counts, 13), 5);
});

test('可用 5 点筹码都要留作支付时，找零才向上拆最小的高面额', () => {
  const counts = new Map([
    [500, 3], [100, 4], [25, 3], [5, 2], [1, 0],
  ]);
  assert.equal(changeSourceValue([1000, 500, 100, 25, 5, 1], counts, 13), 25);
});

test('已有足额 1 点筹码时不需要拆分', () => {
  const counts = new Map([[25, 1], [5, 2], [1, 3]]);
  assert.equal(changeSourceValue([25, 5, 1], counts, 13), null);
});

test('等额赔付仅适用于玩家天然黑杰克并锁定 1:1', () => {
  assert.deepEqual(evenMoneySettlement(['SA', 'HK'], 20), {
    result: 'win', text: '等额赔付', payout: 2, back: 40,
  });
  assert.equal(evenMoneySettlement(['S7', 'H7', 'D7'], 20), null);
});

test('双倍下注要求两张牌和足额余额，NPC 使用基础牌表', () => {
  assert.equal(canDouble(['S5', 'H6'], 20, 20), true);
  assert.equal(canDouble(['S5', 'H6', 'D2'], 20, 20), false);
  assert.equal(canDouble(['S5', 'H6'], 19, 20), false);
  assert.equal(shouldDouble(['S5', 'H6'], 'D6'), true);
  assert.equal(shouldDouble(['S10', 'H2'], 'D6'), false);
  assert.equal(shouldDouble(['SA', 'H7'], 'D5'), true);
});

// ── 德州扑克 ──
test('皇家同花顺识别', () => {
  const s = evaluate(['SA', 'SK', 'SQ', 'SJ', 'S10', 'H2', 'D3']);
  assert.equal(s.name, '皇家同花顺');
  assert.equal(s.category, 8);
});

test('A2345 是 5 高顺子', () => {
  const s = evaluate(['SA', 'H2', 'D3', 'C4', 'S5', 'H9', 'DK']);
  assert.equal(s.name, '顺子');
  assert.deepEqual(s.kickers, [5]);
});

test('葫芦胜过同花', () => {
  const full = evaluate(['SA', 'HA', 'DA', 'SK', 'HK', 'C2', 'D3']);
  const flush = evaluate(['S2', 'S5', 'S8', 'SJ', 'SK', 'D3', 'H4']);
  assert.ok(compareScores(full, flush) > 0);
});

test('两对按大对子再小对子比较', () => {
  const a = evaluate(['SA', 'HA', 'SK', 'HK', 'D2', 'C3', 'H4']);
  const b = evaluate(['SQ', 'HQ', 'SJ', 'HJ', 'DA', 'C3', 'H4']);
  assert.ok(compareScores(a, b) > 0);
});

test('公牌成牌时允许多人平分', () => {
  const board = ['SA', 'SK', 'SQ', 'SJ', 'S10'];
  const wins = findWinners([
    { id: 1, cards: ['H2', 'D3', ...board] },
    { id: 2, cards: ['C4', 'D5', ...board] },
  ]);
  assert.deepEqual(wins.map((w) => w.id), [1, 2]);
});

test('边池按投入层级正确拆分', () => {
  const pots = buildPots([
    { id: 0, totalBet: 100, folded: false },
    { id: 1, totalBet: 300, folded: false },
    { id: 2, totalBet: 300, folded: true },
  ]);
  assert.deepEqual(pots, [
    { amount: 300, eligible: [0, 1] },
    { amount: 400, eligible: [1] },
  ]);
});

test('德州牌型按约定的完整中文格式显示', () => {
  assert.equal(
    formatHoldemHand(evaluate(['S10', 'H10', 'D10', 'S8', 'H8', 'C2', 'D3'])),
    '三条 10 带一对 8 的葫芦',
  );
  assert.equal(
    formatHoldemHand(evaluate(['S10', 'H10', 'D8', 'C8', 'SA', 'H2', 'D3'])),
    '两对 10 和 8',
  );
  assert.equal(
    formatHoldemHand(evaluate(['H5', 'H6', 'H7', 'H8', 'H9', 'C2', 'DA'])),
    '高牌为 9 的红桃同花顺',
  );
  assert.equal(
    formatHoldemHand(evaluate(['SA', 'SK', 'SQ', 'SJ', 'S10', 'H2', 'D3'])),
    '皇家同花顺',
  );
  assert.equal(
    formatHoldemHand(evaluate(['SA', 'H2', 'D3', 'C4', 'S5', 'H9', 'DK'])),
    '高牌为 5 的顺子',
  );
});

test('相同基础牌型按踢脚牌继续展开到足以区分', () => {
  const pairQ = evaluate(['S8', 'H8', 'DQ', 'C10', 'S7', 'H4', 'D2']);
  const pairA = evaluate(['D8', 'C8', 'SA', 'H10', 'S7', 'D4', 'C2']);
  assert.equal(formatHoldemHand(pairQ, { peers: [pairQ, pairA] }), '高牌为 Q 的一对 8');
  assert.equal(formatHoldemHand(pairA, { peers: [pairQ, pairA] }), '高牌为 A 的一对 8');

  const flushQ = evaluate(['SQ', 'S10', 'S8', 'S6', 'S4', 'HA', 'D2']);
  const flushA = evaluate(['SA', 'S10', 'S8', 'S6', 'S4', 'H3', 'D2']);
  assert.equal(formatHoldemHand(flushQ, { peers: [flushQ, flushA] }), '高牌为 Q 的黑桃同花');
  assert.equal(formatHoldemHand(flushA, { peers: [flushQ, flushA] }), '高牌为 A 的黑桃同花');
});

test('完全相同的同花会展开全部用于比较的牌', () => {
  const first = evaluate(['SA', 'SQ', 'S10', 'S8', 'S6', 'H2', 'D3']);
  const second = evaluate(['SA', 'SQ', 'S10', 'S8', 'S6', 'H4', 'D5']);
  assert.equal(
    formatHoldemHand(first, { peers: [first, second] }),
    '高牌为 A、Q、10、8、6 的黑桃同花',
  );
});

console.log(`\n${passed} 项规则测试全部通过`);
