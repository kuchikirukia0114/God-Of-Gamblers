/**
 * 德州扑克规则
 *
 * 纯函数，不碰页面：
 *   · 7 张牌选出最好的 5 张
 *   · 完整牌型比较
 *   · 主池 / 边池拆分
 *
 * 评分格式：{ category, kickers, name, best }
 * category 越大越强；同类逐项比较 kickers。
 */

const RANK_VALUE = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
  '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
};

const CATEGORY_NAME = [
  '高牌', '一对', '两对', '三条', '顺子',
  '同花', '葫芦', '四条', '同花顺',
];

/** 将 'H10' 解析成 { suit:'H', rank:10 } */
export function parseCard(id) {
  const suit = id[0];
  const rank = RANK_VALUE[id.slice(1)];
  if (!'SHDC'.includes(suit) || !rank) throw new Error(`无效牌 id：${id}`);
  return { id, suit, rank };
}

/** 评估恰好五张牌 */
export function evaluate5(ids) {
  if (ids.length !== 5) throw new Error('evaluate5 需要正好五张牌');

  const cards = ids.map(parseCard);
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const straightHigh = getStraightHigh(ranks);

  /** 点数 → 张数 */
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);

  /** 先按张数降序，再按点数降序 */
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  let category;
  let kickers;

  if (flush && straightHigh) {
    category = 8;
    kickers = [straightHigh];
  } else if (groups[0][1] === 4) {
    category = 7;
    kickers = [groups[0][0], groups[1][0]];
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    category = 6;
    kickers = [groups[0][0], groups[1][0]];
  } else if (flush) {
    category = 5;
    kickers = ranks;
  } else if (straightHigh) {
    category = 4;
    kickers = [straightHigh];
  } else if (groups[0][1] === 3) {
    category = 3;
    kickers = [groups[0][0], ...groups.slice(1).map((g) => g[0]).sort((a, b) => b - a)];
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    const pairs = [groups[0][0], groups[1][0]].sort((a, b) => b - a);
    category = 2;
    kickers = [...pairs, groups.find((g) => g[1] === 1)[0]];
  } else if (groups[0][1] === 2) {
    category = 1;
    kickers = [groups[0][0], ...groups.slice(1).map((g) => g[0]).sort((a, b) => b - a)];
  } else {
    category = 0;
    kickers = ranks;
  }

  return {
    category,
    kickers,
    name: category === 8 && kickers[0] === 14 ? '皇家同花顺' : CATEGORY_NAME[category],
    best: [...ids],
  };
}

/**
 * 从 5~7 张牌中选出最好的五张。
 * 七张最多 21 种组合，直接穷举更可靠，也足够快。
 */
export function evaluate(ids) {
  if (ids.length < 5 || ids.length > 7) throw new Error('evaluate 需要 5~7 张牌');

  let best = null;
  for (const five of combinations(ids, 5)) {
    const score = evaluate5(five);
    if (!best || compareScores(score, best) > 0) best = score;
  }
  return best;
}

/** 比较两个评分：正数 a 强，负数 b 强，0 平手 */
export function compareScores(a, b) {
  if (a.category !== b.category) return a.category - b.category;
  const n = Math.max(a.kickers.length, b.kickers.length);
  for (let i = 0; i < n; i += 1) {
    const d = (a.kickers[i] ?? 0) - (b.kickers[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * 找赢家，允许多人平分。
 * @param {Array<{id:number|string,cards:string[]}>} entries
 */
export function findWinners(entries) {
  let best = null;
  const winners = [];

  for (const e of entries) {
    const score = evaluate(e.cards);
    const cmp = best ? compareScores(score, best) : 1;
    if (cmp > 0) {
      best = score;
      winners.length = 0;
      winners.push({ ...e, score });
    } else if (cmp === 0) {
      winners.push({ ...e, score });
    }
  }

  return winners;
}

/**
 * 根据每人整手牌累计投入拆主池与边池。
 *
 * @param {Array<{id:number|string,totalBet:number,folded:boolean}>} players
 * @returns {Array<{amount:number,eligible:Array<number|string>}>}
 */
export function buildPots(players) {
  const levels = [...new Set(players.map((p) => p.totalBet).filter((v) => v > 0))]
    .sort((a, b) => a - b);

  const pots = [];
  let previous = 0;

  for (const level of levels) {
    const contributors = players.filter((p) => p.totalBet >= level);
    const amount = (level - previous) * contributors.length;
    if (amount > 0) {
      pots.push({
        amount,
        eligible: contributors.filter((p) => !p.folded).map((p) => p.id),
      });
    }
    previous = level;
  }

  return pots;
}

/** 手牌的粗略强度 0~1，给本地 AI 做决策，不是精确胜率 */
export function estimateStrength(hole, board = []) {
  const all = [...hole, ...board];

  if (all.length >= 5) {
    const s = evaluate(all);
    // 类别占大头，踢脚只做细调
    return Math.min(1, s.category / 8 + (s.kickers[0] ?? 0) / 100);
  }

  const [a, b] = hole.map(parseCard);
  const high = Math.max(a.rank, b.rank);
  const low = Math.min(a.rank, b.rank);
  const pair = a.rank === b.rank;
  const suited = a.suit === b.suit;
  const connected = Math.abs(a.rank - b.rank) <= 2;

  let v = (high + low) / 35;
  if (pair) v += .22 + high / 70;
  if (suited) v += .06;
  if (connected) v += .04;
  if (high === 14) v += .07;
  return Math.max(.05, Math.min(.95, v));
}

/** A2345 的顺顶是 5，不是 A */
function getStraightHigh(sortedRanks) {
  const unique = [...new Set(sortedRanks)];
  if (unique.includes(14)) unique.push(1);
  unique.sort((a, b) => b - a);

  for (let i = 0; i <= unique.length - 5; i += 1) {
    if (unique[i] - unique[i + 4] === 4) return unique[i];
  }
  return 0;
}

function combinations(arr, n) {
  const out = [];
  const pick = [];

  function walk(start) {
    if (pick.length === n) {
      out.push([...pick]);
      return;
    }
    for (let i = start; i <= arr.length - (n - pick.length); i += 1) {
      pick.push(arr[i]);
      walk(i + 1);
      pick.pop();
    }
  }

  walk(0);
  return out;
}
