/**
 * registry.mjs —— 牌桌注册表
 *
 * 进场菜单（tools/enter.mjs）和静态服务器（server.mjs）共用这一份清单，
 * 避免「菜单里能选、启动后打不开」这种两边各写一份带来的漂移。
 *
 * 每张桌只需要声明：
 *   id         URL / 直达参数使用的名字（`node tools/enter.mjs uno`）
 *   label      中文菜单标题
 *   key        进场菜单的单个数字键
 *   startPath  浏览器打开的路径（相对 127.0.0.1:PORT）
 *
 * UNO 与斗地主是独立页面，所以 startPath 不是 `/?game=`；扑克与麻将是同一个
 * index.html 按 query 分流。
 */

export const GAMES = [
  { id: 'blackjack', label: '21 点', key: '1', startPath: '/?game=blackjack' },
  { id: 'holdem', label: '德州扑克', key: '2', startPath: '/?game=holdem' },
  { id: 'mahjong', label: '日麻雀卓', key: '3', startPath: '/?game=mahjong' },
  { id: 'uno', label: 'UNO 怪奇物语', key: '4', startPath: '/uno.html' },
  { id: 'doudizhu', label: '斗地主 · 旧包间', key: '5', startPath: '/doudizhu.html' },
];

/** 无输入 / 非交互环境下默认进哪张桌 */
export const DEFAULT_GAME_ID = 'blackjack';

/**
 * 按 id 或菜单键查桌。
 * @param {string} value
 * @returns {{id:string,label:string,key:string,startPath:string}|null}
 */
export function findGame(value) {
  const key = String(value ?? '').trim().toLowerCase();
  if (!key) return null;
  return GAMES.find((game) => game.id === key || game.key === key) ?? null;
}

/**
 * 启动后浏览器该打开哪个地址。
 * @param {string} [value] 玩法 id 或菜单键；无法识别时回落到站点根路径
 */
export function startPathOf(value) {
  return findGame(value)?.startPath ?? '/';
}
