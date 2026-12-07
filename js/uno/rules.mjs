import { recordTableEvent } from '../core/table-log.mjs';

export const COLORS = ['red', 'yellow', 'green', 'blue'];
export const MERCY_BURST_LIMIT = 25;

const PENALTY_VALUES = {
  draw2: 2,
  draw4: 4,
  wild4: 4,
  'wild-reverse-four': 4,
  wild6: 6,
  wild10: 10,
};

export function penaltyOf(card) {
  return card ? (PENALTY_VALUES[card.value] ?? 0) : 0;
}

export function deck(mode = 'standard') {
  let id = 0;
  const cards = [];
  if (mode === 'nomercy') {
    const COLOR_COUNTS = [
      ['0', 2], ['1', 2], ['2', 2], ['3', 2], ['4', 2],
      ['5', 2], ['6', 2], ['7', 2], ['8', 2], ['9', 2],
      ['skip', 3], ['reverse', 3], ['draw2', 3], ['draw4', 2],
      ['skip-everyone', 2], ['discard-all', 3],
    ];
    for (const color of COLORS) {
      for (const [value, count] of COLOR_COUNTS) {
        for (let i = 0; i < count; i++) cards.push({ id: id++, color, value, mercy: true });
      }
    }
    const WILD_COUNTS = [
      ['wild-reverse-four', 8],
      ['wild6', 4],
      ['wild10', 4],
      ['wild-roulette', 8],
    ];
    for (const [value, count] of WILD_COUNTS) {
      for (let i = 0; i < count; i++) cards.push({ id: id++, color: null, value, mercy: true });
    }
    return cards;
  }
  for (const color of COLORS) {
    cards.push({ id: id++, color, value: '0' });
    for (const value of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2']) {
      for (let i = 0; i < 2; i++) cards.push({ id: id++, color, value });
    }
  }
  for (const value of ['wild', 'wild4']) {
    for (let i = 0; i < 4; i++) cards.push({ id: id++, color: null, value });
  }
  return cards;
}

export function shuffle(cards, rng = Math.random) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export function createGame(rng = Math.random, options = {}) {
  if (rng && typeof rng === 'object') {
    options = rng;
    rng = options.rng ?? Math.random;
  }
  const mode = options.mode === 'nomercy' ? 'nomercy' : 'standard';
  const pile = shuffle(deck(mode), rng);
  const hands = Array.from({ length: 4 }, () => []);
  for (let i = 0; i < 7; i++) for (const hand of hands) hand.push(pile.pop());
  // Numeric opening (excluding 0/7 in No Mercy so opening doesn't trigger swap/pass).
  const index = pile.findIndex(c => mode === 'nomercy' ? /^[1-689]$/.test(c.value) : /^\d$/.test(c.value));
  const top = pile.splice(index >= 0 ? index : 0, 1)[0];
  return {
    mode,
    pile,
    hands,
    discard: [top],
    color: top.color ?? 'red',
    turn: 0,
    direction: 1,
    winner: null,
    drawn: null,
    pendingPenalty: 0,
    pendingMinPenalty: 0,
    awaitingRoulette: false,
    eliminated: [false, false, false, false],
    burstQueue: [],
    cueQueue: [],
    log: ['每人7张，你先出牌。'],
    rng,
  };
}

function emitCue(s, cue) {
  if (!s.cueQueue) s.cueQueue = [];
  s.cueQueue.push(cue);
  if (['swap', 'pass-all', 'knockout', 'discard-all'].includes(cue.type)) recordTableEvent(s, cue);
}

export function playable(state, card, player = state.turn) {
  if (state.winner !== null || player !== state.turn || !card) return false;
  if (state.eliminated?.[player]) return false;
  if (state.awaitingRoulette) return false;
  if (state.drawn !== null && card.id !== state.drawn) return false;
  if (state.mode === 'nomercy' && state.pendingPenalty > 0) {
    const p = penaltyOf(card);
    return p > 0 && p >= state.pendingMinPenalty;
  }
  if (card.value === 'wild4' && state.mode !== 'nomercy') {
    return !state.hands[player].some(c => c.color === state.color);
  }
  return !card.color || card.color === state.color || card.value === state.discard.at(-1).value;
}

