/**
 * 缓动函数库。
 *
 * 全部是纯函数：输入 t ∈ [0,1]，输出进度（可能略超出 [0,1]，如 back / elastic）。
 *
 * 选型建议：
 *   发牌飞行    outCubic / outQuart   —— 出手快、落牌稳
 *   翻牌        inOutCubic           —— 两头慢，像手腕在转
 *   筹码落堆    outBack 小幅度      —— 轻微回弹，有重量感
 *   镜头运镜    inOutQuad            —— 平稳，不晕
 *   弹出 UI     outBack              —— 有精神
 */

const pow = Math.pow;
const cos = Math.cos;
const sin = Math.sin;
const sqrt = Math.sqrt;
const PI = Math.PI;

export const EASINGS = {
  linear: (t) => t,

  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - pow(-2 * t + 2, 2) / 2),

  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2),

  inQuart: (t) => t * t * t * t,
  outQuart: (t) => 1 - pow(1 - t, 4),
  inOutQuart: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - pow(-2 * t + 2, 4) / 2),

  inSine: (t) => 1 - cos((t * PI) / 2),
  outSine: (t) => sin((t * PI) / 2),
  inOutSine: (t) => -(cos(PI * t) - 1) / 2,

  inExpo: (t) => (t === 0 ? 0 : pow(2, 10 * t - 10)),
  outExpo: (t) => (t === 1 ? 1 : 1 - pow(2, -10 * t)),

  inCirc: (t) => 1 - sqrt(1 - pow(t, 2)),
  outCirc: (t) => sqrt(1 - pow(t - 1, 2)),

  inBack: (t) => 2.70158 * t * t * t - 1.70158 * t * t,
  outBack: (t) => 1 + 2.70158 * pow(t - 1, 3) + 1.70158 * pow(t - 1, 2),
  inOutBack: (t) => {
    const c = 1.70158 * 1.525;
    return t < 0.5
      ? (pow(2 * t, 2) * ((c + 1) * 2 * t - c)) / 2
      : (pow(2 * t - 2, 2) * ((c + 1) * (t * 2 - 2) + c) + 2) / 2;
  },

  outElastic: (t) => {
    if (t === 0 || t === 1) return t;
    return pow(2, -10 * t) * sin(((t * 10 - 0.75) * 2 * PI) / 3) + 1;
  },

  /** 筹码落桌、牌落下的弹跳 */
  outBounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) {
      const t2 = t - 1.5 / d1;
      return n1 * t2 * t2 + 0.75;
    }
    if (t < 2.5 / d1) {
      const t2 = t - 2.25 / d1;
      return n1 * t2 * t2 + 0.9375;
    }
    const t2 = t - 2.625 / d1;
    return n1 * t2 * t2 + 0.984375;
  },
};

/**
 * 把缓动参数归一化成函数。
 * @param {string|Function} [ease] 名字或自定义函数
 */
export function resolveEase(ease) {
  if (typeof ease === 'function') return ease;
  if (typeof ease === 'string') {
    const fn = EASINGS[ease];
    if (!fn) {
      throw new Error(
        `[timeline] 未知缓动 "${ease}"，可选：${Object.keys(EASINGS).join(', ')}`,
      );
    }
    return fn;
  }
  return EASINGS.outCubic;
}
