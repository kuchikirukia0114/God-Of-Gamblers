/**
 * 程序化噪声。
 *
 * 用途：绒布绒毛、木纹年轮、牌面做旧。
 *
 * 两个关键点：
 *   1. **无缝平铺**：格点索引取模，否则贴到桌面上接缝处会有一道硬边
 *   2. **可播种**：同主题每次启动生成的贴图完全一致，换主题才变
 *
 * 纯函数，不碰 DOM。
 */

/**
 * 创建一个无缝值噪声采样器。
 *
 * @param {object} rng 可播种随机流（core/rng 的子流）
 * @param {number} period 格点周期，必须能整除贴图尺寸才能无缝
 * @returns {(x:number, y:number) => number} 返回 [0,1)
 */
export function createValueNoise(rng, period = 16) {
  const size = Math.max(2, Math.round(period));
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i += 1) grid[i] = rng.next();

  const at = (ix, iy) => grid[((iy % size) + size) % size * size + (((ix % size) + size) % size)];

  return function sample(x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);

    const a = at(x0, y0);
    const b = at(x0 + 1, y0);
    const c = at(x0, y0 + 1);
    const d = at(x0 + 1, y0 + 1);

    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  };
}

/**
 * 分形叠加（fBm）。
 * 每层频率翻倍、振幅减半，得到有细节层次的质感。
 *
 * 注意：各层频率必须是周期的整数倍，否则无缝性会被破坏。
 */
export function fbm(sampler, x, y, octaves = 4) {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let total = 0;

  for (let i = 0; i < octaves; i += 1) {
    value += sampler(x * frequency, y * frequency) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return value / total;
}

function smooth(t) {
  // 6t⁵-15t⁴+10t³：一阶二阶导数在端点都为 0，接缝处不会出现可见折角
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}
