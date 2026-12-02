/**
 * 斗地主规则与 AI 回归测试。
 * 运行：node tools/doudizhu-rules-test.mjs
 */
import assert from 'node:assert/strict';
import {
  createDeck, createGame, detectCombo, canBeat, enumeratePlays, findPlays,
  bidCall, playCards, passTurn, shouldCallLandlord, seatRole, winningSide,
  RANK_LABELS,
} from '../js/doudizhu/rules.mjs';
import { chooseAiPlay } from '../js/doudizhu/ai.mjs';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

/* 快速造牌：按「点数×张数」从整副牌里取；每手牌内部不重复即可 */
const deck = createDeck();
function cards(...spec) {
  const out = [];
  const local = new Set();
  for (const [rank, count] of spec) {
    const picked = deck.filter((c) => c.rank === rank && !local.has(c.id)).slice(0, count);
    assert.equal(picked.length, count, `点数 ${rank} 不够 ${count} 张`);
    picked.forEach((c) => local.add(c.id));
    out.push(...picked);
  }
  return out;
}

ok('整副 54 张且 id 唯一', () => {
  const full = createDeck();
  assert.equal(full.length, 54);
  assert.equal(new Set(full.map((c) => c.id)).size, 54);
  assert.equal(full.filter((c) => c.rank >= 16).length, 2);
  assert.equal(RANK_LABELS[17], '大王');
});

ok('发牌 17/17/17 + 3 张底牌且无重复', () => {
  for (let i = 0; i < 30; i += 1) {
    const game = createGame();
    assert.deepEqual(game.hands.map((h) => h.length), [17, 17, 17]);
    assert.equal(game.bottom.length, 3);
    const ids = [...game.hands.flat(), ...game.bottom].map((c) => c.id);
    assert.equal(ids.length, 54);
    assert.equal(new Set(ids).size, 54);
  }
});

ok('牌型识别', () => {
  const single = cards([3, 1]);
  assert.equal(detectCombo(single).type, 'single');

  const pair = cards([3, 2]);
  assert.equal(detectCombo(pair).type, 'pair');

  const triple = cards([4, 3]);
  assert.equal(detectCombo(triple).type, 'triple');

  const tripleSingle = cards([4, 3], [5, 1]);
  assert.equal(detectCombo(tripleSingle).type, 'triple-single');

  const triplePair = cards([4, 3], [5, 2]);
  assert.equal(detectCombo(triplePair).type, 'triple-pair');

  const straight = cards([3, 1], [4, 1], [5, 1], [6, 1], [7, 1]);
  assert.equal(detectCombo(straight).type, 'straight');

  const pairChain = cards([3, 2], [4, 2], [5, 2]);
  assert.equal(detectCombo(pairChain).type, 'pair-chain');

  const airplaneSinglePairWing = cards([3, 3], [4, 3], [5, 2]);
  assert.equal(detectCombo(airplaneSinglePairWing).type, 'airplane', '333444+55 当作飞机带两张单牌');
  assert.equal(detectCombo(airplaneSinglePairWing).wing, 'single');

  const airplanePair = cards([3, 3], [4, 3], [5, 2], [6, 2]);
  assert.equal(detectCombo(airplanePair).type, 'airplane');
  assert.equal(detectCombo(airplanePair).wing, 'pair');

  const airplaneSingle = cards([3, 3], [4, 3], [5, 1], [6, 1]);
  assert.equal(detectCombo(airplaneSingle).type, 'airplane');
  assert.equal(detectCombo(airplaneSingle).wing, 'single');

  const airplaneBare = cards([3, 3], [4, 3]);
  assert.equal(detectCombo(airplaneBare).type, 'airplane');
  assert.equal(detectCombo(airplaneBare).wing, 'none');

  const fourTwoSingle = cards([6, 4], [7, 1], [8, 1]);
  assert.equal(detectCombo(fourTwoSingle).type, 'four-two-single');

  const fourTwoPair = cards([6, 4], [7, 2], [8, 2]);
  assert.equal(detectCombo(fourTwoPair).type, 'four-two-pair');

  const bomb = cards([9, 4]);
  assert.equal(detectCombo(bomb).type, 'bomb');

  const rocket = cards([16, 1], [17, 1]);
  assert.equal(detectCombo(rocket).type, 'rocket');

  assert.equal(detectCombo(cards([3, 1], [4, 1], [5, 1], [6, 1])), null, '四张连续单牌不是顺子');
  assert.equal(detectCombo(cards([3, 2], [4, 2])), null, '两对不是连对');
  assert.equal(detectCombo(cards([3, 3], [4, 3], [5, 1])), null, '飞机带牌数量不对');
  const withTwo = cards([3, 3], [4, 3], [15, 1], [16, 1]);
  assert.equal(detectCombo(withTwo).type, 'airplane', '翅膀可以是 2 或王');
});

