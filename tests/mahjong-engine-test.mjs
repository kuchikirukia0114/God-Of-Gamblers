import assert from 'node:assert/strict';
import { test } from 'node:test';
import M from '../vendor/majiang-core/majiang.js';
import { MahjongEngine } from '../js/mahjong/core/engine.js';
import { PhysicalWall } from '../js/mahjong/core/physical-wall.js';
import { chooseAction } from '../js/mahjong/ai.js';
import { RULE_OPTIONS } from '../js/mahjong/config.js';
const rule = M.rule(RULE_OPTIONS);

test('固定四人半庄/头跳/无延长规则与MIT规则库加载', () => {
  assert.equal(rule['場数'], 2);
  assert.equal(rule['最大同時和了数'], 1);
  assert.equal(rule['延長戦方式'], 0);
  assert.deepEqual(rule['赤牌'], { m: 1, p: 1, s: 1 });
});
test('有牌形但无役不能荣和；立直上下文可以', () => {
  const h = M.Shoupai.fromString('m123456p234s678z1');
  assert.equal(M.Game.allow_hule(rule, h, 'z1+', 0, 1, false, true), false);
  assert.equal(M.Game.allow_hule(rule, h, 'z1+', 0, 1, true, true), true);
  assert.equal(M.Game.allow_hule(rule, h, 'z1+', 0, 1, true, false), false, '振听仍不能荣和');
});
test('役、番符和宝牌不是固定练习计分', () => {
  const h = M.Shoupai.fromString('m234345p234s234z2');
  const result = M.Util.hule(h, 'z2+', {
    rule,
    zhuangfeng: 0,
    menfeng: 2,
    hupai: { lizhi: 1 },
    baopai: [],
    jicun: { changbang: 0, lizhibang: 0 },
  });
  assert.ok(result.hupai.length > 0);
  assert.ok(result.fanshu >= 3);
  assert.equal(
    result.fenpei.reduce((a, b) => a + b, 0),
    0,
  );
  assert.ok(result.defen >= 3900);
  const withPot = M.Util.hule(h, 'z2+', {
    rule,
    zhuangfeng: 0,
    menfeng: 2,
    hupai: { lizhi: 1 },
    baopai: [],
    jicun: { changbang: 1, lizhibang: 2 },
  });
  assert.equal(withPot.fenpei[2] - result.fenpei[2], 2300);
});
test('七对子和国士向听、吃牌来源及立直后限制', () => {
  assert.equal(M.Util.xiangting(M.Shoupai.fromString('m1122p3344s5566z7')), 0);
  assert.equal(M.Util.xiangting(M.Shoupai.fromString('m19p19s19z1234567')), 0);
  const h = M.Shoupai.fromString('m1245p123s123z111');
  assert.ok((M.Game.get_chi_mianzi(rule, h, 'm3-', 20) ?? []).length >= 2);
  assert.equal((M.Game.get_chi_mianzi(rule, h, 'm3+', 20) ?? []).length, 0);
  const r = M.Shoupai.fromString('m123p123s123z1112*').zimo('s9');
  assert.deepEqual(M.Game.get_dapai(rule, r), ['s9_']);
});
test('有ID的牌山：普通摸牌和岭上都保留14张王牌，宝牌轮转正确', () => {
  const w = new PhysicalWall(rule, 42, 1, 0);
  const seen = [];
  for (let i = 0; i < 53; i++) w.zimo();
  seen.push(...w.takeDrawn());
  assert.equal(w.paishu, 69);
  w.gangzimo();
  seen.push(...w.takeDrawn());
  w.kaigang();
  assert.equal(w.paishu, 68);
  assert.equal(w.baopai.length, 2);
  assert.equal(w.tiles.length + seen.length, 136);
  assert.equal(new Set([...seen, ...w.tiles].map((t) => t.id)).size, 136);
  assert.equal(w.fubaopai, null);
  w.close();
  assert.equal(w.fubaopai.length, 2);
});
test('岭上摸牌先取王牌幢上层，不能留下悬空上层牌', () => {
  const w = new PhysicalWall(rule, 42, 1, 0);
  const floatingUpperSlots = () => {
    const live = new Set(w.visibleSlots().map((slot) => slot.slot));
    return [...live].filter((slot) => slot % 2 === 0 && !live.has(slot + 1));
  };

  assert.deepEqual(floatingUpperSlots(), []);
  for (let i = 0; i < 4; i += 1) {
    w.gangzimo();
    w.takeDrawn();
    w.kaigang();
    assert.deepEqual(
      floatingUpperSlots(),
      [],
      `第 ${i + 1} 次杠后不应留下没有下层支撑的上层牌`,
    );
  }
});
test('玩家快照屏蔽暗牌、牌山内容与种子；过期动作无效', () => {
  const e = new MahjongEngine({ seed: 5 });
  e.start();
  e.advance();
  e.advance();
  const s = e.snapshot(0);
  assert.equal(s.players[0].hand.length, 13);
  assert.ok(s.players[0].drawn);
  for (const p of s.players.slice(1)) {
    assert.deepEqual(p.hand, []);
    assert.equal(p.drawn, null);
  }
  const open = e.snapshot(0, { revealHands: true });
  assert.equal(open.players.slice(1).filter(p => p.revealed).length, 3);
  for (const p of open.players.slice(1)) {
    assert.equal(p.hand.length + (p.drawn ? 1 : 0), p.handCount);
    assert.ok(p.hand.every(t => t.id && t.face), '明牌桌面应包含真实ID与牌面');
  }
  // 明牌只供人类桌面渲染；普通观察快照仍须屏蔽，AI不能偷看。
  assert.ok(e.snapshot(1).players.filter(p => p.id !== 1).every(p => p.hand.length === 0));
  assert.equal(s.wall.filter((t) => t.face).length, 1);
  assert.ok(s.wall.every((t) => Object.keys(t).every((k) => ['slot', 'face'].includes(k))));
  assert.equal('seed' in s, false);
  assert.ok(s.events.every((e) => e.type !== 'draw' || !('face' in e)));
  const a = chooseAction(s, 0);
  assert.ok(e.submit(0, a));
  assert.equal(e.submit(0, a), false);
  e.advance();
  assert.equal(e.submit(0, a), false);
  s.players[0].score = -999;
  assert.notEqual(e.snapshot(0).players[0].score, -999);
});
test('东4结束后应进入南1新局而不是直接终局停在旧牌桌', () => {
  const e = new MahjongEngine({ seed: 1 });
  e.start();
  let steps = 0;
  while (steps++ < 2000) {
    for (const id of e.pendingSeats) {
      const s = e.snapshot(id);
      assert.ok(e.submit(id, chooseAction(s, id)));
    }
    const before = e.snapshot(0);
    assert.ok(e.advance());
    if ((before.phase === 'hule' || before.phase === 'pingju') && before.round === '东4局') {
      const after = e.snapshot(0);
      assert.equal(after.phase, 'qipai');
      assert.equal(after.round, '南1局');
      assert.equal(after.result, null);
      assert.ok(after.handId > before.handId);
      return;
    }
  }
  assert.fail('测试种子未能在步数限制内走完东4局');
});
test('32场固定种子整场AI：牌/身份/点数守恒且均可终局', () => {
  const phases = new Set();
  const eventTypes = new Set();
  for (let seed = 1; seed <= 32; seed++) {
    const e = new MahjongEngine({ seed });
    e.start();
    let steps = 0;
    while (e.phase !== 'jieju' && steps++ < 2500) {
      for (const id of e.pendingSeats) {
        const s = e.snapshot(id);
        assert.ok(e.submit(id, chooseAction(s, id)));
      }
      assert.ok(e.advance());
      phases.add(e.phase);
      e.snapshot().events.forEach((event) => eventTypes.add(event.type));
      const a = e.audit();
      assert.deepEqual(a, { count: 136, unique: 136, points: 100000 });
    }
    assert.equal(e.phase, 'jieju', `seed ${seed} 未结束`);
    assert.deepEqual([...e.snapshot().result.ranks].sort(), [1, 2, 3, 4]);
  }
  for (const phase of ['dapai', 'zimo', 'fulou', 'hule', 'pingju', 'jieju'])
    assert.ok(phases.has(phase), phase);
  for (const type of ['chi', 'pon', 'riichi', 'ron', 'tsumo'])
    assert.ok(eventTypes.has(type), type);
});
