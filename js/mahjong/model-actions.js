import { requestModelTurn, selectChatSeat } from '../core/model-turn.js';
import { formatTableLog } from '../core/table-log.mjs';
import { settingsStore } from '../settings/settings-store.js';

let liveReader, roundsReader;
export function setMahjongRoundsReader(reader) { roundsReader = reader; }
export function readMahjongRounds() { return roundsReader?.() ?? []; }
export function setMahjongInfoReader(reader) { liveReader = reader; }
export function readMahjongInfo(kind, ctx) { return liveReader?.(kind, ctx); }

const quote = (s) => JSON.stringify(String(s));
const list = (items) => `[${items.join(', ')}]`;
const tilesKey = (tiles) => tiles.slice().sort().join(' ');

export function mahjongNames(snapshot) {
  const agents = settingsStore.get().mahjongAgents;
  return snapshot.players.map((p) => p.id === 0 ? '玩家' : agents.find((a) => !a.isDefault && a.seat === String(p.id))?.name || p.name);
}

function choice(option) {
  switch (option.type) {
    case 'discard': case 'riichi': return { type: option.type, tile: option.face };
    case 'chi': case 'pon': return { type: option.type, tiles: option.faces };
    case 'kan':
      if (option.reply) return null;
      if (/^[mpsz]\d{4}$/.test(option.code)) return { type: 'ankan', tiles: option.faces };
      if (/[+=-]\d$/.test(option.code)) return { type: 'kakan', tile: option.code.at(-1) + option.code[0] };
      return { type: 'daiminkan', tiles: option.faces };
    case 'abort': return { type: 'abort_kyuushu' };
    default: return { type: option.type };
  }
}

export function matchMahjongAction(action, options) {
  return options.find((option) => {
    const expected = choice(option);
    if (!expected || expected.type !== action.type) return false;
    if (Object.keys(action).some((key) => key !== 'actor' && !Object.hasOwn(expected, key))) return false;
    if ('tile' in expected) return action.tile === expected.tile;
    if ('tiles' in expected) return Array.isArray(action.tiles) && action.tiles.every((tile) => typeof tile === 'string')
      && tilesKey(action.tiles) === tilesKey(expected.tiles);
    return true;
  });
}

function legalLines(options) {
  const groups = new Map();
  for (const option of options) {
    const action = choice(option);
    if (!action) continue;
    if (!groups.has(action.type)) groups.set(action.type, new Set());
    if (action.tile) groups.get(action.type).add(action.tile);
    if (action.tiles) groups.get(action.type).add(list(action.tiles));
  }
  return [`本次可选: ${list([...groups.keys()])}`, ...[...groups].filter(([, values]) => values.size)
    .map(([type, values]) => `${type}: ${list([...values])}`)].join('\n');
}

function responseInfo(snapshot, names) {
  if (snapshot.phase === 'gang') {
    const event = snapshot.events.at(-1);
    if (event?.action === 'kakan') return `本次响应: {动作: kakan, 出牌者: ${quote(names[event.player])}, 牌: ${event.faces[0]}}`;
  }
  if (snapshot.phase === 'dapai') {
    for (const p of snapshot.players) {
      const tile = p.pond.find((t) => t.id === snapshot.lastDiscardId);
      if (tile) return `本次响应: {出牌者: ${quote(names[p.id])}, 牌: ${tile.face}}`;
    }
  }
  return '';
}

export function mahjongEventItems(event) {
  if (event.type === 'draw') return ['draw'];
  if (event.type === 'discard') return [event.riichi ? 'riichi' : 'discard', event.face];
  if (event.type === 'draw-end') return [event.action || 'draw_end'];
  if (['ron', 'tsumo'].includes(event.type)) return [event.type];
  if (event.action && event.faces) return [event.action, ...(event.claimed ? [event.claimed] : []), list(event.faces)];
  return null;
}

