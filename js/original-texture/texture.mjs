/**
 * 贴图服务实现。
 *
 * 核心设计（这是本模块存在的理由）：
 *
 *   调用方只说「我要黑桃 A 的贴图」，**不关心**它是从图集切出来的
 *   还是 Canvas 当场画的。内部先查图集，没有就程序化生成。
 *
 * 好处：以后换牌面素材、或者素材丢失，上层代码一行不用改。
 *
 * 本模块产出的都是 **canvas / ImageBitmap**，**不碰 three.js**。
 * 把它们变成 THREE.Texture 是 stage3d 的责任。
 */

import { drawCardFace } from './draw-card-face.mjs';
import { drawCardBack } from './draw-card-back.mjs';
import { drawChipFace, drawChipEdge, CHIP_DENOMINATIONS } from './draw-chip.mjs';
import { drawFelt, drawWood, normalFromColor, armFromColor } from './draw-surface.mjs';
import { createCanvas } from './canvas.mjs';
import { allCardIds, parseCardId, cardLabel } from './card-ids.mjs';
import { resolveDoudizhuCardSkin } from '../core/atlas.js';

/** 牌面程序化生成尺寸。比例跟真实扑克牌一致（约 1:1.4） */
const CARD_W = 360;
const CARD_H = 504;

