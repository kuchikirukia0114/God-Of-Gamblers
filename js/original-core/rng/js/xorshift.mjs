/**
 * 可播种伪随机数发生器的底层实现。
 *
 * 算法：xorshift128（32 位四元状态）
 *   · 周期 2^128 - 1，质量足够牌局使用
 *   · 状态只有 4 个 uint32，序列化成存档/回放日志非常便宜
 *   · 纯整数运算，跨平台结果完全一致（不依赖浮点实现细节）
 *
 * 本文件是纯函数，不碰 DOM / THREE / Math.random。
 */

/** FNV-1a 32 位字符串哈希 —— 把任意种子文本变成一个 uint32 */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 把任意类型的种子归一化成 uint32。
 * 数字直接取整，其余一律转字符串走哈希。
 */
export function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (seed >>> 0) || 0x9e3779b9;
  }
  return fnv1a(String(seed)) || 0x9e3779b9;
}

/**
 * splitmix32 —— 用来把一个 uint32 种子「摊开」成高质量的状态字。
 * 直接拿种子填 xorshift 状态会导致相邻种子产生高度相关的序列，
 * 所以必须先过一遍混淆函数。
 */
export function splitmix32(seed) {
  let a = seed >>> 0;
  return function nextMixed() {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
}

/**
 * 种子 → 四元状态。
 * @param {number|string} seed
 * @returns {[number, number, number, number]}
 */
export function seedToState(seed) {
  const mix = splitmix32(hashSeed(seed));
  const state = [mix(), mix(), mix(), mix()];
  // 全零状态是 xorshift 的吸收态，必须避开
  if (state.every((v) => v === 0)) state[0] = 0x9e3779b9;
  return state;
}

/**
 * 创建一个 xorshift128 步进器。
 * 直接操作传入的 state 数组（调用方持有引用，方便存取状态）。
 *
 * @param {number[]} state 长度为 4 的 uint32 数组
 * @returns {() => number} 每次调用返回一个 uint32
 */
export function xorshift128(state) {
  return function next32() {
    let t = state[0];
    t = (t ^ (t << 11)) >>> 0;
    t = (t ^ (t >>> 8)) >>> 0;

    state[0] = state[1];
    state[1] = state[2];
    state[2] = state[3];

    const w = state[3];
    state[3] = ((w ^ (w >>> 19)) ^ t) >>> 0;
    return state[3];
  };
}
