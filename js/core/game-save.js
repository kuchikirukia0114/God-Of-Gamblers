const PREFIX = 'Casino2d.game-save.v1.';
const validGames = new Set(['holdem', 'blackjack', 'mahjong', 'doudizhu', 'uno']);

export function readGameSave(game, section) {
  if (!validGames.has(game)) return null;
  try {
    const raw = localStorage.getItem(`${PREFIX}${game}.${section}`);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function writeGameSave(game, section, value) {
  if (!validGames.has(game)) return false;
  try {
    const key = `${PREFIX}${game}.${section}`;
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}