export function createTextureService({ log, bus, theme, assets, rng, perf }) {
  /** @type {Map<string, any>} 已生成的贴图 */
  const cache = new Map();
  /** @type {Map<string, Promise<any>>} 生成中 */
  const pending = new Map();

  /** 图集（按牌面 id 缓存） */
  const atlasPromises = new Map();
  /** 本次会话是否已经报过“图集不可用”，避免刷屏 */
  let atlasWarned = false;
  let currentSkin = resolveDoudizhuCardSkin(
    globalThis.window?.Casino2dSettings?.store?.get?.()?.generalSettings?.doudizhuLook,
  );

  /* ═════ 主题 ═════ */

  const palette = () => theme.get().color;

  /**
   * 程序化绘制的随机流。
   *
   * 关键：用与主题 id 绑定的子流，**不用会话主流**。
   * 这样同一主题下贴图每次启动都一样；并且生成贴图消耗了多少
   * 随机数都不会影响牌序 —— 否则换个画质等级都能把牌局弄变。
   */
  const drawRng = (tag) => rng.create(`texture:${theme.get().id}:${tag}`, `texture/${tag}`);

  // 换主题 → 丢掉所有程序化产物（图集切图不受主题影响，不必重建）
  theme.onChange(() => {
    const dropped = clearProcedural();
    log.info(`主题变更，丢弃 ${dropped} 张程序化贴图`);
    bus.emit('texture:invalidated', { reason: 'theme' });
  });

  /* ═════ 缓存 ═════ */

  function memo(key, factory) {
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    if (pending.has(key)) return pending.get(key);

    const p = Promise.resolve()
      .then(factory)
      .then((value) => {
        cache.set(key, value);
        pending.delete(key);
        return value;
      })
      .catch((err) => {
        pending.delete(key);
        throw err;
      });

    pending.set(key, p);
    return p;
  }

  function clearProcedural() {
    let n = 0;
    for (const key of [...cache.keys()]) {
      if (key.startsWith('proc:')) {
        cache.delete(key);
        n += 1;
      }
    }
    return n;
  }

  /* ═════ 牌面 ═════ */

  function loadAtlas(faceId = currentSkin.face) {
    const skin = resolveDoudizhuCardSkin({ face: faceId });
    if (!atlasPromises.has(skin.face)) {
      const relAtlas = skin.atlasUrl.replace(/^\.\/assets\//, '');
      const relMeta = assets.manifest?.cards?.meta || 'cards/3d-atlas/card-atlas.json';
      const p = Promise.all([
        assets.bitmap(relAtlas, { label: skin.face }),
        assets.json(relMeta),
      ]).then(([image, meta]) => ({ image, meta, face: skin.face })).catch((err) => {
        if (!atlasWarned) {
          atlasWarned = true;
          log.warn('牌面图集不可用，全部改用程序化绘制', err?.message ?? err);
          bus.emit('texture:fallback', { kind: 'card-face' });
        }
        return null;
      });
      atlasPromises.set(skin.face, p);
    }
    return atlasPromises.get(skin.face);
  }

  /**
   * 取一张牌面。
   *
   * @param {string} id 如 'SA' / 'H10' / 'JR'
   * @returns {Promise<{canvas:any, source:'atlas'|'procedural', width:number, height:number}>}
   */
  async function cardFace(id) {
    parseCardId(id); // 提前校验，拼错的 id 当场报错而不是静默兜底

    const faceKey = currentSkin.face;
    const atlas = await loadAtlas(faceKey);
    const frame = atlas?.meta?.frames?.[id];

    if (atlas && frame) {
      return memo(`atlas:face:${faceKey}:${id}`, () => sliceFromAtlas(atlas, frame));
    }

    if (atlas && !frame && !atlasWarned) {
      atlasWarned = true;
      log.warn(`图集里找不到 ${cardLabel(id)}（${id}），改用程序化绘制`);
    }

    return memo(`proc:face:${id}`, () => {
      const { suit, rank } = parseCardId(id);
      const canvas = drawCardFace({
        suit,
        rank,
        width: CARD_W,
        height: CARD_H,
        palette: palette(),
        rng: drawRng(`face:${id}`),
      });
      return { canvas, source: 'procedural', width: canvas.width, height: canvas.height };
    });
  }

  /** 从图集里把一张牌切出来成为独立画布 */
  function sliceFromAtlas(atlas, frame) {
    const { canvas, ctx } = createCanvas(frame.w, frame.h);
    ctx.drawImage(atlas.image, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
    return { canvas, source: 'atlas', width: frame.w, height: frame.h };
  }

  /**
   * 直接拿图集与 UV 表。
   *
   * stage3d 应该优先用这个：一个 GPU 纹理就能画完 54 张牌，
   * 而逐张 cardFace() 会产生 54 个纹理，显存与 draw call 都差很多。
   * 图集不可用时返回 null，调用方应回退到逐张模式。
   */
  async function cardAtlas() {
    const atlas = await loadAtlas();
    if (!atlas) return null;
    return { image: atlas.image, meta: atlas.meta };
  }

  /* ═════ 牌背 ═════ */

  /**
   * 牌背。不传 variant 则跟随主题。
   * @param {'red'|'blue'} [variant]
   */
  async function cardBack(variant) {
    const skin = variant ? resolveDoudizhuCardSkin({ face: currentSkin.face, back: variant }) : currentSkin;
    const name = skin.back || theme.get().cards?.back || 'red';
    const rel = skin.backUrl
      ? skin.backUrl.replace(/^\.\/assets\//, '')
      : assets.manifest?.cards?.backs?.[name];
    if (rel) {
      try {
        const img = await assets.image(rel, { placeholder: false });
        return memo(`asset:back:${name}`, () => ({
          canvas: img,
          source: 'asset',
          width: img.naturalWidth ?? img.width,
          height: img.naturalHeight ?? img.height,
        }));
      } catch {
        log.debug(`牌背素材 ${name} 不可用，改用程序化绘制`);
      }
    }

    return memo(`proc:back:${name}`, () => {
      const canvas = drawCardBack({
        variant: name,
        width: CARD_W,
        height: CARD_H,
        palette: palette(),
      });
      return { canvas, source: 'procedural', width: canvas.width, height: canvas.height };
    });
  }

  /* ═════ 筹码 ═════ */

  /** 筹码顶面。筹码无外部素材，全部程序化 */
  function chipFace(value) {
    return memo(`proc:chip:${value}`, () => {
      const size = perf?.profile?.tier === 'low' ? 128 : 256;
      const canvas = drawChipFace({ value, size, palette: palette() });
      return { canvas, source: 'procedural', width: canvas.width, height: canvas.height };
    });
  }

  /** 筹码侧面展开图 */
  function chipEdge(value) {
    return memo(`proc:chip-edge:${value}`, () => {
      const canvas = drawChipEdge({ value, width: 256, height: 64 });
      return { canvas, source: 'procedural', width: canvas.width, height: canvas.height };
    });
  }

  /* ═════ 表面材质 ═════ */

  /**
   * 一套 PBR 贴图。
   *
   * 优先用烘焙好的真实素材；只有 felt / wood 有程序化兜底，
   * 其他（地板/墙纸/地毯…）直接用 assets 自带的纯色兜底即可 ——
   * 它们在画面里是背景，不值得为了兜底多写几百行。
   *
   * @param {string} name felt / wood / floor / panel / carpet / wallpaper
   * @returns {Promise<{color:any, normal:any, arm:any, source:string}>}
   */
  async function surface(name) {
    const set = await assets.texture(name);
    // assets 兜底时给的是 4×4 纯色小图，尺寸就是判断依据
    const looksReal = (set?.color?.naturalWidth ?? set?.color?.width ?? 0) > 64;

    if (looksReal) {
      return { ...set, source: 'asset' };
    }

    if (name === 'felt' || name === 'wood') {
      return memo(`proc:surface:${name}`, () => {
        const size = perf?.profile?.tier === 'low' ? 256 : 512;
        const seed = drawRng(`surface:${name}`);
        const color = name === 'felt'
          ? drawFelt({ size, palette: palette(), rng: seed })
          : drawWood({ size, palette: palette(), rng: seed });

        log.info(`${name} 素材不可用，已程序化生成 ${size}²`);
        return {
          color,
          normal: normalFromColor(color, name === 'felt' ? 1.4 : 2.4),
          arm: armFromColor(color, { roughness: name === 'felt' ? 0.95 : 0.6 }),
          source: 'procedural',
        };
      });
    }

    return { ...set, source: 'fallback' };
  }

  /* ═════ 预热 ═════ */

  /**
   * 预热常用贴图。
   * 在入座前调，避免第一次发牌时卡一下。
   */
  async function preload(onProgress) {
    const tasks = [
      () => cardAtlas(),
      () => cardBack(),
      () => surface('felt'),
      () => surface('wood'),
      ...CHIP_DENOMINATIONS.map((d) => () => chipFace(d.value)),
    ];

    let done = 0;
    for (const task of tasks) {
      // eslint-disable-next-line no-await-in-loop -- 串行更平滑，并发生成会一次卡住主线程
      await task().catch(() => {});
      done += 1;
      onProgress?.(done / tasks.length, done, tasks.length);
    }
    bus.emit('texture:preloaded', { count: tasks.length });
    return tasks.length;
  }

  function setCardSkin(rawSkin) {
    currentSkin = resolveDoudizhuCardSkin(rawSkin);
    return currentSkin;
  }

  function getCardSkin() {
    return { ...currentSkin };
  }

  return {
    cardFace,
    cardBack,
    cardAtlas,
    setCardSkin,
    getCardSkin,
    chipFace,
    chipEdge,
    surface,
    preload,

    /** 全部 54 张牌的 id */
    cardIds: allCardIds,
    cardLabel,
    denominations: () => CHIP_DENOMINATIONS.map((d) => ({ ...d })),

    /** 程序化牌面的基准尺寸，stage3d 建几何体时要用 */
    cardSize: () => ({ width: CARD_W, height: CARD_H, aspect: CARD_W / CARD_H }),

    /** 调试：当前缓存了多少张 */
    stats: () => ({
      cached: cache.size,
      pending: pending.size,
      atlas: atlasWarned ? 'unavailable' : atlasPromises.size ? 'loaded' : 'idle',
    }),

    /* ───── 调试专用：绕开素材，直接看程序化兜底长什么样 ─────
     * 只给 devtools 用。放在服务上而不是让调试面板 import 内部文件，
     * 是为了守住「不得跨模块深度引用」这条规矩。
     */

    debugCardFaceProcedural(id) {
      const { suit, rank } = parseCardId(id);
      const canvas = drawCardFace({
        suit,
        rank,
        width: CARD_W,
        height: CARD_H,
        palette: palette(),
        rng: drawRng(`face:${id}`),
      });
      return { canvas, source: 'procedural', width: canvas.width, height: canvas.height };
    },

    debugCardBackProcedural(variant = 'red') {
      const canvas = drawCardBack({
        variant,
        width: CARD_W,
        height: CARD_H,
        palette: palette(),
      });
      return { canvas, source: 'procedural', width: canvas.width, height: canvas.height };
    },

    debugSurfaceProcedural(name) {
      const size = 256;
      const seed = drawRng(`surface:${name}`);
      const color = name === 'wood'
        ? drawWood({ size, palette: palette(), rng: seed })
        : drawFelt({ size, palette: palette(), rng: seed });
      return {
        color,
        normal: normalFromColor(color, name === 'wood' ? 2.4 : 1.4),
        arm: armFromColor(color, { roughness: name === 'wood' ? 0.6 : 0.95 }),
        source: 'procedural',
      };
    },

    clearCache() {
      cache.clear();
      atlasPromises.clear();
      atlasWarned = false;
    },
  };
}
