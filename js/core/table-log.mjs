import { readGameSave, writeGameSave } from './game-save.js';

const roundHistories = new Map();
const RETAINED_ROUNDS = 5;

export function closeTableRound(game) {
  const current = roundHistories.get(game)?.current;
  if (!current) return;
  const { state, getNames, isFinished } = current;
  current.events = (state.tableLog ?? []).slice();
  current.names = getNames();
  current.status = isFinished(state) ? 'finished' : 'restarted';
  delete current.state;
  delete current.getNames;
  delete current.isFinished;
  roundHistories.get(game).current = null;
  saveArchivedRounds(game);
  notifyTableInfoChanged();
}

function saveArchivedRounds(game) {
  const { rounds, next } = roundHistories.get(game);
  writeGameSave(game, 'round-history', {
    next,
    rounds: rounds.filter((round) => !round.state).map(({ number, events, names, status }) => ({ number, events, names, status })),
  });
}

function getRoundHistory(game, format) {
  if (!roundHistories.has(game)) {
    const saved = readGameSave(game, 'round-history');
    const rounds = (Array.isArray(saved?.rounds) ? saved.rounds : [])
      .filter((round) => Number.isSafeInteger(round?.number) && round.number > 0
        && Array.isArray(round.events) && Array.isArray(round.names)
        && ['finished', 'restarted'].includes(round.status))
      .slice(-RETAINED_ROUNDS)
      .map((round) => ({ ...round, format }));
    const next = Math.max(Number.isSafeInteger(saved?.next) ? saved.next : 1, 1, ...rounds.map((round) => round.number + 1));
    roundHistories.set(game, { next, rounds, current: null });
  }
  return roundHistories.get(game);
}

export function loadTableRoundHistory(game, format) {
  getRoundHistory(game, format);
}

export function beginTableRound(game, state, { getNames, isFinished, format, number }) {
  closeTableRound(game);
  const history = getRoundHistory(game, format);
  const restoredNumber = Number.isSafeInteger(number) && number > 0 && !history.rounds.some((round) => round.number >= number);
  const round = { number: restoredNumber ? number : history.next, state, getNames, isFinished, format };
  history.next = Math.max(history.next, round.number + 1);
  history.current = round;
  history.rounds.push(round);
  if (history.rounds.length > RETAINED_ROUNDS) history.rounds.shift();
  saveArchivedRounds(game);
  notifyTableInfoChanged();
  return round.number;
}

// 仅供信息块界面回看。发给模型的日志还是由各桌从当前 state.tableLog 读取。
export function readTableRounds(game) {
  const history = roundHistories.get(game);
  return history?.rounds.map((round) => {
    const current = round === history.current;
    return {
      number: round.number,
      current,
      status: current ? (round.isFinished(round.state) ? 'finished' : 'playing') : round.status,
      content: current
        ? round.format(round.state.tableLog ?? [], round.getNames())
        : round.format(round.events, round.names),
    };
  }) ?? [];
}

function notifyTableInfoChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('casino2d-table-info-changed'));
}

export function recordTableEvent(state, event) {
  (state.tableLog ??= []).push(event);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('casino2d-table-info-changed'));
}

// 接收实际发布的公开发言；游戏气泡、系统报牌与私聊不走这个入口。
export function bindPublicTableSpeech(game, getState) {
  window.addEventListener('casino2d-public-table-speech', ({ detail }) => {
    if (detail?.game !== game || typeof detail.text !== 'string' || !Number.isInteger(detail.seat)) return;
    const state = getState();
    const text = detail.text.trim();
    if (!state || detail.seat < 0 || detail.seat >= state.hands.length || !text) return;
    recordTableEvent(state, { type: 'speech', seat: detail.seat, text });
  });
}

function formatSpeech(text) {
  const line = `「${text.replace(/\r\n?|\u0085|\u2028|\u2029/g, '\n')}」`;
  // 普通发言只用书名式引号；有换行或 YAML 分隔符时，用块文本保留原话。
  return /\n|:[\t ]|[\t ]#/.test(line)
    ? `|-\n${line.split('\n').map((part) => `      ${part}`).join('\n')}`
    : line;
}

export function formatTableLog(events, seatLabel, formatAction) {
  const lines = [];
  for (const event of events) {
    const value = event.type === 'speech'
      ? formatSpeech(event.text)
      : formatAction(event, seatLabel);
    if (value) lines.push(`  - ${JSON.stringify(seatLabel(event.seat))}: ${value}`);
  }
  return lines.length ? `牌桌记录:\n${lines.join('\n')}` : '';
}
