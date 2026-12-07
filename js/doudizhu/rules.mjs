/**
 * 斗地主 · 规则引擎（纯数据，不碰 DOM / Three.js）
 *
 * 牌面 id 直接复用扑克图集：S3 = 黑桃3，H10 = 红桃10，JB = 小王（黑王），JR = 大王（红王）。
 * 点数按斗地主大小：3 < 4 < … < K(13) < A(14) < 2(15) < 小王(16) < 大王(17)。
 *
 * 座位：0 = 玩家，1 = 左侧对手，2 = 右侧对手。
 * 叫地主采用简化流程：0 → 1 → 2 依次「叫 / 不叫」，第一个叫的人当地主；
 * 三家都不叫则重新发牌。第一版不做抢地主与加倍。
 */

import { recordTableEvent } from '../core/table-log.mjs';

export const LANDLORD = 'landlord';
export const FARMER = 'farmer';

const SUIT_ORDER = ['S', 'H', 'D', 'C'];
const FACE_NAMES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** 图集点数 → 斗地主点数 */
const RANK_BY_FACE = {
  A: 14, 2: 15, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10,
  J: 11, Q: 12, K: 13,
};

/** 斗地主点数 → 显示文字 */
export const RANK_LABELS = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};

/** 一副 54 张（含大小王） */
export function createDeck() {
  const deck = [];
  let index = 0;
  for (const suit of SUIT_ORDER) {
    for (const face of FACE_NAMES) {
      deck.push({ id: suit + face, suit, rank: RANK_BY_FACE[face], order: index++ });
    }
  }
  deck.push({ id: 'JB', suit: 'J', rank: 16, order: index++ });
  deck.push({ id: 'JR', suit: 'J', rank: 17, order: index++ });
  return deck;
}

