import { requestModelTurn, selectChatSeat } from '../core/model-turn.js';
import { settingsStore } from '../settings/settings-store.js';
import { getDoudizhuSeatAgent } from './players.js';
import { formatDoudizhuInfo } from './info-blocks.js';
import { detectCombo, canBeat } from './rules.mjs';

export function validateDoudizhuAction(state, seat, action) {
  if (state.phase === 'bid') {
    if (state.bidTurn !== seat) return '还没轮到你叫地主。';
    return ['call_landlord', 'decline_call'].includes(action.type) ? null : '叫地主阶段只能选 call_landlord 或 decline_call。';
  }
  if (state.phase !== 'play' || state.turn !== seat) return '不是你的出牌回合。';
  if (action.type === 'pass') return state.lastPlay ? null : '自由领出不能 pass，请从手牌选一组牌。';
  if (action.type !== 'play') return '出牌阶段只能选 play 或 pass。';
  if (!Array.isArray(action.cards) || !action.cards.length) return 'play.cards 必须是非空的手牌编号数组。';
  if (new Set(action.cards).size !== action.cards.length) return '同一张牌不能重复提交。';
  const selected = action.cards.map((id) => state.hands[seat].find((card) => card.id === id));
  if (selected.some((card) => !card)) return '选中的牌不在你的手牌里，请原样使用手牌编号。';
  const combo = detectCombo(selected);
  if (!combo) return '这些牌不组成合法牌型。';
  if (state.lastPlay && !canBeat(combo, state.lastPlay.combo)) return '所选牌不能接上场上有效的那手牌，可以重选或 pass。';
  return null;
}

export function requestDoudizhuMove(state, seat, names, isCurrent, signal, chat, { bottomRevealed = state.phase === 'play', showCards = true } = {}) {
  const agent = getDoudizhuSeatAgent(seat);
  if (!agent) return null;
  const rules = state.phase === 'bid'
    ? '叫地主：action.type 只能是 call_landlord 或 decline_call。根据自己的17张牌决定，底牌未公开。'
    : '出牌：action.type=play 并提供 cards（如 ["SJ","HJ"]），或 action.type=pass。自由领出不能 pass；两家连续 pass 后，最后出牌的人重新领出。历史每项是一手，[pass] 表示没出。可出单张、对子、三张及带牌、顺子、连对、飞机、四带二、炸弹或王炸。跟牌通常同牌型同长度且点数更大，炸弹和王炸按规则例外。不要把队友出牌当成必须压的指令。';
  return requestModelTurn({ game: 'doudizhu', agent, name: names[seat],
    speakers: [1, 2].flatMap((other) => {
      const role = getDoudizhuSeatAgent(other);
      return [{ id: role?.id ?? `seat-${other}`, name: names[other], seat: other }];
    }), rules, isCurrent, signal, chat,
    defaultAgent: settingsStore.get().doudizhuAgents.find((item) => item.isDefault),
    table: showCards ? formatDoudizhuInfo('table', state, seat, names, { bottomRevealed }) : undefined,
    hand: showCards ? formatDoudizhuInfo('hand', state, seat, names) : undefined,
    log: formatDoudizhuInfo('log', state, seat, names),
    validateAction: (action) => validateDoudizhuAction(state, seat, action),
  });
}

export function requestDoudizhuChat(state, names, text, isCurrent, signal, visibility) {
  const defaultAgent = settingsStore.get().doudizhuAgents.find((item) => item.isDefault);
  const seats = [1, 2];
  const seat = selectChatSeat(text, names, seats, getDoudizhuSeatAgent, defaultAgent);
  if (seat === undefined) return null;
  return requestDoudizhuMove(state, seat, names, isCurrent, signal, text, visibility);
}
