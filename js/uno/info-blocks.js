import { formatTableLog } from '../core/table-log.mjs';

const seats = [0, 1, 2, 3];
const colors = { red: '红', yellow: '黄', green: '绿', blue: '蓝' };
const faces = {
  skip: '跳过', reverse: '反转', draw2: '+2', draw4: '+4', 'skip-everyone': '跳过全员',
  'discard-all': '同色全弃', wild: '万能牌', wild4: '万能+4', 'wild-reverse-four': '万能反转+4',
  wild6: '万能+6', wild10: '万能+10', 'wild-roulette': '色轮',
};
const quote = (value) => JSON.stringify(String(value));
const cardLabel = (card) => `${colors[card.color] ?? ''}${faces[card.value] ?? card.value}`;
let readLive;

export function setUnoInfoReader(reader) { readLive = reader; }
export function readUnoInfo(kind, ctx = {}) {
  return ctx.preview === true && kind !== 'log' ? preview[kind] : readLive?.(kind, ctx);
}

function formatAction(event, label) {
  switch (event.type) {
    case 'play': return `${cardLabel(event.card)}${event.chosenColor ? `，选${colors[event.chosenColor]}` : ''}`;
    case 'draw': return `摸 ${event.count} 张`;
    case 'penalty': return `罚抽 ${event.count} 张`;
    case 'pass': return '摸牌后结束回合';
    case 'roulette': return `色轮选${colors[event.color]}，摸 ${event.count} 张`;
    case 'swap': return `与${label(event.target)}换牌`;
    case 'pass-all': return '触发全员传牌';
    case 'discard-all': return `同色全弃，共出 ${event.count} 张`;
    case 'knockout': return '淘汰';
    default: return undefined;
  }
}

export function formatUnoLog(events, names) {
  const label = (seat) => names.filter((name) => name === names[seat]).length > 1
    ? `${names[seat]}（${seat}号位）` : names[seat];
  return formatTableLog(events, label, (event, seatLabel) => {
    const action = formatAction(event, seatLabel);
    return action ? quote(action) : undefined;
  });
}

export function formatUnoInfo(kind, state, viewer, names, { includeIds = false, includeSeats = false } = {}) {
  if (!seats.includes(viewer)) return;
  const label = (seat) => names.filter((name) => name === names[seat]).length > 1
    ? `${names[seat]}（${seat}号位）` : names[seat];
  if (kind === 'hand') {
    const hand = state.hands[viewer];
    const describe = (card) => includeIds ? `${cardLabel(card)} #${card.id}` : cardLabel(card);
    const lines = [`你的手牌: [${hand.map((card) => quote(describe(card))).join(', ')}]`];
    const drawn = state.turn === viewer && state.drawn != null ? hand.find((card) => card.id === state.drawn) : null;
    if (drawn) lines.push(`刚摸到: ${quote(describe(drawn))}`);
    return lines.join('\n');
  }
  if (kind === 'log') return formatUnoLog(state.tableLog ?? [], names);
  if (kind !== 'table') return;

  const lines = [`模式: ${state.mode === 'nomercy' ? 'No Mercy' : '经典'}`];
  if (state.winner == null) {
    const order = seats.map((offset) => (state.turn + offset * state.direction + seats.length) % seats.length)
      .filter((seat) => !state.eliminated?.[seat]);
    if (order.length) lines.push(`出牌顺序: ${quote([...order, order[0]].map(label).join(' → '))}`);
    if (state.awaitingRoulette) lines.push(`等待色轮选色: ${quote(label(state.turn))}`);
  } else {
    lines.push(`获胜: ${quote(label(state.winner))}`);
  }
  const players = seats.map((seat) => `${quote(includeSeats ? `${seat}号位 ${names[seat]}` : label(seat))}: ${quote(state.eliminated?.[seat] ? '已淘汰' : `${state.hands[seat].length}张`)}`);
  lines.push(`各家: {${players.join(', ')}}`);
  const top = state.discard.at(-1);
  if (top) lines.push(`桌面牌: ${quote(cardLabel(top))}`);
  if (state.color && !state.awaitingRoulette) lines.push(`当前颜色: ${colors[state.color]}`);
  if (state.pendingPenalty > 0) {
    lines.push(`待罚抽: ${state.pendingPenalty}张`, `最低叠加: ${quote(`+${state.pendingMinPenalty}`)}`);
  }
  return lines.join('\n');
}

const sampleNames = ['玩家', '赫敏', '罗恩', '德拉科'];
const sample = {
  mode: 'standard', turn: 3, direction: 1, winner: null, color: 'yellow',
  discard: [{ color: 'yellow', value: '3' }],
  hands: [Array(5), Array(3), Array(1), [
    { color: 'yellow', value: '9' }, { color: 'blue', value: '3' },
    { color: 'red', value: 'skip' }, { color: null, value: 'wild' },
  ]],
  tableLog: [
    { type: 'play', seat: 0, card: { color: 'red', value: '7' } },
    { type: 'speech', seat: 1, text: '先跟红色。' },
    { type: 'play', seat: 1, card: { color: 'red', value: '3' } },
    { type: 'play', seat: 2, card: { color: 'yellow', value: '3' } },
  ],
};
const preview = Object.fromEntries(['table', 'hand', 'log'].map((kind) => [kind, formatUnoInfo(kind, sample, 3, sampleNames)]));