export function formatMahjongInfo(kind, snapshot, seat, events, names = mahjongNames(snapshot)) {
  const own = snapshot.players[seat];
  if (kind === 'log') return formatTableLog(events, (i) => names[i] ?? '牌桌', (event) =>
    event.type === 'action' && Array.isArray(event.items) ? list(event.items) : undefined);
  if (kind === 'hand') return [`角色: ${quote(names[seat])}`, `自风: ${own.wind}`, `手牌: ${list(own.hand.map((tile) => tile.face))}`,
    ...(own.drawn ? [`刚摸到: ${own.drawn.face}`] : []), legalLines(snapshot.legalActions)].join('\n');
  if (kind === 'river') return ['牌河:', ...snapshot.players.map((p) => {
    const tiles = p.pond.map((tile) => tile.called || tile.riichi
      ? `{牌: ${tile.face}${tile.riichi ? ', 立直: true' : ''}${tile.called ? `, 被取走: ${quote(names[tile.calledBy] ?? '他家')}, 动作: ${tile.callKind}` : ''}}`
      : tile.face);
    return `  ${quote(names[p.id] + '（' + p.wind + '）')}: ${list(tiles)}`;
  }), responseInfo(snapshot, names)].filter(Boolean).join('\n');
  const phases = { ready: '待开局', kaiju: '开局', qipai: '配牌', zimo: '摸牌后行动', gangzimo: '岭上摸牌后行动', dapai: '响应舍牌', fulou: '副露后切牌', gang: '杠牌阶段', hule: '和牌', pingju: '流局', jieju: '终局' };
  return [`局次: ${snapshot.round}`, `本场: ${snapshot.honba}`, `供托: ${snapshot.sticks}`, `剩余牌数: ${snapshot.remaining}`,
    `宝牌指示牌: ${list(snapshot.dora)}`, `庄家: ${quote(names[snapshot.players.find((p) => p.dealer)?.id] ?? '未定')}`,
    `阶段: ${phases[snapshot.phase] ?? snapshot.phase}`, ...(snapshot.turn == null ? [] : [`当前座位: ${quote(names[snapshot.turn])}`]),
    responseInfo(snapshot, names), '座位:', ...snapshot.players.map((p) => `  - {角色: ${quote(names[p.id])}, 自风: ${p.wind}, 点数: ${p.score}, 立直: ${p.riichi}, 副露: ${list(p.melds.map((meld) => list([meld.added ? 'kakan' : meld.kind === 'kan' ? 'daiminkan' : meld.kind, ...meld.tiles.map((tile) => tile.face)])))}}`),
  ].filter(Boolean).join('\n');
}

export async function requestMahjongAction(snapshot, seat, events, isCurrent, signal, chat) {
  const { mahjongAgents } = settingsStore.get();
  const agent = mahjongAgents.find((a) => !a.isDefault && a.seat === String(seat));
  if (!agent) return null;
  const names = mahjongNames(snapshot);
  const options = snapshot.legalActions;
  const rules = '立直麻将。切牌、立直、加杠用 tile；吃、碰、大明杠、暗杠用 tiles，只报从自己手里取出的牌，不报别家打出的牌。赤五写 0m/0p/0s。选其他动作只交 actor 和 type。';
  const reply = await requestModelTurn({
    game: 'mahjong', agent, defaultAgent: mahjongAgents.find((a) => a.isDefault), name: names[seat], rules,
    speakers: names.flatMap((name, i) => i === 0 ? [] : [{ seat: i, name, id: mahjongAgents.find((a) => !a.isDefault && a.seat === String(i))?.id ?? `mj-seat-${i}` }]),
    table: formatMahjongInfo('table', snapshot, seat, events, names), hand: formatMahjongInfo('hand', snapshot, seat, events, names), log: formatMahjongInfo('log', snapshot, seat, events, names),
    extraInfo: { 'mahjong-river': ['river', formatMahjongInfo('river', snapshot, seat, events, names)] },
    retryHint: legalLines(options), isCurrent, signal, chat,
    validateAction: (action) => matchMahjongAction(action, options) ? '' : '动作或牌面不符合本次可选方案，请照本次牌面填写。',
  });
  if (chat) return reply;
  return reply ? { id: matchMahjongAction(reply.action, options).id, type: reply.action.type, messages: reply.messages } : null;
}

export function requestMahjongChat({ getSnapshot, events, text, isCurrent, signal }) {
  const { mahjongAgents } = settingsStore.get();
  const names = mahjongNames(getSnapshot(0));
  const seat = selectChatSeat(text, names, [1, 2, 3], (i) => mahjongAgents.find((a) => !a.isDefault && a.seat === String(i)), mahjongAgents.find((a) => a.isDefault));
  return seat === undefined ? null : requestMahjongAction(getSnapshot(seat), seat, events, isCurrent, signal, text);
}
