/**
 * 资源服务实现。
 *
 * 三个职责：
 *   1. 读 manifest.json，做「语义 id → 实际路径」的转换
 *   2. 缓存（包括 **进行中的 Promise**，避免同一资源并发重复请求）
 *   3. 缺失兜底
 *
 * 不负责：把图变成 three.js Texture（那是 stage3d 的事）。
 */

import { loadImage, loadJson, loadText, loadBuffer, loadBitmap } from './loaders.mjs';
import { makePlaceholderCanvas, makeSolidCanvas, fallbackTextureColor } from './fallback.mjs';

export async function createAssets({ log, bus, baseUrl = './assets/' }) {
  /** @type {Map<string, Promise<any>>} 缓存的是 Promise 而不是结果 */
  const cache = new Map();
  const failures = new Set();

  const url = (rel) => new URL(rel, new URL(baseUrl, globalThis.location?.href ?? 'http://localhost/')).href;

  /* ───── manifest ───── */

  let manifest = null;
  try {
    manifest = await loadJson(url('manifest.json'));
    log.info(
      `资源清单就绪：${manifest.stats?.files ?? '?'} 个文件、` +
        `${((manifest.stats?.bytes ?? 0) / 1024 / 1024).toFixed(2)} MB`,
    );
  } catch (err) {
    log.error('读不到 assets/manifest.json，所有资源将走兜底', err?.message ?? err);
  }

  /**
   * 通用取用：命中缓存直接返回，否则走 loader，失败则兜底。
   * 注意缓存的是 Promise —— 同一帧内 10 个地方要同一张图只会发一次请求。
   */
  function memo(key, factory) {
    if (cache.has(key)) return cache.get(key);
    const p = factory().catch((err) => {
      cache.delete(key); // 失败不缓存，给重试留余地
      throw err;
    });
    cache.set(key, p);
    return p;
  }

  function reportMissing(what, err) {
    if (!failures.has(what)) {
      failures.add(what);
      log.warn(`资源缺失，已兜底：${what}`, err?.message ?? '');
      bus.emit('assets:missing', { id: what, error: String(err?.message ?? err) });
    }
  }

  /* ───── 基础类型 ───── */

  /** 图片。失败返回占位 canvas，**不抛** */
  function image(rel, { placeholder = true, label } = {}) {
    return memo(`img:${rel}`, async () => {
      try {
        return await loadImage(url(rel));
      } catch (err) {
        reportMissing(rel, err);
        if (!placeholder) throw err;
        return makePlaceholderCanvas(256, 256, label ?? rel.split('/').pop());
      }
    });
  }

  /** 位图（适合大图集，解码不阻主线程） */
  function bitmap(rel, opts) {
    return memo(`bmp:${rel}`, async () => {
      try {
        return await loadBitmap(url(rel));
      } catch (err) {
        reportMissing(rel, err);
        return makePlaceholderCanvas(256, 256, opts?.label ?? rel.split('/').pop());
      }
    });
  }

  function json(rel, fallback = null) {
    return memo(`json:${rel}`, async () => {
      try {
        return await loadJson(url(rel));
      } catch (err) {
        reportMissing(rel, err);
        if (fallback === null) throw err;
        return fallback;
      }
    });
  }

  function text(rel) {
    return memo(`txt:${rel}`, () => loadText(url(rel)));
  }

  function buffer(rel) {
    return memo(`buf:${rel}`, () => loadBuffer(url(rel)));
  }

  /* ───── 语义层：调用方不应该知道文件名 ───── */

  /** 牌面图集 + UV 表。一次拿全，避免调用方分两次请求后自己拼 */
  function cardAtlas() {
    return memo('cards:atlas', async () => {
      const cards = manifest?.cards;
      if (!cards) throw new Error('manifest 中没有 cards 段');
      const [img, meta] = await Promise.all([bitmap(cards.atlas), json(cards.meta)]);
      return { image: img, meta };
    });
  }

  /** 牌背。name = 'red' | 'blue' */
  function cardBack(name = 'red') {
    const rel = manifest?.cards?.backs?.[name];
    if (!rel) {
      reportMissing(`cards.back.${name}`, new Error('manifest 中未定义'));
      return Promise.resolve(makePlaceholderCanvas(256, 356, 'BACK'));
    }
    return image(rel, { label: 'BACK' });
  }

  /**
   * 一套 PBR 贴图。
   * @param {string} name felt / wood / floor / panel / carpet / wallpaper
   * @returns {Promise<{color:any, normal:any, arm:any}>}
   */
  function texture(name) {
    return memo(`tex:${name}`, async () => {
      const set = manifest?.textures?.[name];
      if (!set) {
        reportMissing(`textures.${name}`, new Error('manifest 中未定义'));
        return {
          color: makeSolidCanvas(fallbackTextureColor('color')),
          normal: makeSolidCanvas(fallbackTextureColor('normal')),
          arm: makeSolidCanvas(fallbackTextureColor('arm')),
        };
      }
      const kinds = ['color', 'normal', 'arm'];
      const loaded = await Promise.all(
        kinds.map(async (kind) => {
          const rel = set[kind];
          if (!rel) return makeSolidCanvas(fallbackTextureColor(kind));
          try {
            return await loadImage(url(rel));
          } catch (err) {
            reportMissing(`${name}/${kind}`, err);
            return makeSolidCanvas(fallbackTextureColor(kind));
          }
        }),
      );
      return { color: loaded[0], normal: loaded[1], arm: loaded[2] };
    });
  }

  /**
   * 肖像。
   *
   * 肖像是**可选素材** —— 用户可能一张都没上传。
   * 所以这里先查 manifest 里登记的清单：不在清单里就直接给程序化占位，
   * 不发那次注定 404 的请求，也不往 missing 清单里塞噪音。
   */
  function portrait(name) {
    const p = manifest?.portraits;
    if (!p) {
      reportMissing(`portraits.${name}`, new Error('manifest 中未定义'));
      return Promise.resolve(makePlaceholderCanvas(320, 315, name));
    }
    const w = p.size?.width ?? 320;
    const h = p.size?.height ?? 315;
    // 清单为空 = 用户还没传肖像，这是预期状态，不算缺失
    if (!p.list?.includes(name)) {
      return Promise.resolve(makePlaceholderCanvas(w, h, name));
    }
    return image(`${p.dir}/${name}${p.ext}`, { label: name });
  }

  /** 已烘焙的肖像 id 列表。空数组表示全部走程序化头像 */
  function portraitIds() {
    return [...(manifest?.portraits?.list ?? [])];
  }

  /**
   * 音效语义 id → 具体文件相对路径列表。
   * 比如 'card.deal' → ['sound/cards/card-slide-1.ogg', ...]
   * 真正的播放与随机选变体由 core/audio 负责。
   */
  function soundVariants(id) {
    const s = manifest?.sound;
    const names = s?.map?.[id];
    if (!s || !names?.length) return [];
    return names.map((n) =>
      `${s.dir}/${n}${/\.[a-z0-9]+$/i.test(n) ? '' : s.ext}`,
    );
  }

  /** 所有音效语义 id */
  function soundIds() {
    return Object.keys(manifest?.sound?.map ?? {});
  }

  /**
   * 环境光贴图（HDRI）的绝对 URL。
   *
   * 注意这里**只给 URL 不给数据**：.hdr 是浮点格式，
   * 必须用 three 的 RGBELoader 解析，而本模块不碰 three。
   * 返回 null 表示没有可用 HDRI，stage3d 应回退到程序化渐变环境。
   */
  function envHdriUrl() {
    const rel = manifest?.env?.hdri;
    return rel ? url(rel) : null;
  }

  /** HDRI 建议的最低画质档：低配跳过加载，省 3~6 MB 下载与一次浮点解析 */
  function envMinTier() {
    return manifest?.env?.minTier ?? 'medium';
  }

  return {
    get manifest() {
      return manifest;
    },
    get ready() {
      return manifest !== null;
    },
    /** 已知缺失的资源列表，自检面板用 */
    missing: () => [...failures],

    url,
    image,
    bitmap,
    json,
    text,
    buffer,

    cardAtlas,
    cardBack,
    texture,
    portrait,
    portraitIds,
    soundVariants,
    soundIds,
    envHdriUrl,
    envMinTier,

    /** 预热：把一批资源提前拉下来，避免发牌时才卡一下 */
    async preload(tasks, onProgress) {
      let done = 0;
      const total = tasks.length;
      await Promise.all(
        tasks.map(async (fn) => {
          try {
            await fn();
          } catch {
            /* 已在各自的 loader 里兜底与上报 */
          }
          done += 1;
          onProgress?.(done / total, done, total);
          bus.emit('assets:progress', { done, total, ratio: done / total });
        }),
      );
    },

    clearCache() {
      cache.clear();
    },
  };
}
