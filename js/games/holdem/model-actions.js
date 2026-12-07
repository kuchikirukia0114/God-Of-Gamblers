import { requestModelTurn, selectChatSeat } from '../../core/model-turn.js';
import { formatTableLog } from '../../core/table-log.mjs';
import { settingsStore } from '../../settings/settings-store.js';

export function holdemSeatAgent(seat, agents = settingsStore.get().agents) {
  return seat > 0 ? agents.find((agent) => !agent.isDefault && agent.seat === String(seat)) : null;
}

let readLive;
export function setHoldemInfoReader(reader) { readLive = reader; }
export function readHoldemInfo(kind, ctx) { return readLive?.(kind, ctx); }
const quote = (value) => JSON.stringify(String(value));
const list = (values) => `[${values.join(', ')}]`;

export function holdemOptions(player, currentBet, minRaise, bigBlind, hasOpponent) {
  const gap = Math.max(0, currentBet - player.streetBet);
  const call = Math.min(gap, player.chips);
  const max = player.streetBet + player.chips;
  const min = currentBet + Math.max(minRaise, bigBlind);
  const mayIncrease = hasOpponent && (!player.acted || gap >= minRaise);
  const type = currentBet === 0 ? 'bet_to' : 'raise_to';
  const actions = ['fold', gap > 0 ? 'call' : 'check'];
  if (mayIncrease && max >= min) actions.push(type);
  if (player.chips > 0 && (max <= currentBet || mayIncrease)) actions.push('all_in');
  return { actions, type, min, max, call, allIn: player.chips,
    closed: !mayIncrease && max > currentBet };
}

export function holdemLimits(options) {
  const bounds = options.actions.includes(options.type) ? `；${options.type} 的 to 为 ${options.min}–${options.max} 的整数` : '';
  return `可选 ${list(options.actions)}；跟注实付 ${options.call}${bounds}。`;
}

export function validateHoldemAction(action, options) {
  if (!options.actions.includes(action.type)) return `当前不能执行 ${JSON.stringify(action.type) ?? '该动作'}。${options.closed ? '本次不允许提高下注。' : ''}`;
  const raises = action.type === options.type;
  if (Object.keys(action).some((key) => !['actor', 'type'].includes(key) && !(raises && key === 'to'))) return '只允许 actor、type；开注或加注才填写 to。';
  if (raises && (!Number.isSafeInteger(action.to) || action.to < options.min || action.to > options.max)) {
    return `to 必须是 ${options.min} 到 ${options.max} 的整数，代表本街累计投入。`;
  }
  return '';
}

export function formatHoldemInfo(kind, view, seat, options) {
  if (kind === 'log') return formatTableLog(view.events, (i) => view.names[i] ?? '牌桌', (event) =>
    event.type === 'action' ? list(event.items) : undefined);
  if (kind === 'hand') {
    const lines = [`角色: ${quote(view.names[seat])}`, `底牌: ${list(view.hole)}`];
    if (options) {
      lines.push(`本次可选: ${list(options.actions)}`);
      if (options.actions.includes('call')) lines.push(`跟注需补: ${options.call}`);
      if (options.actions.includes(options.type)) lines.push(`${options.type === 'bet_to' ? '开注' : '加注'}到: {最低: ${options.min}, 最高: ${options.max}}`);
      if (options.actions.includes('all_in')) lines.push(`全下实付: ${options.allIn}`);
    }
    return lines.join('\n');
  }
  const lines = [`阶段: ${view.street}`, `公共牌: ${list(view.board)}`, `底池: ${view.pot}`, `本街最高注: ${view.currentBet}`];
  if (view.names[view.dealer]) lines.push(`按钮位: ${quote(view.names[view.dealer])}`);
  if (view.order.length) lines.push(`行动顺序: ${view.order.map((i) => quote(view.names[i])).join(' → ')}`);
  lines.push('座位:');
  for (const p of view.players) lines.push(`  - 角色: ${quote(view.names[p.id])}\n    剩余筹码: ${p.chips}\n    本街已投: ${p.streetBet}\n    本手已投: ${p.totalBet}\n    状态: ${p.folded ? '已弃牌' : p.allIn ? '已全下' : p.id === view.order[0] ? '行动中' : '在局'}`);
  return lines.join('\n');
}

export function requestHoldemAction({ view, seat, options, isCurrent, signal, chat }) {
  const { agents } = settingsStore.get();
  const agent = holdemSeatAgent(seat, agents);
  if (!agent) return null;
  const speakers = view.names.flatMap((name, i) => i === 0 ? [] : [{ seat: i, name, id: holdemSeatAgent(i, agents)?.id ?? `holdem-seat-${i}` }]);
  return requestModelTurn({
    game: 'holdem', agent, defaultAgent: agents.find((item) => item.isDefault), name: view.names[seat], speakers, isCurrent, signal, chat,
    rules: `无限注德州。只有 bet_to 和 raise_to 填 to，表示本街累计投入而不是这次实付。由游戏计算跟注和全下的扣款。${options ? holdemLimits(options) : ''}`,
    retryHint: options ? holdemLimits(options) : '',
    table: formatHoldemInfo('table', view, seat, options), hand: formatHoldemInfo('hand', view, seat, options),
    log: formatHoldemInfo('log', view, seat, options), validateAction: (action) => validateHoldemAction(action, options),
  });
}

export function requestHoldemChat({ getView, text, isCurrent, signal }) {
  const { agents } = settingsStore.get();
  const names = getView(0).names;
  const seat = selectChatSeat(text, names, [1, 2, 3, 4, 5, 6], (i) => holdemSeatAgent(i, agents), agents.find((item) => item.isDefault));
  return seat === undefined ? null : requestHoldemAction({ view: getView(seat), seat, isCurrent, signal, chat: text });
}