function shuffle(list, rng = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 手牌排序：从右到左从小到大（即从左到右从大到小），同点按花色固定顺序 */
export function sortHand(hand) {
  return hand.slice().sort((a, b) => b.rank - a.rank || a.order - b.order);
}

/**
 * 发牌并建立一局初始状态。
 * @returns {{phase:string, hands:Array, bottom:Array, landlord:number|null, bidTurn:number, bids:Array, turn:number, lastPlay:null, passes:number, winner:number|null}}
 */
export function createGame(rng = Math.random) {
  const deck = shuffle(createDeck(), rng);
  const hands = [[], [], []];
  for (let i = 0; i < 51; i += 1) hands[i % 3].push(deck[i]);
  const bottom = deck.slice(51);
  return {
    phase: 'bid',
    hands: hands.map(sortHand),
    bottom,
    landlord: null,
    bidTurn: 0,
    bids: [null, null, null],
    turn: 0,
    lastPlay: null,
    history: [],
    passes: 0,
    winner: null,
    multiplier: 1,
    preSpringMultiplier: 1,
    playCounts: [0, 0, 0],
    spring: false,
  };
}

/* ═══════════════════════ 牌型识别 ═══════════════════════ */

function combo(type, rank, len, cards, extra = {}) {
  return { type, rank, len, cards, ...extra };
}

function isConsecutive(sortedRanks) {
  for (let i = 1; i < sortedRanks.length; i += 1) {
    if (sortedRanks[i] !== sortedRanks[i - 1] + 1) return false;
  }
  return true;
}

function countRanks(cards) {
  const counts = new Map();
  for (const card of cards) counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
  return counts;
}

/**
 * 识别一组牌的牌型；不合法返回 null。
 * 支持：单、对、三、三带一、三带二、顺子、连对、飞机（不带/带单/带对）、
 * 四带二（两单/两对）、炸弹、王炸。
 */
export function detectCombo(cards) {
  const n = cards?.length || 0;
  if (!n) return null;

  const counts = countRanks(cards);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const groups = ranks.map((rank) => ({ rank, count: counts.get(rank) }));
  const top = ranks[ranks.length - 1];

  if (n === 2 && counts.has(16) && counts.has(17)) return combo('rocket', 17, 2, cards);
  if (n === 4 && groups.length === 1) return combo('bomb', ranks[0], 4, cards);
  if (n === 1) return combo('single', ranks[0], 1, cards);
  if (n === 2 && groups.length === 1) return combo('pair', ranks[0], 2, cards);
  if (n === 3 && groups.length === 1) return combo('triple', ranks[0], 3, cards);

  if (n === 4) {
    const triple = groups.find((g) => g.count === 3);
    if (triple) return combo('triple-single', triple.rank, 4, cards);
  }
  if (n === 5) {
    const triple = groups.find((g) => g.count === 3);
    const pair = groups.find((g) => g.count === 2);
    if (triple && pair) return combo('triple-pair', triple.rank, 5, cards);
  }

  // 顺子：5 张以上连续单牌，最高到 A，不含 2 和王
  if (n >= 5 && groups.every((g) => g.count === 1) && top <= 14 && isConsecutive(ranks)) {
    return combo('straight', top, n, cards);
  }

  // 连对：3 对以上连续对子，最高到 A
  if (n >= 6 && n % 2 === 0 && groups.every((g) => g.count === 2) && groups.length >= 3 && top <= 14 && isConsecutive(ranks)) {
    return combo('pair-chain', top, groups.length, cards);
  }

  // 四带二：四张 + 两张单牌（可以是同点对子合起来当两张） / 四张 + 两对
  const quads = groups.filter((g) => g.count === 4);
  if (quads.length === 1) {
    if (n === 6) return combo('four-two-single', quads[0].rank, 6, cards);
    if (n === 8) {
      const others = groups.filter((g) => g.count !== 4);
      if (others.length === 2 && others.every((g) => g.count === 2)) {
        return combo('four-two-pair', quads[0].rank, 8, cards);
      }
    }
  }

  return detectAirplane(counts, n, cards);
}

/**
 * 飞机：连续的三张 + 0 / 等量单牌 / 等量对子。
 * 允许四张里拆三张当机体（余下那张可以当翅膀）。
 */
function detectAirplane(counts, n, cards) {
  const tripleRanks = [...counts.keys()].filter((rank) => rank <= 14 && counts.get(rank) >= 3).sort((a, b) => a - b);
  if (tripleRanks.length < 2) return null;

  const runs = [];
  let run = [tripleRanks[0]];
  for (let i = 1; i < tripleRanks.length; i += 1) {
    if (tripleRanks[i] === tripleRanks[i - 1] + 1) run.push(tripleRanks[i]);
    else {
      runs.push(run);
      run = [tripleRanks[i]];
    }
  }
  runs.push(run);

  for (const sequence of runs) {
    for (let len = sequence.length; len >= 2; len -= 1) {
      for (let start = 0; start + len <= sequence.length; start += 1) {
        const body = sequence.slice(start, start + len);
        const rest = new Map(counts);
        for (const rank of body) rest.set(rank, rest.get(rank) - 3);
        const remainder = [...rest.values()].filter((v) => v > 0);
        const remainderTotal = n - len * 3;

        if (remainderTotal === 0) {
          return combo('airplane', body[len - 1], len, cards, { wing: 'none' });
        }
        if (remainderTotal === len) {
          // 翅膀按「张数」算：两张同点（如 333444+55）也当作两张单牌
          return combo('airplane', body[len - 1], len, cards, { wing: 'single' });
        }
        if (remainderTotal === len * 2 && remainder.length === len && remainder.every((v) => v === 2)) {
          return combo('airplane', body[len - 1], len, cards, { wing: 'pair' });
        }
      }
    }
  }
  return null;
}

/** 新牌型能否压过上一手；last 为 null 表示当前是自由出牌 */
export function canBeat(next, last) {
  if (!next) return false;
  if (!last) return true;
  if (next.type === 'rocket') return true;
  if (last.type === 'rocket') return false;
  if (next.type === 'bomb') return last.type !== 'bomb' || next.rank > last.rank;
  if (last.type === 'bomb') return false;
  if (next.type !== last.type) return false;
  if (next.len !== last.len) return false;
  if ((next.wing || 'none') !== (last.wing || 'none')) return false;
  return next.rank > last.rank;
}

/* ═══════════════════════ 候选牌型生成 ═══════════════════════ */

function groupByRank(hand) {
  const map = new Map();
  for (const card of sortHand(hand)) {
    if (!map.has(card.rank)) map.set(card.rank, []);
    map.get(card.rank).push(card);
  }
  return map;
}

function take(byRank, rank, count) {
  const list = byRank.get(rank);
  return list ? list.slice(0, count) : [];
}

function consecutiveRuns(ranks, minLength) {
  const runs = [];
  let run = [];
  for (const rank of ranks) {
    if (!run.length || rank === run[run.length - 1] + 1) run.push(rank);
    else {
      if (run.length >= minLength) runs.push(run);
      run = [rank];
    }
  }
  if (run.length >= minLength) runs.push(run);
  return runs;
}

/**
 * 列出手牌里所有可组的牌型（用于提示与 AI）。
 * 翅膀只取最小的若干张，避免组合爆炸，够第一版对局使用。
 */
export function enumeratePlays(hand) {
  const byRank = groupByRank(hand);
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  const plays = [];
  const seen = new Set();
  const add = (cards) => {
    if (!cards?.length) return;
    const detected = detectCombo(cards);
    if (!detected) return;
    const key = detected.type + (detected.wing || '') + cards.map((c) => c.id).sort().join(',');
    if (seen.has(key)) return;
    seen.add(key);
    plays.push({ cards, combo: detected });
  };

  for (const rank of ranks) {
    const list = byRank.get(rank);
    for (let size = 1; size <= Math.min(4, list.length); size += 1) add(take(byRank, rank, size));
    // 四张只作为炸弹出现，拆成三张由三带一/二处理
    if (list.length >= 3) {
      const triple = take(byRank, rank, 3);
      const singleKickers = ranks.filter((r) => r !== rank && byRank.get(r).length >= 1).slice(0, 3);
      for (const kicker of singleKickers) add([...triple, ...take(byRank, kicker, 1)]);
      const pairKickers = ranks.filter((r) => r !== rank && byRank.get(r).length >= 2).slice(0, 3);
      for (const kicker of pairKickers) add([...triple, ...take(byRank, kicker, 2)]);
    }
  }

  if (byRank.has(16) && byRank.has(17)) add([...take(byRank, 16, 1), ...take(byRank, 17, 1)]);

  // 顺子
  for (let len = 5; len <= 12; len += 1) {
    for (let start = 3; start + len - 1 <= 14; start += 1) {
      let ok = true;
      const cards = [];
      for (let rank = start; rank < start + len; rank += 1) {
        const list = byRank.get(rank);
        if (!list) { ok = false; break; }
        cards.push(list[0]);
      }
      if (ok) add(cards);
    }
  }

  // 连对
  for (let len = 3; len <= 10; len += 1) {
    for (let start = 3; start + len - 1 <= 14; start += 1) {
      let ok = true;
      const cards = [];
      for (let rank = start; rank < start + len; rank += 1) {
        const list = byRank.get(rank);
        if (!list || list.length < 2) { ok = false; break; }
        cards.push(...list.slice(0, 2));
      }
      if (ok) add(cards);
    }
  }

  // 飞机：连续三张 + 可选单/对翅膀
  const tripleRanks = ranks.filter((rank) => rank <= 14 && byRank.get(rank).length >= 3);
  for (const run of consecutiveRuns(tripleRanks, 2)) {
    for (let len = 2; len <= run.length; len += 1) {
      for (let start = 0; start + len <= run.length; start += 1) {
        const body = run.slice(start, start + len);
        const bodyCards = body.flatMap((rank) => take(byRank, rank, 3));
        add(bodyCards);

        const singleWings = ranks
          .filter((rank) => !body.includes(rank) && byRank.get(rank).length >= 1)
          .slice(0, len);
        if (singleWings.length === len) {
          add([...bodyCards, ...singleWings.flatMap((rank) => take(byRank, rank, 1))]);
        }

        const pairWings = ranks
          .filter((rank) => !body.includes(rank) && byRank.get(rank).length >= 2)
          .slice(0, len);
        if (pairWings.length === len) {
          add([...bodyCards, ...pairWings.flatMap((rank) => take(byRank, rank, 2))]);
        }
      }
    }
  }

  // 四带二
  for (const rank of ranks) {
    const list = byRank.get(rank);
    if (list.length !== 4) continue;
    const quad = list.slice(0, 4);
    const singleKickers = ranks.filter((r) => r !== rank && byRank.get(r).length >= 1).slice(0, 2);
    if (singleKickers.length === 2) {
      add([...quad, ...singleKickers.flatMap((r) => take(byRank, r, 1))]);
    }
    const pairKickers = ranks.filter((r) => r !== rank && byRank.get(r).length >= 2).slice(0, 2);
    if (pairKickers.length === 2) {
      add([...quad, ...pairKickers.flatMap((r) => take(byRank, r, 2))]);
    }
  }

  return plays;
}

function playStrength(play) {
  if (play.combo.type === 'rocket') return 3;
  if (play.combo.type === 'bomb') return 2;
  return 1;
}

/** 候选排序：普通牌 → 炸弹 → 王炸；同类先小后大；同点数先短后长 */
export function sortPlays(plays) {
  return plays.slice().sort((a, b) => {
    const sa = playStrength(a);
    const sb = playStrength(b);
    if (sa !== sb) return sa - sb;
    if (a.combo.rank !== b.combo.rank) return a.combo.rank - b.combo.rank;
    if (a.cards.length !== b.cards.length) return a.cards.length - b.cards.length;
    return String(a.combo.type).localeCompare(String(b.combo.type));
  });
}

/** 找出所有能压过 lastCombo 的候选；lastCombo 为空即自由出牌 */
export function findPlays(hand, lastCombo = null) {
  const all = enumeratePlays(hand);
  const filtered = lastCombo ? all.filter((play) => canBeat(play.combo, lastCombo)) : all;
  return sortPlays(filtered);
}

/* ═══════════════════════ 叫地主 ═══════════════════════ */

function handStrength(hand) {
  let score = 0;
  const counts = countRanks(hand);
  for (const card of hand) {
    if (card.rank === 17) score += 7;
    else if (card.rank === 16) score += 5;
    else if (card.rank === 15) score += 2.5;
    else if (card.rank === 14) score += 1;
    else if (card.rank === 13) score += 0.4;
  }
  for (const count of counts.values()) {
    if (count === 4) score += 6;
  }
  if (counts.has(16) && counts.has(17)) score += 6;
  return score;
}

/** AI 是否叫地主：够强就叫，带一点随机避免每局一样 */
export function shouldCallLandlord(hand, rng = Math.random) {
  return handStrength(hand) + (rng() - 0.5) * 3 >= 8.5;
}

function assignLandlord(state, player) {
  state.landlord = player;
  state.phase = 'play';
  state.turn = player;
  state.lastPlay = null;
  state.passes = 0;
  state.hands[player] = sortHand([...state.hands[player], ...state.bottom]);
}

/**
 * 叫地主 / 不叫。
 * @returns {{ok:boolean, landlord?:number, redeal?:boolean, error?:string}}
 */
export function bidCall(state, player, call) {
  if (state.phase !== 'bid') return { ok: false, error: '不在叫地主阶段' };
  if (state.bidTurn !== player) return { ok: false, error: '还没轮到你叫地主' };

  state.bids[player] = Boolean(call);
  recordTableEvent(state, { type: call ? '叫地主' : '不叫', seat: player });
  if (call) {
    assignLandlord(state, player);
    return { ok: true, landlord: player };
  }

  state.bidTurn = (player + 1) % 3;
  if (state.bids.every((value) => value === false)) {
    return { ok: true, redeal: true };
  }
  return { ok: true };
}

/* ═══════════════════════ 出牌 / 过牌 ═══════════════════════ */

export function seatRole(state, player) {
  if (state.landlord === null) return null;
  return state.landlord === player ? LANDLORD : FARMER;
}

/** 两名农民是队友；地主不和任何人同队 */
export function isTeammate(state, a, b) {
  if (state.landlord === null || a === b) return false;
  return a !== state.landlord && b !== state.landlord;
}

/**
 * 出牌。cards 为手牌里的牌对象数组。
 * @returns {{ok:boolean, combo?:object, winner?:number, error?:string}}
 */
export function playCards(state, player, cards) {
  if (state.phase !== 'play') return { ok: false, error: '还没开始出牌' };
  if (state.turn !== player) return { ok: false, error: '还没轮到你' };
  if (!cards?.length) return { ok: false, error: '请先选牌' };

  const ids = new Set(cards.map((card) => card.id));
  const hand = state.hands[player];
  if (!cards.every((card) => hand.some((item) => item.id === card.id))) {
    return { ok: false, error: '选中的牌不在手牌里' };
  }

  const detected = detectCombo(cards);
  if (!detected) return { ok: false, error: '不是合法牌型' };
  if (state.lastPlay && !canBeat(detected, state.lastPlay.combo)) {
    return { ok: false, error: '压不过上一手' };
  }

  state.hands[player] = hand.filter((card) => !ids.has(card.id));
  state.lastPlay = { player, cards: cards.slice(), combo: detected };
  const playedIds = cards.map((card) => card.id);
  (state.history ??= []).push({ seat: player, cards: playedIds });
  recordTableEvent(state, { type: '出牌', seat: player, cards: playedIds });
  state.passes = 0;
  if (!Array.isArray(state.playCounts)) state.playCounts = [0, 0, 0];
  state.playCounts[player] = (state.playCounts[player] || 0) + 1;
  if (detected.type === 'bomb' || detected.type === 'rocket') {
    state.multiplier = (state.multiplier || 1) * 2;
  }
  state.preSpringMultiplier = state.multiplier || 1;

  if (!state.hands[player].length) {
    state.winner = player;
    state.phase = 'over';
    const isLandlordWin = player === state.landlord;
    const isSpring = isLandlordWin
      ? state.playCounts.every((count, seat) => seat === state.landlord || count === 0)
      : (state.playCounts[state.landlord] || 0) <= 1;
    state.spring = Boolean(isSpring);
    state.preSpringMultiplier = state.multiplier || 1;
    if (state.spring) {
      state.multiplier = state.preSpringMultiplier * 2;
    }
    return { ok: true, combo: detected, winner: player, spring: state.spring };
  }

  state.turn = (player + 1) % 3;
  return { ok: true, combo: detected };
}

/**
 * 不要。自由出牌时不允许过。
 * 两家都过之后清空上一手，由最后出牌的人重新领出。
 */
export function passTurn(state, player) {
  if (state.phase !== 'play') return { ok: false, error: '还没开始出牌' };
  if (state.turn !== player) return { ok: false, error: '还没轮到你' };
  if (!state.lastPlay) return { ok: false, error: '自由出牌不能过' };

  (state.history ??= []).push({ seat: player, cards: [] });
  recordTableEvent(state, { type: '不出', seat: player });
  state.passes += 1;
  if (state.passes >= 2) {
    state.lastPlay = null;
    state.passes = 0;
  }
  state.turn = (player + 1) % 3;
  return { ok: true };
}

/** 结算文案用的获胜方：地主 / 农民 */
export function winningSide(state) {
  if (state.winner === null) return null;
  return state.landlord === state.winner ? LANDLORD : FARMER;
}
