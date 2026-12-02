/**
 * 单个补间动画。
 *
 * 设计要点：
 *   · 返回的是一个 **thenable 句柄**：既能 await，又能 .kill()
 *     —— 如果直接返回 Promise 就没地方挂中断方法了
 *   · kill() 默认**不**跳到终点，需要的话传 kill(true)
 *   · 支持对象属性插值与纯回调两种用法
 */

import { resolveEase } from './easing.mjs';

/**
 * @param {object} opts
 * @param {object} [opts.target]   要修改的对象
 * @param {object} [opts.to]       目标属性值
 * @param {object} [opts.from]     起始属性值（省略则取 target 当前值）
 * @param {number} opts.duration   毫秒
 * @param {number} [opts.delay]    延迟毫秒
 * @param {string|Function} [opts.ease]
 * @param {(v:number, tween:object)=>void} [opts.onUpdate] 参数是缓动后的进度
 * @param {Function} [opts.onComplete]
 */
export function createTween(clock, opts) {
  const {
    target,
    to,
    from,
    duration = 300,
    delay = 0,
    ease,
    onUpdate,
    onComplete,
    onStart,
  } = opts;

  const easeFn = resolveEase(ease);

  let elapsed = 0;
  let waited = 0;
  let started = false;
  let finished = false;
  let killed = false;
  let startValues = null;
  let deltaValues = null;
  let resolveFn = null;
  let rejectFn = null;

  const promise = new Promise((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  // 没人 await 时也不应该报 unhandled rejection
  promise.catch(() => {});

  /**
   * 【重要】只能用普通值兑现，绝不能传 handle。
   *
   * handle 自己带 then（是个 thenable），拿它去 resolve 本 promise，
   * 会让 Promise 解析流程回调 handle.then → 又转回 promise.then，
   * 形成自我等待，promise 永远不会 settle。
   */
  function settle() {
    resolveFn({ finished, killed });
  }

  function captureStart() {
    if (!target || !to) return;
    startValues = {};
    deltaValues = {};
    for (const key of Object.keys(to)) {
      const s = from?.[key] ?? target[key] ?? 0;
      startValues[key] = s;
      deltaValues[key] = to[key] - s;
    }
    // from 指定了就先把对象摆到起始位置，避免第一帧闪一下
    if (from) {
      for (const key of Object.keys(startValues)) target[key] = startValues[key];
    }
  }

  function apply(progress) {
    if (target && startValues) {
      for (const key of Object.keys(startValues)) {
        target[key] = startValues[key] + deltaValues[key] * progress;
      }
    }
    onUpdate?.(progress, handle);
  }

  const task = {
    update(dt) {
      if (killed) return true;

      if (waited < delay) {
        waited += dt;
        if (waited < delay) return false;
        dt = waited - delay; // 把超出延迟的那部分时间还给动画，避免累积误差
      }

      if (!started) {
        started = true;
        captureStart();
        onStart?.(handle);
      }

      elapsed += dt;
      const t = duration <= 0 ? 1 : Math.min(elapsed / duration, 1);
      apply(easeFn(t));

      if (t >= 1) {
        // 最后一帧直接写目标值，消除 back/elastic 类缓动的浮点尾差
        if (target && to) Object.assign(target, to);
        finished = true;
        onComplete?.(handle);
        settle();
        return true;
      }
      return false;
    },
    onError(err) {
      rejectFn(err);
    },
  };

  const remove = clock.add(task);

  const handle = {
    get finished() {
      return finished;
    },
    get killed() {
      return killed;
    },
    get progress() {
      return duration <= 0 ? 1 : Math.min(elapsed / duration, 1);
    },

    /**
     * 中断动画。
     * @param {boolean} [jumpToEnd] true = 直接完成（常用于「跳过动画」按钮）
     */
    kill(jumpToEnd = false) {
      if (finished || killed) return handle;
      killed = true;
      remove();
      if (jumpToEnd) {
        if (!started) captureStart();
        apply(1);
        if (target && to) Object.assign(target, to);
        finished = true;
        onComplete?.(handle);
      }
      settle();
      return handle;
    },

    then: (res, rej) => promise.then(res, rej),
    catch: (rej) => promise.catch(rej),
    finally: (fn) => promise.finally(fn),
  };

  return handle;
}