function note(s, text) {
  s.log.push(text);
  s.log = s.log.slice(-8);
}

function take(s, player, n) {
  const before = s.hands[player].length;
  for (let i = 0; i < n; i++) {
    if (!s.pile.length && s.discard.length > 1) {
      const top = s.discard.pop();
      s.pile = shuffle(s.discard, s.rng);
      s.discard = [top];
    }
    if (!s.pile.length) break;
    s.hands[player].push(s.pile.pop());
  }
  return s.hands[player].length - before;
}

function takePenalty(s, seat, total) {
  recordTableEvent(s, { type: 'penalty', seat, count: take(s, seat, total) });
}

export function checkMercyBurst(s) {
  if (s.mode !== 'nomercy') return [];
  if (!s.eliminated) s.eliminated = [false, false, false, false];
  if (!s.burstQueue) s.burstQueue = [];
  const newlyBurst = [];
  for (let p = 0; p < 4; p++) {
    if (!s.eliminated[p] && s.hands[p].length >= MERCY_BURST_LIMIT) {
      const burstCards = s.hands[p].splice(0, s.hands[p].length);
      s.eliminated[p] = true;
      // Return burst cards to the bottom of the draw pile so card conservation holds.
      s.pile.unshift(...burstCards);
      const evt = { seat: p, cards: burstCards };
      s.burstQueue.push(evt);
      newlyBurst.push(evt);
      emitCue(s, { type: 'knockout', seat: p, count: burstCards.length });
      note(s, `${p === 0 ? '你' : `玩家${p}`}达到${burstCards.length}张（≥25）爆牌出局！`);
    }
  }
  const alive = [0, 1, 2, 3].filter(p => !s.eliminated[p]);
  if (alive.length === 1 && s.winner === null) {
    s.winner = alive[0];
    s.drawn = null;
    s.pendingPenalty = 0;
    s.pendingMinPenalty = 0;
    s.awaitingRoulette = false;
  }
  return newlyBurst;
}

function next(s, steps = 1) {
  const elim = s.eliminated ?? [false, false, false, false];
  const aliveCount = elim.filter(x => !x).length;
  if (aliveCount <= 1) {
    s.drawn = null;
    return;
  }
  let cur = s.turn;
  for (let step = 0; step < steps; step++) {
    for (let guard = 0; guard < 4; guard++) {
      cur = (cur + s.direction + 4) % 4;
      if (!elim[cur]) break;
    }
  }
  s.turn = cur;
  s.drawn = null;
}

// No Mercy: without a stackable + card, automatically apply the penalty and skip turn (no TAKE +N button).
function settleAutoPenaltyIfNoStack(s) {
  while (s.mode === 'nomercy' && s.winner === null && s.pendingPenalty > 0) {
    const canStack = s.hands[s.turn].some(c => penaltyOf(c) >= s.pendingMinPenalty);
    if (canStack) break;
    const victim = s.turn;
    const total = s.pendingPenalty;
    s.pendingPenalty = 0;
    s.pendingMinPenalty = 0;
    takePenalty(s, victim, total);
    emitCue(s, { type: 'settle-penalty', seat: victim, total });
    note(s, `${victim === 0 ? '你' : `电脑${victim}`}无可叠加+牌，自动罚抽${total}张并跳过`);
    checkMercyBurst(s);
    if (s.winner !== null) break;
    next(s, 1);
  }
}

export function resolveRoulette(s, color) {
  if (!s.awaitingRoulette || !COLORS.includes(color)) return false;
  const victim = s.turn;
  s.color = color;
  s.awaitingRoulette = false;
  let drawnCount = 0;
  while (true) {
    const before = s.hands[victim].length;
    take(s, victim, 1);
    if (s.hands[victim].length === before) break;
    drawnCount++;
    const last = s.hands[victim].at(-1);
    if (s.hands[victim].length >= MERCY_BURST_LIMIT || last.color === color) break;
  }
  note(s, `${victim === 0 ? '你' : `电脑${victim}`}选了${color}，轮盘翻抽${drawnCount}张`);
  recordTableEvent(s, { type: 'roulette', seat: victim, color, count: drawnCount });
  emitCue(s, { type: 'roulette', seat: victim, color, count: drawnCount });
  checkMercyBurst(s);
  if (s.winner === null) next(s, 1);
  return true;
}

