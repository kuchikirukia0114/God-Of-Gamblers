/**
 * worldbook-store.js —— 世界书 IndexedDB 持久化存储仓库
 *
 * 【模块职责】
 * 1. 使用浏览器 IndexedDB（数据库名 `Casino2d_WorldBooks`，对象仓库 `worldBooks`，主键 `id`）
 *    持久化存储世界书及其条目列表，突破 localStorage 容量上限。
 * 2. 提供 `getAll` / `put` / `remove` / `clear` 标准异步 CRUD 接口。
 * 3. 提供 `ready()` 与 `importFromData(rawWb, fallbackName)`，供 `settings-store.js`
 *    在启动时从 `data/worldbooks/index.json` 自动引导默认世界书。
 * 4. 同时挂载到 `window.Casino2dWorldBookStore` 以保持全局兼容。
 */

const DB_NAME = 'Casino2d_WorldBooks';
const DB_VERSION = 1;
const STORE = 'worldBooks';

let dbPromise = null;

/**
 * 打开或初始化 IndexedDB 数据库连接
 * @returns {Promise<IDBDatabase>}
 */
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB 打开失败'));
  });
  return dbPromise;
}

/**
 * 在指定事务模式下执行 ObjectStore 操作
 * @param {'readonly'|'readwrite'} mode
 * @param {(store: IDBObjectStore) => IDBRequest} action
 * @returns {Promise<any>}
 */
function run(mode, action) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let result;
    try {
      result = action(tx.objectStore(STORE));
    } catch (error) {
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(result?.result !== undefined ? result.result : result);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 操作失败'));
  }));
}

/**
 * 将酒馆格式或自定义格式的世界书原始对象规范化并写入 IndexedDB
 * @param {object} rawData
 * @param {string} [fallbackName='默认世界书']
 */
async function importFromData(rawData, fallbackName = '默认世界书') {
  if (!rawData || typeof rawData !== 'object') return null;
  const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const rawEntries = Array.isArray(rawData.entries)
    ? rawData.entries
    : rawData.entries && typeof rawData.entries === 'object'
      ? Object.values(rawData.entries)
      : [];
  const entries = rawEntries
    .filter((e) => e && typeof e === 'object')
    .map((e, i) => ({
      id: String(e.id || e.uid || uid('wbe')).trim(),
      name: String(e.name || e.comment || `条目 ${i + 1}`).trim(),
      content: String(e.content || ''),
      enabled: e.enabled !== undefined ? Boolean(e.enabled) : !e.disable,
      constant: Boolean(e.constant),
      keys: Array.isArray(e.keys)
        ? e.keys.map((k) => String(k).trim()).filter(Boolean)
        : Array.isArray(e.key)
          ? e.key.map((k) => String(k).trim()).filter(Boolean)
          : [],
      order: Number.isFinite(Number(e.order ?? e.insertion_order)) ? Number(e.order ?? e.insertion_order) : i,
    }));
  const book = {
    id: String(rawData.id || uid('wb')).trim(),
    name: String(rawData.name || rawData.comment || fallbackName).trim(),
    entries,
  };
  await run('readwrite', (store) => store.put(book));
  return book;
}

export const worldBookStore = {
  ready: () => openDb(),
  getAll: () => run('readonly', (store) => store.getAll()),
  put: (book) => run('readwrite', (store) => store.put(book)),
  remove: (id) => run('readwrite', (store) => store.delete(id)),
  clear: () => run('readwrite', (store) => store.clear()),
  importFromData,
};

window.Casino2dWorldBookStore = worldBookStore;
