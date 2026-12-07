import { requestModelTurn, selectChatSeat } from '../core/model-turn.js';
import { settingsStore } from '../settings/settings-store.js';
import { getUnoSeatAgent } from './players.js';
import { formatUnoInfo } from './info-blocks.js';
import { COLORS, playable, play, draw, pass, resolveRoulette } from './rules.mjs';

export function validateUnoAction(state, seat, action) {
  if (state.winner !== null || state.turn !== seat || state.eliminated?.[seat]) return '不是你的行动回合。';
  if (state.awaitingRoulette) return action.type === 'choose_roulette_color' && COLORS.includes(action.color)
    ? null : '色轮阶段只可用 choose_roulette_color 并指定 red、yellow、green 或 blue。';
  if (action.type === 'draw') return state.drawn !== null || state.pendingPenalty > 0 ? '当前不能普通摸牌。' : null;
  if (action.type === 'end_after_draw') return state.drawn !== null ? null : '必须先摸到可出的牌，才可以用 end_after_draw。';
  if (action.type !== 'play') return '当前只能出牌、在允许时摸牌，或摸牌后结束回合。';
  const card = state.hands[seat].find((item) => item.id === action.cardId);
  if (!card) return 'cardId 必须是你手牌里的数字编号。';
  if (!playable(state, card, seat)) return '这张牌现在不能出，请检查当前颜色、罚抽门槛和是否只能打刚摸的牌。';
  const needsColor = !card.color && card.value !== 'wild-roulette';
  if (needsColor && !COLORS.includes(action.color)) return '这张万能牌必须指定合法的 color。';
  const targets = [0, 1, 2, 3].filter((other) => other !== seat && !state.eliminated?.[other]);
  const needsTarget = state.mode === 'nomercy' && card.value === '7' && state.hands[seat].length > 1 && targets.length > 0;
  if (needsTarget && !targets.includes(action.swapTarget)) return `打 7 需要选择仍在场的其他座位，swapTarget 可选：${targets.join('、')}。`;
  return null;
}

export function applyUnoAction(state, seat, action) {
  if (validateUnoAction(state, seat, action)) return false;
  switch (action.type) {
    case 'play': return play(state, action.cardId, action.color, action.swapTarget);
    case 'draw': return draw(state);
    case 'end_after_draw': return pass(state);
    case 'choose_roulette_color': return resolveRoulette(state, action.color);
    default: return false;
  }
}

export function requestUnoMove(state, seat, names, isCurrent, signal, chat) {
  const agent = getUnoSeatAgent(seat);
  if (!agent) return null;
  return requestModelTurn({ game: 'uno', agent, name: names[seat],
    speakers: [1, 2, 3].filter((other) => !chat || !state.eliminated?.[other]).flatMap((other) => {
      const role = getUnoSeatAgent(other);
      return [{ id: role?.id ?? `seat-${other}`, name: names[other], seat: other }];
    }), isCurrent, signal, chat,
    defaultAgent: settingsStore.get().unoAgents.find((item) => item.isDefault),
    table: formatUnoInfo('table', state, seat, names, { includeSeats: true }),
    hand: formatUnoInfo('hand', state, seat, names, { includeIds: true }),
    log: formatUnoInfo('log', state, seat, names),
    rules: '出牌：type=play，cardId 为手牌中 # 后的数字；万能牌（色轮除外）还要 color（red/yellow/green/blue）。No Mercy 的 7 若打出后还留牌，填 swapTarget（在场的其他座位号）；罚抽时只能叠满足最低门槛的加牌。普通摸牌 type=draw；若刚摸到可出的牌，只能打这张或 type=end_after_draw。色轮待选色时只用 type=choose_roulette_color 和 color。',
    validateAction: (action) => validateUnoAction(state, seat, action),
  });
}

export function requestUnoChat(state, names, text, isCurrent, signal) {
  const defaultAgent = settingsStore.get().unoAgents.find((item) => item.isDefault);
  const seats = [1, 2, 3].filter((seat) => !state.eliminated?.[seat]);
  const seat = selectChatSeat(text, names, seats, getUnoSeatAgent, defaultAgent);
  if (seat === undefined) return null;
  return requestUnoMove(state, seat, names, isCurrent, signal, text);
}