export function play(s, id, color, swapTarget = null) {
  const hand = s.hands[s.turn];
  const i = hand.findIndex(c => c.id === id);
  const card = hand[i];
  if (!playable(s, card)) return false;
  const needsWildColor = !card.color && card.value !== 'wild-roulette';
  if (needsWildColor && !COLORS.includes(color)) return false;
  const player = s.turn;
  const aliveOpponents = [0, 1, 2, 3].filter(p => p !== player && !s.eliminated?.[p]);
  if (s.mode === 'nomercy' && card.value === '7') {
    if (swapTarget === null || !aliveOpponents.includes(swapTarget)) {
      swapTarget = aliveOpponents.sort((a, b) => s.hands[a].length - s.hands[b].length)[0] ?? null;
    }
  }
  hand.splice(i, 1);
  s.discard.push(card);
  recordTableEvent(s, { type: 'play', seat: player, card: { color: card.color, value: card.value }, chosenColor: needsWildColor ? color : null });
  if (card.value !== 'wild-roulette') {
    s.color = card.color ?? color;
  }
  note(s, `${player === 0 ? '你' : `电脑${player}`}打出${card.color ?? (color || '轮盘')} ${card.value}${hand.length === 1 ? ' · UNO!' : ''}`);

  if (s.mode === 'nomercy') {
    // Discard All: drop all remaining cards of the same color from this hand.
    if (card.value === 'discard-all' && card.color) {
      const extras = hand.filter(c => c.color === card.color);
      for (const extra of extras) {
        const idx = hand.findIndex(c => c.id === extra.id);
        if (idx >= 0) {
          hand.splice(idx, 1);
          s.discard.push(extra);
        }
      }
      emitCue(s, { type: 'discard-all', seat: player, color: card.color, count: extras.length + 1 });
    }
    // 0 Pass: everyone alive passes their hand in the play direction.
    if (card.value === '0' && hand.length > 0) {
      const alive = [0, 1, 2, 3].filter(p => !s.eliminated?.[p]);
      if (alive.length > 1) {
        const copy = s.hands.map(h => h.slice());
        for (let k = 0; k < alive.length; k++) {
          const from = alive[k];
          const to = alive[(k + (s.direction > 0 ? 1 : -1) + alive.length) % alive.length];
          s.hands[to] = copy[from];
        }
        emitCue(s, { type: 'pass-all', seat: player, direction: s.direction, alive: alive.slice() });
      }
    }
    // 7 Swap: swap hands with the chosen opponent.
    if (card.value === '7' && s.hands[player].length > 0 && swapTarget !== null) {
      const tmp = s.hands[player];
      s.hands[player] = s.hands[swapTarget];
      s.hands[swapTarget] = tmp;
      emitCue(s, { type: 'swap', seat: player, target: swapTarget });
    }
    if (card.value === 'reverse' || card.value === 'wild-reverse-four') {
      s.direction *= -1;
      emitCue(s, { type: card.value === 'wild-reverse-four' ? 'reverse4' : 'reverse', seat: player, color: s.color });
    }
    if (!s.hands[player].length) {
      s.winner = player;
      s.drawn = null;
      s.pendingPenalty = 0;
      s.pendingMinPenalty = 0;
      s.awaitingRoulette = false;
      return true;
    }
    const pVal = penaltyOf(card);
    if (pVal > 0) {
      s.pendingPenalty += pVal;
      s.pendingMinPenalty = Math.max(s.pendingMinPenalty, pVal);
      emitCue(s, { type: 'stack', seat: player, add: pVal, total: s.pendingPenalty, color: s.color });
      next(s, 1);
      settleAutoPenaltyIfNoStack(s);
      return true;
    }
    if (card.value === 'wild-roulette') {
      next(s, 1);
      s.awaitingRoulette = true;
      return true;
    }
    if (card.value === 'skip-everyone') {
      emitCue(s, { type: 'skip-all', seat: player, color: s.color });
      s.drawn = null;
      return true;
    }
    if (card.value === 'skip') {
      const skipped = (player + s.direction + 4) % 4;
      emitCue(s, { type: 'skip', seat: skipped, actor: player, color: s.color });
    } else if (needsWildColor) {
      emitCue(s, { type: 'wild-color', seat: player, color: s.color });
    }
    next(s, card.value === 'skip' ? 2 : 1);
    return true;
  }

  // Standard mode (100% preserved).
  if (card.value === 'reverse') {
    s.direction *= -1;
    emitCue(s, { type: 'reverse', seat: player, color: s.color });
  }
  if (card.value === 'draw2' || card.value === 'wild4') {
    const victim = (player + s.direction + 4) % 4;
    const n = card.value === 'draw2' ? 2 : 4;
    takePenalty(s, victim, n);
    emitCue(s, { type: 'settle-penalty', seat: victim, total: n, color: s.color });
    note(s, `电脑/玩家${victim}抽${n}张并跳过`);
  } else if (card.value === 'skip') {
    const skipped = (player + s.direction + 4) % 4;
    emitCue(s, { type: 'skip', seat: skipped, actor: player, color: s.color });
  } else if (needsWildColor) {
    emitCue(s, { type: 'wild-color', seat: player, color: s.color });
  }
  if (!hand.length) {
    s.winner = player;
    s.drawn = null;
    return true;
  }
  next(s, ['skip', 'draw2', 'wild4'].includes(card.value) ? 2 : 1);
  return true;
}

