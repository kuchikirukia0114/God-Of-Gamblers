import { createDeck, RANK_LABELS } from './rules.mjs';
import { formatTableLog } from '../core/table-log.mjs';

const deck = createDeck();
const yamlString = (value) => JSON.stringify(String(value));
const cards = (ids) => `[${ids.join(', ')}]`;
const seats = [0, 1, 2];
let readLive = null;

export function setDoudizhuInfoReader(reader) {
  readLive = reader;
}

export function readDoudizhuInfo(kind, ctx = {}) {
  return readLive?.(kind, ctx);
}

export function formatDoudizhuLog(events, names) {
  const seatLabel = (seat) => {
    const name = names[seat];
    return names.filter((item) => item === name).length > 1 ? `${name}（${seat}号位）` : name;
  };
  return formatTableLog(events, seatLabel, (event) => {
    if (event.type === '出牌') return cards(event.cards);
    if (event.type === '不出') return '[pass]';
    if (event.type === '叫地主' || event.type === '不叫') return event.type;
  });
}

export function formatDoudizhuInfo(kind, state, viewer, names, { bottomRevealed = false } = {}) {
  if (!seats.includes(viewer) || !['bid', 'play', 'over'].includes(state.phase)) return;
  const bidding = state.phase === 'bid';
  const hand = state.hands[viewer].map((card) => card.id);
  if (kind === 'hand') return `你的手牌: ${cards(hand)}`;

  const seatLabel = (seat) => {
    const name = names[seat];
    return names.filter((item) => item === name).length > 1 ? `${name}（${seat}号位）` : name;
  };
  if (kind === 'log') return formatDoudizhuLog(state.tableLog ?? [], names);
  if (kind !== 'table') return;
  const orderFrom = (seat) => seats.map((offset) => (seat + offset) % seats.length);
  const lines = [`阶段: ${bidding ? '叫地主' : state.phase === 'over' ? '结算' : '出牌'}`];
  if (bidding) {
    // 叫牌不循环，只列尚未表态的座位；有人叫就立即定地主。
    const pending = orderFrom(state.bidTurn).filter((seat) => state.bids[seat] == null);
    if (pending.length) lines.push(`叫牌顺序: ${yamlString(pending.map(seatLabel).join(' → '))}`);
    return lines.join('\n');
  }

  if (state.phase === 'play') {
    const order = [...orderFrom(state.turn), state.turn].map(seatLabel);
    lines.push(`出牌顺序: ${yamlString(order.join(' → '))}`);
  }

  const players = seats.map((seat) => `${yamlString(names[seat])}: ${yamlString(`${seat === state.landlord ? '地主' : '农民'}·剩${state.hands[seat].length}张`)}`);
  // 名字可能相同，改成逐项列表，避免 YAML 映射键互相覆盖。
  if (new Set(names).size !== seats.length) {
    lines.push('各家:');
    for (const [seat, player] of players.entries()) lines.push(`  - {座位: ${seat}, ${player}}`);
  } else {
    lines.push(`各家: {${players.join(', ')}}`);
  }
  if (bottomRevealed) lines.push(`已亮底牌: ${cards(state.bottom.map((card) => card.id))}`);

  // 只从整副牌扣除本席手牌和公开打出的牌，不读取其他席的牌面。
  // 已亮底牌进了地主手里，若未打出仍算在余牌里，不再额外扣一次。
  const history = state.history;
  const known = new Set(hand);
  for (const move of history) for (const id of move.cards) known.add(id);
  const counts = new Map();
  for (const card of deck) {
    if (!known.has(card.id)) counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  }
  const remaining = [...counts].sort(([a], [b]) => b - a)
    .map(([rank, count]) => `${yamlString(RANK_LABELS[rank])}: ${count}`);
  lines.push(`场外余牌: {${remaining.join(', ')}}`);
  return lines.join('\n');
}
