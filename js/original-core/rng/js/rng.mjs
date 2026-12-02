/**
 * 可播种随机数发生器。
 *
 * 设计目标：
 *   1. **同种子 → 完全相同的序列**。洗牌可复现，对局可回放。
 *   2. **子流隔离**：洗牌用一条流、AI 抖动用另一条流，
 *      改了 AI 逻辑不会导致牌序变化，调 bug 时非常关键。
 *   3. **状态可序列化**：存档里存 4 个数字就能从中断处继续。
 *
 * 纯函数模块，不碰 DOM / THREE / Math.random。
 */

import { seedToState, xorshift128, fnv1a } from './xorshift.mjs';

/** 2^-32，用于把 uint32 映射到 [0,1) */
const INV_2_32 = 2.3283064365386963e-10;

/**
 * 生成一个「真随机」的种子。
 * 只在没人指定种子时用一次，之后整条流都是确定性的。
 */
export function randomSeed() {
  const crypto = globalThis.crypto;
  if (crypto?.getRandomValues) {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }
  // 极老环境没有 Web Crypto 时，用时间、高精度计时器与计数器混合。
  // 这不是密码学随机，但牌局只要求每局种子大概率不同，不用于安全令牌。
  randomSeed.counter = (randomSeed.counter + 1) >>> 0;
  const hi = Math.floor((globalThis.performance?.now?.() ?? 0) * 1000);
  return fnv1a(`${Date.now()}\u0000${hi}\u0000${randomSeed.counter}`);
}

randomSeed.counter = 0;

/**
 * 创建一个随机流。
 *
 * @param {number|string} [seed] 种子。省略则自动生成。
 * @param {string} [label] 调试用标签（子流会带上父流路径）
 */
export function createRng(seed = randomSeed(), label = 'root') {
  const state = seedToState(seed);
  const next32 = xorshift128(state);
  let calls = 0;

  /** [0, 1) 浮点 */
  function next() {
    calls += 1;
    return next32() * INV_2_32;
  }

  /** 整数 [0, n)。n <= 0 时返回 0 */
  function int(n) {
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.floor(next() * n);
  }

  /** 整数 [min, max] 闭区间 */
  function between(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + int(hi - lo + 1);
  }

  /** 浮点 [min, max) */
  function float(min = 0, max = 1) {
    return min + next() * (max - min);
  }

  /** 以概率 p 返回 true */
  function bool(p = 0.5) {
    return next() < p;
  }

  /** 从数组里等概率取一个。空数组返回 undefined */
  function pick(arr) {
    if (!arr?.length) return undefined;
    return arr[int(arr.length)];
  }

  /**
   * 按权重取一个。
   * @param {Array} items
   * @param {(item:any, index:number) => number} weightOf 返回非负权重
   */
  function weighted(items, weightOf = (x) => x.weight ?? 1) {
    if (!items?.length) return undefined;
    let total = 0;
    const weights = items.map((it, i) => {
      const w = Math.max(0, Number(weightOf(it, i)) || 0);
      total += w;
      return w;
    });
    if (total <= 0) return pick(items);

    let roll = next() * total;
    for (let i = 0; i < items.length; i += 1) {
      roll -= weights[i];
      if (roll < 0) return items[i];
    }
    return items[items.length - 1];
  }

  /**
   * Fisher–Yates 原地洗牌。
   * 从后往前遍历，是标准无偏实现。
   * @returns 传入的同一个数组
   */
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = int(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /** 洗牌但不改原数组 */
  function shuffled(arr) {
    return shuffle([...arr]);
  }

  /** 不重复地抽 k 个（部分洗牌，不会为了抽 2 张而洗完整副牌） */
  function sample(arr, k) {
    const n = Math.min(k, arr.length);
    const copy = [...arr];
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const j = i + int(copy.length - i);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
      out.push(copy[i]);
    }
    return out;
  }

  /**
   * 正态分布（Box–Muller）。
   * NPC 的思考时长、下注抖动用它比均匀分布自然得多。
   */
  function gaussian(mean = 0, sd = 1) {
    let u = 0;
    while (u === 0) u = next(); // log(0) = -Infinity
    const v = next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /**
   * 派生子流。
   *
   * 子流的种子只取决于「父种子 + 标签」，**不取决于父流已经消耗了多少**。
   * 这样即使父流的调用次数变了，子流序列依然稳定 —— 这是可复现的关键。
   */
  function fork(tag) {
    const childSeed = fnv1a(`${seed}\u0000${tag}`);
    return createRng(childSeed, `${label}/${tag}`);
  }

  return {
    get seed() {
      return seed;
    },
    get label() {
      return label;
    },
    /** 已消耗的随机数个数，调试用 */
    get calls() {
      return calls;
    },

    next,
    int,
    between,
    float,
    bool,
    pick,
    weighted,
    shuffle,
    shuffled,
    sample,
    gaussian,
    fork,

    /** 导出状态（存档 / 回放断点） */
    getState: () => ({ state: [...state], calls }),

    /** 恢复状态 */
    setState(snapshot) {
      if (!snapshot?.state || snapshot.state.length !== 4) {
        throw new Error('[rng] setState 需要 { state: [4 个 uint32] }');
      }
      for (let i = 0; i < 4; i += 1) state[i] = snapshot.state[i] >>> 0;
      calls = snapshot.calls ?? 0;
    },

    /** 用新种子重置这条流 */
    reseed(newSeed) {
      const fresh = seedToState(newSeed);
      for (let i = 0; i < 4; i += 1) state[i] = fresh[i];
      calls = 0;
      seed = newSeed;
      return this;
    },
  };
}
