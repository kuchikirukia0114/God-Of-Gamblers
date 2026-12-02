/** 普通本地AI。仅接收engine.snapshot(本人ID)，不引用引擎对象。 */
import M from '../../vendor/majiang-core/majiang.js';
import { baseCode, codeOf, parseMeld } from './core/notation.js';

function visibleCounts(state, self) {
  const counts = {};
  const add = (face) => {
    const c = baseCode(codeOf(face));
    counts[c] = (counts[c] ?? 0) + 1;
  };
  for (const p of state.players) {
    for (const t of p.pond) if (!t.called) add(t.face);
    for (const m of p.melds) for (const t of m.tiles) add(t.face);
  }
  for (const t of [...self.hand, ...(self.drawn ? [self.drawn] : [])]) add(t.face);
  for (const face of state.dora) add(face);
  return counts;
}
function hasOpenYaku(hand, state, self) {
  const suits = ['m', 'p', 's', 'z'];
  const value = [5, 6, 7, ['东', '南', '西', '北'].indexOf(self.wind) + 1, 1];
  if (hand._fulou.some((m) => m[0] === 'z' && value.includes(+m[1]))) return true;
  if (value.some((n) => hand._bingpai.z[n] >= 3)) return true;
  // 食断：暗手与全部副露都不能包含幺九字牌。
  return (
    suits.every((s) =>
      s === 'z'
        ? hand._bingpai.z.slice(1).every((n) => !n)
        : !hand._bingpai[s][1] && !hand._bingpai[s][9],
    ) && hand._fulou.every((m) => m[0] !== 'z' && !/[19]/.test(m))
  );
}
export function chooseAction(state, playerId) {
  const actions = state.legalActions,
    self = state.players[playerId];
  if (!actions.length) return null;
  const win = actions.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win.id;
  const hand = M.Shoupai.fromString(state.notation);
  const visible = visibleCounts(state, self);
  const threats = state.players.filter((p) => p.id !== playerId && p.riichi);
  const discards = actions.filter((a) => a.type === 'discard');
  if (discards.length) {
    const scored = discards.map((a) => {
      const next = hand.clone().dapai(a.code);
      const shanten = M.Util.xiangting(next);
      const code = baseCode(a.code);
      const danger = threats.reduce(
        (n, p) =>
          n +
          (p.pond.some((t) => baseCode(codeOf(t.face)) === code)
            ? 0
            : code[0] === 'z'
              ? 0.35
              : /[19]/.test(code[1])
                ? 0.7
                : 1),
        0,
      );
      return { a, next, shanten, danger };
    });
    const min = Math.min(...scored.map((s) => s.shanten));
    for (const s of scored) {
      const ukeire =
        s.shanten <= min
          ? M.Util.tingpai(s.next).reduce(
              (n, p) => n + Math.max(0, 4 - (visible[baseCode(p)] ?? 0)),
              0,
            )
          : 0;
      const dora = state.dora.some(
        (face) => baseCode(M.Shan.zhenbaopai(codeOf(face))) === baseCode(s.a.code),
      );
      s.value =
        -s.shanten * 100 +
        ukeire * 2 -
        (s.a.face[0] === '0' ? 12 : dora ? 8 : 0) -
        s.danger * (min > 0 ? 180 : 22);
    }
    scored.sort((a, b) => b.value - a.value);
    if (!threats.length) {
      const kan = actions.find(
        (a) => a.type === 'kan' && M.Util.xiangting(hand.clone().gang(a.code)) <= scored[0].shanten,
      );
      if (kan) return kan.id;
    }
    const selected = scored[0].a;
    const riichi = actions.find((a) => a.type === 'riichi' && a.tileId === selected.tileId);
    return riichi?.id ?? selected.id;
  }
  const pass = actions.find((a) => a.type === 'pass');
  if (!threats.length) {
    const before = M.Util.xiangting(hand);
    for (const a of actions.filter((a) => ['chi', 'pon', 'kan'].includes(a.type))) {
      const next = hand.clone();
      if (a.type === 'kan' && !pass) next.gang(a.code);
      else next.fulou(a.code);
      const meld = parseMeld(a.code);
      if (M.Util.xiangting(next) < before && hasOpenYaku(next, state, self)) return a.id;
      if (meld.kind === 'ankan' && M.Util.xiangting(next) <= before) return a.id;
    }
  }
  return (pass ?? actions[0]).id;
}