export function draw(s) {
  if (s.winner !== null || s.drawn !== null || s.awaitingRoulette) return false;
  if (s.mode === 'nomercy' && s.pendingPenalty > 0) {
    const victim = s.turn;
    const total = s.pendingPenalty;
    s.pendingPenalty = 0;
    s.pendingMinPenalty = 0;
    takePenalty(s, victim, total);
    emitCue(s, { type: 'settle-penalty', seat: victim, total });
    checkMercyBurst(s);
    if (s.winner === null) next(s, 1);
    return true;
  }
  const hand = s.hands[s.turn];
  const before = hand.length;
  take(s, s.turn, 1);
  if (hand.length === before) {
    note(s, '牌堆耗尽，跳过本回合。');
    next(s);
    return true;
  }
  recordTableEvent(s, { type: 'draw', seat: s.turn, count: hand.length - before });
  if (s.mode === 'nomercy' && hand.length >= MERCY_BURST_LIMIT) {
    checkMercyBurst(s);
    if (s.winner === null) next(s, 1);
    return true;
  }
  s.drawn = hand.at(-1).id;
  if (!playable(s, hand.at(-1))) {
    note(s, '抽到的牌不能出，回合结束。');
    next(s);
  }
  return true;
}

export function pass(s) {
  if (s.winner !== null || s.drawn === null) return false;
  recordTableEvent(s, { type: 'pass', seat: s.turn });
  next(s);
  return true;
}

export function aiStep(s) {
  if (s.turn === 0 || s.winner !== null) return false;
  const hand = s.hands[s.turn];
  if (s.awaitingRoulette) {
    const bestColor = COLORS.slice().sort((a, b) => hand.filter(c => c.color === b).length - hand.filter(c => c.color === a).length)[0];
    return resolveRoulette(s, bestColor);
  }
  if (s.mode === 'nomercy' && s.pendingPenalty > 0) {
    const stackOptions = hand.filter(c => playable(s, c));
    if (!stackOptions.length) {
      settleAutoPenaltyIfNoStack(s);
      return true;
    }
    stackOptions.sort((a, b) => penaltyOf(a) - penaltyOf(b));
    const card = stackOptions[0];
    const color = COLORS.slice().sort((a, b) => hand.filter(c => c.color === b).length - hand.filter(c => c.color === a).length)[0];
    return play(s, card.id, color);
  }
  const options = hand.filter(c => playable(s, c));
  if (!options.length && s.drawn === null) {
    draw(s);
    return true;
  }
  if (!options.length) {
    pass(s);
    return true;
  }
  options.sort((a, b) => Number(!a.color) - Number(!b.color));
  const card = options[0];
  const color = COLORS.slice().sort((a, b) => hand.filter(c => c.color === b).length - hand.filter(c => c.color === a).length)[0];
  const target = [0, 1, 2, 3].filter(p => p !== s.turn && !s.eliminated?.[p]).sort((a, b) => s.hands[a].length - s.hands[b].length)[0];
  return play(s, card.id, color, target);
}