ok('不同牌型/长度的比较', () => {
  const pair3 = detectCombo(cards([3, 2]));
  const pair4 = detectCombo(cards([4, 2]));
  assert.equal(canBeat(pair4, pair3), true);
  assert.equal(canBeat(pair3, pair4), false);
  assert.equal(canBeat(pair3, null), true);

  const straight35 = detectCombo(cards([3, 1], [4, 1], [5, 1], [6, 1], [7, 1]));
  const straight46 = detectCombo(cards([4, 1], [5, 1], [6, 1], [7, 1], [8, 1]));
  const straightLong = detectCombo(cards([3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1]));
  assert.equal(canBeat(straight46, straight35), true);
  assert.equal(canBeat(straightLong, straight35), false, '长度不同不能压');

  const bomb = detectCombo(cards([9, 4]));
  assert.equal(canBeat(bomb, straight46), true, '炸弹压任意普通牌型');
  const bomb10 = detectCombo(cards([10, 4]));
  assert.equal(canBeat(bomb10, bomb), true);
  const rocket = detectCombo(cards([16, 1], [17, 1]));
  assert.equal(canBeat(rocket, bomb10), true, '王炸最大');
  assert.equal(canBeat(bomb10, rocket), false);
  assert.equal(canBeat(detectCombo(cards([3, 2])), bomb10), false, '普通牌型压不过炸弹');
});

ok('候选生成覆盖主要牌型且都能压过上一手', () => {
  const hand = createDeck().filter((c) => ['S3', 'H3', 'D3', 'S4', 'H4', 'D4', 'C4', 'S5', 'H5', 'S6', 'S7', 'S8', 'S9', 'S10', 'SJ', 'SQ', 'SK', 'SA', 'H2', 'JR', 'JB'].includes(c.id));
  const all = enumeratePlays(hand);
  const types = new Set(all.map((p) => p.combo.type));
  for (const type of ['single', 'pair', 'triple', 'triple-single', 'triple-pair', 'straight', 'pair-chain', 'bomb', 'rocket']) {
    assert.ok(types.has(type), `缺少牌型 ${type}`);
  }
  const last = detectCombo(createDeck().filter((c) => c.id === 'S10'));
  const follow = findPlays(hand, last);
  assert.ok(follow.length > 0);
  assert.ok(follow.every((p) => canBeat(p.combo, last)));
  assert.ok(follow[0].combo.type !== 'bomb', '普通可压时先不用炸弹');
});

ok('叫地主：全不叫重发，叫了就当地主并拿底牌', () => {
  const redeal = createGame();
  assert.deepEqual(bidCall(redeal, 0, false), { ok: true });
  assert.deepEqual(bidCall(redeal, 1, false), { ok: true });
  assert.equal(bidCall(redeal, 2, false).redeal, true);

  const game = createGame();
  const result = bidCall(game, 0, true);
  assert.equal(result.landlord, 0);
  assert.equal(game.phase, 'play');
  assert.equal(game.landlord, 0);
  assert.equal(game.hands[0].length, 20);
  assert.equal(seatRole(game, 0), 'landlord');
  assert.equal(seatRole(game, 1), 'farmer');
  assert.equal(winningSide(game), null);
});

ok('出牌/过牌流程与两家过牌后重新领出', () => {
  const game = createGame();
  bidCall(game, 0, true);
  game.turn = 0;

  const hand = game.hands[0];
  const single = [hand[0]];
  const result = playCards(game, 0, single);
  assert.equal(result.ok, true);
  assert.equal(game.hands[0].length, 19);
  assert.equal(passTurn(game, 0).ok, false, '没轮到时不能过');

  assert.equal(passTurn(game, 1).ok, true);
  assert.equal(passTurn(game, 2).ok, true);
  assert.equal(game.lastPlay, null, '两家过牌后清空上一手');
  assert.equal(game.turn, 0, '最后出牌的人重新领出');
});

ok('多家 AI 完整对局能正常结束', () => {
  let finished = 0;
  for (let round = 0; round < 120; round += 1) {
    const game = createGame();
    let guard = 0;
    while (game.phase === 'bid' && guard < 6) {
      const call = shouldCallLandlord(game.hands[game.bidTurn]);
      const result = bidCall(game, game.bidTurn, call);
      if (result.redeal) break;
      guard += 1;
    }
    if (game.phase !== 'play') continue;

    const totalAtStart = game.hands.reduce((sum, h) => sum + h.length, 0);
    assert.equal(totalAtStart, 54);
    let plays = 0;
    while (game.phase === 'play' && plays < 600) {
      plays += 1;
      const player = game.turn;
      const handSize = game.hands[player].length;
      const choice = chooseAiPlay(game, player);
      if (!choice) {
        assert.ok(game.lastPlay, '自由出牌时 AI 不能选择不要');
        const passed = passTurn(game, player);
        assert.equal(passed.ok, true);
      } else {
        assert.ok(choice.cards.length > 0);
        assert.ok(choice.cards.length <= handSize);
        const result = playCards(game, player, choice.cards);
        assert.equal(result.ok, true, `AI 出了非法牌：${result.error}`);
      }
      const total = game.hands.reduce((sum, h) => sum + h.length, 0) + (game.phase === 'over' ? 0 : 0);
      assert.ok(total <= 54);
    }
    assert.equal(game.phase, 'over', `第 ${round} 局没能在 600 手内结束`);
    assert.ok(game.winner !== null);
    assert.equal(game.hands[game.winner].length, 0);
    assert.ok(['landlord', 'farmer'].includes(winningSide(game)));
    finished += 1;
  }
  assert.ok(finished >= 60, `有效完成局数太少：${finished}`);
});

console.log(`\nPASS 斗地主规则与 AI 全部 ${checks} 组检查（含 120 局随机模拟）`);
