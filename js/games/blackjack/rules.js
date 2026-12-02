/**
 * 21 点规则
 *
 * 纯函数，不碰 DOM。好处：能单独测、能复盘、以后搞联机能直接搬到服务端。
 */

/** 一张牌值多少点。A 先当 11，爆了再降成 1 */
export function cardValue(id) {
  const rank = id.slice(1);
  if (rank === 'A') return 11;
  if (['K', 'Q', 'J', '10'].includes(rank)) return 10;
  return Number(rank);
}

/**
 * 算一手牌的点数。
 *
 * @returns {{total:number, soft:boolean, bust:boolean, blackjack:boolean}}
 *   soft = 包含一张当 11 用的 A（“软 17”就是这个意思）
 */
export function handValue(ids) {
  let total = 0;
  let aces = 0;

  for (const id of ids) {
    const v = cardValue(id);
    total += v;
    if (v === 11) aces += 1;
  }

  // 爆了就把 A 从 11 降成 1，一次降 10
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  return {
    total,
    soft: aces > 0,
    bust: total > 21,
    blackjack: ids.length === 2 && total === 21,
  };
}

/**
 * 庄家是否要继续要牌。
 *
 * 标准规则：小于 17 必要；软 17（A+6）也要——
 * 这是赌场通行的 H17 规则，对庄家略有利。
 */
export function dealerShouldHit(ids) {
  const { total, soft } = handValue(ids);
  if (total < 17) return true;
  if (total === 17 && soft) return true;
  return false;
}

/**
 * 结算。
 *
 * @returns {{result:string, text:string, payout:number}}
 *   payout 是相对下注额的倍数：
 *     2.5 = 黑杰克（赔 3:2，连本带利）
 *     2   = 赢（赔 1:1）
 *     1   = 和（退本）
 *     0   = 输
 */
export function settle(playerIds, dealerIds) {
  const p = handValue(playerIds);
  const d = handValue(dealerIds);

  if (p.bust) return { result: 'bust', text: '爆牌', payout: 0 };

  if (p.blackjack && !d.blackjack) {
    return { result: 'blackjack', text: '黑杰克！', payout: 2.5 };
  }
  if (d.blackjack && !p.blackjack) {
    return { result: 'lose', text: '庄家黑杰克', payout: 0 };
  }
  if (p.blackjack && d.blackjack) {
    return { result: 'push', text: '和局', payout: 1 };
  }

  if (d.bust) return { result: 'win', text: '庄家爆牌，你赢！', payout: 2 };

  if (p.total > d.total) return { result: 'win', text: '你赢了！', payout: 2 };
  if (p.total < d.total) return { result: 'lose', text: '你输了', payout: 0 };
  return { result: 'push', text: '和局', payout: 1 };
}

/** 能不能加倍：只有头两张牌时可以 */
export function canDouble(ids, chips, bet) {
  return ids.length === 2 && chips >= bet;
}

/**
 * NPC 基础双倍策略。dealerUpCard 是荷官明牌 id。
 * 覆盖常见硬牌 9/10/11 与软 13–18；其余情况不双倍。
 */
export function shouldDouble(ids, dealerUpCard) {
  if (ids.length !== 2 || !dealerUpCard) return false;
  const hand = handValue(ids);
  const dealerRank = dealerUpCard.slice(1);
  const dealer = dealerRank === 'A' ? 11
    : ['K', 'Q', 'J', '10'].includes(dealerRank) ? 10 : Number(dealerRank);

  if (!hand.soft) {
    if (hand.total === 11) return dealer !== 11;
    if (hand.total === 10) return dealer >= 2 && dealer <= 9;
    if (hand.total === 9) return dealer >= 3 && dealer <= 6;
    return false;
  }

  if (hand.total === 18) return dealer >= 2 && dealer <= 6;
  if (hand.total === 17) return dealer >= 3 && dealer <= 6;
  if (hand.total === 15 || hand.total === 16) return dealer >= 4 && dealer <= 6;
  if (hand.total === 13 || hand.total === 14) return dealer === 5 || dealer === 6;
  return false;
}

/** 标准保险为原注的一半；本桌只有整数筹码，所以半注向上取整。 */
export function insuranceStake(bet) {
  return Math.ceil(Math.max(0, Number(bet) || 0) / 2);
}

/**
 * 精确支付失败时，选择下一枚应拆分的筹码。
 *
 * 面额按从大到小传入。先贪心预留可直接用于目标金额的筹码，再从未预留的
 * 筹码中选择最小面额，避免为了补少量尾数而从最高面额一路拆散整份资产。
 *
 * @param {number[]} values 从大到小排列的筹码面额
 * @param {Map<number, number>} availableCounts 各面额现有数量
 * @param {number} amount 需要支付的金额
 * @returns {number|null} 应拆分的筹码面额；没有可拆筹码时返回 null
 */
export function changeSourceValue(values, availableCounts, amount) {
  let remaining = Math.max(0, Math.floor(Number(amount) || 0));
  const reserved = new Map();

  function canPayExactly(index, rest) {
    if (rest === 0) return true;
    if (index >= values.length) return false;
    const value = values[index];
    const available = Math.max(0, Math.floor(availableCounts.get(value) || 0));
    const max = Math.min(available, Math.floor(rest / value));
    for (let count = max; count >= 0; count -= 1) {
      if (canPayExactly(index + 1, rest - value * count)) return true;
    }
    return false;
  }

  if (canPayExactly(0, remaining)) return null;

  // 先保护直接参与支付的部分。例如支付 13 时优先保留两枚 5。
  for (const value of values) {
    const available = Math.max(0, Math.floor(availableCounts.get(value) || 0));
    const count = Math.min(available, Math.floor(remaining / value));
    reserved.set(value, count);
    remaining -= count * value;
  }

  // 从最小的可拆面额向上找，只拆未被支付主体占用的筹码。
  for (let index = values.length - 2; index >= 0; index -= 1) {
    const value = values[index];
    const available = Math.max(0, Math.floor(availableCounts.get(value) || 0));
    if (available > (reserved.get(value) || 0)) return value;
  }
  return null;
}

/** 保险按 2:1 支付；返回值包含保险本金。 */
export function insurancePayout(stake, dealerBlackjack) {
  return dealerBlackjack ? Math.max(0, Number(stake) || 0) * 3 : 0;
}

/** 等额赔付把天然黑杰克锁定为 1:1，总返还为主注的两倍。 */
export function evenMoneySettlement(playerIds, bet) {
  if (!handValue(playerIds).blackjack) return null;
  return { result: 'win', text: '等额赔付', payout: 2, back: Math.max(0, Number(bet) || 0) * 2 };
}

/** 洗牌（Fisher–Yates） */
export function shuffle(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
