/**
 * 三玩法通用筹码钱包（21点 / 德州扑克 / 立直麻将）
 *
 * 设计约定：
 *   1. 存储在 localStorage['Casino2d.wallet.v1']，玩家与各 NPC 初始均为 2000 筹码。
 *   2. 德州扑克、21点按 1:1 读写筹码。
 *   3. 立直麻将桌内保持日麻标准 25,000 点棒（保证立直 1000 点、击飞 <0、3D 桌心计分盘原汁原味），
 *      每当桌内点棒变动时按现实标准汇率「100 点棒 = 1 筹码」实时折算并同步到本钱包。
 *   4. 任何余额变动都会派发 window 的 'casino2d-wallet-changed' 事件，
 *      顶栏的「$ 2000」HUD 徽标会自动监听并实时刷新。
 */

export const WALLET_STORAGE_KEY = 'Casino2d.wallet.v1';
export const WALLET_STORAGE_VERSION = 2;
export const DEFAULT_CHIPS = 2000;
export const MAHJONG_POINTS_PER_CHIP = 100;
export const USD_TO_RMB_RATE = 7.2;

/** 默认角色初始资金表 */
const DEFAULT_ACCOUNTS = Object.freeze({
  self: DEFAULT_CHIPS,
  hermione: DEFAULT_CHIPS,
  ron: DEFAULT_CHIPS,
  draco: DEFAULT_CHIPS,
  luna: DEFAULT_CHIPS,
  ginny: DEFAULT_CHIPS,
  arthur: DEFAULT_CHIPS,
  gintoki: DEFAULT_CHIPS,
  katsura: DEFAULT_CHIPS,
  sakamoto: DEFAULT_CHIPS,
  takasugi: DEFAULT_CHIPS,
  akagi: DEFAULT_CHIPS,
  washizu: DEFAULT_CHIPS,
  yumeko: DEFAULT_CHIPS,
  kirari: DEFAULT_CHIPS,
  mary: DEFAULT_CHIPS,
  midari: DEFAULT_CHIPS,
});

function normalizeAmount(value, fallback = DEFAULT_CHIPS) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num * 100) / 100);
}

function readStore() {
  try {
    const raw = globalThis.localStorage?.getItem(WALLET_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ACCOUNTS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.version !== WALLET_STORAGE_VERSION) {
      return { ...DEFAULT_ACCOUNTS };
    }
    const accounts = parsed.accounts || {};
    const merged = { ...DEFAULT_ACCOUNTS };
    for (const [key, val] of Object.entries(accounts)) {
      if (key === 'version') continue;
      merged[key] = normalizeAmount(val, DEFAULT_CHIPS);
    }
    return merged;
  } catch {
    return { ...DEFAULT_ACCOUNTS };
  }
}

function readTableSaves() {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(WALLET_STORAGE_KEY));
    return saved?.version === WALLET_STORAGE_VERSION ? saved.tables ?? {} : {};
  } catch { return {}; }
}

export function readWalletTableSave(game) {
  return readTableSaves()[game] ?? null;
}

// 余额变化和可恢复断点用同一个 localStorage 写入，不在动画期间分开落盘。
export function checkpointWalletTable(game, snapshot, deltas) {
  const accounts = readStore();
  for (const [id, delta] of Object.entries(deltas)) {
    accounts[id] = normalizeAmount(normalizeAmount(accounts[id]) + delta);
  }
  return writeStore(accounts, 'self', { ...readTableSaves(), [game]: snapshot });
}

function writeStore(accounts, changedKey = 'self', tables = readTableSaves()) {
  let saved = false;
  try {
    globalThis.localStorage?.setItem(
      WALLET_STORAGE_KEY,
      JSON.stringify({ version: WALLET_STORAGE_VERSION, accounts, tables }),
    );
    saved = Boolean(globalThis.localStorage);
  } catch {}
  try {
    globalThis.window?.dispatchEvent?.(
      new CustomEvent('casino2d-wallet-changed', {
        detail: {
          id: changedKey,
          balance: accounts[changedKey] ?? DEFAULT_CHIPS,
          accounts: { ...accounts },
        },
      }),
    );
  } catch {}
  return saved;
}

/** 读取指定账户余额（默认读取玩家本人 'self'） */
export function getBalance(id = 'self') {
  const key = String(id || 'self').trim() || 'self';
  const accounts = readStore();
  return normalizeAmount(accounts[key], DEFAULT_CHIPS);
}

/** 设置指定账户余额并立即持久化 */
export function setBalance(id, amount) {
  const key = String(id || 'self').trim() || 'self';
  const accounts = readStore();
  const next = normalizeAmount(amount, DEFAULT_CHIPS);
  if (accounts[key] === next) return next;
  accounts[key] = next;
  writeStore(accounts, key);
  return next;
}

/** 增减指定账户余额并立即持久化 */
export function addBalance(id, delta) {
  const key = String(id || 'self').trim() || 'self';
  const accounts = readStore();
  const current = normalizeAmount(accounts[key], DEFAULT_CHIPS);
  const next = normalizeAmount(current + (Number(delta) || 0), current);
  if (accounts[key] === next) return next;
  accounts[key] = next;
  writeStore(accounts, key);
  return next;
}

/** 将麻将点棒差值按 100:1 折算为通用筹码 */
export function mahjongPointsToChips(pointsDelta) {
  const pts = Number(pointsDelta) || 0;
  return Math.round((pts / MAHJONG_POINTS_PER_CHIP) * 100) / 100;
}

/** 将通用美元筹码按 1:7.2 汇率四舍五入折算为人民币整数（斗地主使用） */
export function chipsToRmb(chips = getBalance('self')) {
  const num = Number(chips);
  if (!Number.isFinite(num)) return Math.round(DEFAULT_CHIPS * USD_TO_RMB_RATE);
  return Math.max(0, Math.round(num * USD_TO_RMB_RATE));
}

/** 将人民币金额或差值按 1:7.2 汇率折算回通用美元筹码 */
export function rmbToChips(rmbDelta) {
  const rmb = Number(rmbDelta) || 0;
  return Math.round((rmb / USD_TO_RMB_RATE) * 100) / 100;
}

/** 格式化为顶栏 HUD 显示文本，如 "$ 2000" */
export function formatWalletHud(amount = getBalance('self')) {
  const num = normalizeAmount(amount, DEFAULT_CHIPS);
  return `$ ${Math.round(num)}`;
}

export const wallet = {
  WALLET_STORAGE_KEY,
  DEFAULT_CHIPS,
  MAHJONG_POINTS_PER_CHIP,
  USD_TO_RMB_RATE,
  getBalance,
  setBalance,
  addBalance,
  mahjongPointsToChips,
  chipsToRmb,
  rmbToChips,
  formatWalletHud,
  getAll: readStore,
};

if (typeof window !== 'undefined') {
  window.Casino2dWallet = wallet;
}
