import { requestModelTurn, selectChatSeat } from '../../core/model-turn.js';
import { formatTableLog } from '../../core/table-log.mjs';
import { settingsStore } from '../../settings/settings-store.js';
import { handValue } from './rules.js';

export const PLAYER_SEATS = [0, 1, 3, 4];
export function getBlackjackAgent(seat, agents = settingsStore.get().blackjackAgents) {
  const slot = seat === 5 ? 'dealer' : String(PLAYER_SEATS.indexOf(seat) + 1);
  return agents.find((agent) => !agent.isDefault && agent.seat === slot);
}

let readLive;
export function setBlackjackInfoReader(reader) { readLive = reader; }
export function readBlackjackInfo(kind, context) { return readLive?.(kind, context); }

const quote = (value) => JSON.stringify(String(value));
const list = (values) => `[${values.join(', ')}]`;

export function formatBlackjackInfo(kind, view, seat, names, options) {
  if (kind === 'log') return formatTableLog(view.events, (i) => names[i], (event) =>
    event.type === 'action' && Array.isArray(event.items) ? list(event.items) : undefined);
  if (kind === 'hand') {
    const player = view.players.find((item) => item.seat === seat);
    if (!player) return '';
    const lines = [`角色: ${quote(names[seat])}`, `下注: ${player.bet}`, `剩余筹码: ${player.chips}`];
    if (player.cards.length) {
      const value = handValue(player.cards);
      lines.push(`手牌: ${list(player.cards)}`, `点数: ${value.total}`, `软牌: ${Boolean(value.soft)}`);
    } else lines.push('手牌: []');
    if (options) {
      lines.push(`本次可选: ${list(options.actions)}`);
      if (options.bet) lines.push(`下注范围: {最低: ${options.bet.min}, 最高: ${options.bet.max}, 步长: ${options.bet.step}}`);
      if (options.actions.includes('insure')) lines.push(`保险金额: ${options.insurance}`);
      if (options.actions.includes('double')) lines.push(`双倍需追加: ${player.bet}`);
    }
    return lines.join('\n');
  }
  const lines = [`阶段: ${view.phase}`];
  if (view.order.length) lines.push(`行动顺序: ${view.order.map((i) => quote(names[i])).join(' → ')}`);
  lines.push('庄家:', `  明牌: ${list(view.dealerCards)}`);
  if (view.dealerHidden) lines.push('  暗牌: 1张');
  else if (view.dealerCards.length) lines.push(`  点数: ${handValue(view.dealerCards).total}`);
  lines.push('座位:');
  for (const player of view.players) {
    const fields = [`下注: ${player.bet}`, `剩余筹码: ${player.chips}`, `状态: ${player.status}`];
    if (player.seat !== seat && player.cards.length) fields.push(`明牌: ${list(player.cards)}`, `点数: ${handValue(player.cards).total}`);
    lines.push(`  - 角色: ${quote(names[player.seat])}`, `    ${fields.join('\n    ')}`);
  }
  return lines.join('\n');
}

export function validateBlackjackAction(action, options) {
  const allowed = `本次可选 ${list(options.actions)}。`;
  if (!options.actions.includes(action.type)) return `当前阶段不能执行 ${JSON.stringify(action.type) ?? '未指定动作'}。${allowed}`;
  const fields = action.type === 'bet' ? ['actor', 'type', 'amount'] : ['actor', 'type'];
  const extra = Object.keys(action).filter((key) => !fields.includes(key));
  if (extra.length) return `${action.type} 不接受额外字段 ${extra.join(', ')}。${allowed}`;
  if (action.type === 'bet') {
    const { min, max, step } = options.bet;
    if (!Number.isSafeInteger(action.amount) || action.amount < min || action.amount > max || (action.amount - min) % step !== 0) {
      return `bet.amount 必须是 ${min} 到 ${max} 的整数，从 ${min} 起每档 ${step}；不会自动取整。${allowed}`;
    }
  }
  return '';
}

export function requestBlackjackAction({ seat, names, view, options, isCurrent, signal, chat }) {
  const { blackjackAgents } = settingsStore.get();
  const agent = getBlackjackAgent(seat, blackjackAgents);
  if (!agent || (!chat && !options?.actions.length)) return null;
  const speakers = [...PLAYER_SEATS, 5].map((i) => ({
    seat: i, name: names[i], id: getBlackjackAgent(i, blackjackAgents)?.id ?? `bj-seat-${i}`,
  }));
  const rules = options ? `21点。本次可选 ${list(options.actions)}。只有 bet 需要 amount，必须满足下列下注约束；hit 不指定摸到的牌，double 和 insure 由游戏计算金额。庄家按牌桌规则行动。${options.bet ? `下注至少 ${options.bet.min}，至多 ${options.bet.max}，步长 ${options.bet.step}。` : ''}` : '';
  return requestModelTurn({
    game: 'blackjack', agent, defaultAgent: blackjackAgents.find((item) => item.isDefault), name: names[seat],
    speakers, rules, isCurrent, signal, chat,
    retryHint: options ? `本次可选 ${list(options.actions)}。${options.bet ? `bet.amount 范围 ${options.bet.min}–${options.bet.max}，步长 ${options.bet.step}。` : ''}` : '',
    table: formatBlackjackInfo('table', view, seat, names, options),
    hand: formatBlackjackInfo('hand', view, seat, names, options),
    log: formatBlackjackInfo('log', view, seat, names, options),
    validateAction: (action) => validateBlackjackAction(action, options),
  });
}

export function requestBlackjackChat({ names, view, text, isCurrent, signal }) {
  const { blackjackAgents } = settingsStore.get();
  const seat = selectChatSeat(text, names, [...PLAYER_SEATS, 5], (i) => getBlackjackAgent(i, blackjackAgents), blackjackAgents.find((item) => item.isDefault));
  return seat === undefined ? null : requestBlackjackAction({ seat, names, view, isCurrent, signal, chat: text });
}
