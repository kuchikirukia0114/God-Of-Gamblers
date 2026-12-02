/**
 * 动画时间轴服务。
 *
 * 提供四种原语，任意嵌套：
 *   tween  单个补间
 *   wait   等待
 *   seq    依次执行
 *   par    并行执行
 *
 * 发一轮牌就是：
 *   seq([ par([发给玩家1, 发给玩家2]), wait(200), 翻庄家明牌 ])
 *
 * 所有接口返回的都是可 await 、可 .kill() 的句柄。
 */

import { createClock } from './clock.mjs';
import { createTween } from './tween.mjs';
import { EASINGS } from './easing.mjs';

export function createTimeline({ log, config }) {
  /** 全局动画速度：玩家嫌慢可以调快；调试时也可以调慢看细节 */
  let speed = config?.get('ui.animSpeed') ?? 1;
  config?.onChange('ui.animSpeed', (v) => {
    speed = v;
    log.debug(`动画速度 → ${v}×`);
  });

  const clock = createClock({ getSpeed: () => speed });

  /** 所有存活句柄，用于 killAll（切场景、重开一局） */
  const alive = new Set();

  function track(handle) {
    alive.add(handle);
    handle.finally?.(() => alive.delete(handle));
    return handle;
  }

  /** 单个补间 */
  function tween(opts) {
    return track(createTween(clock, opts));
  }

  /** 纯等待。也是一个 tween，所以同样可以被 kill */
  function wait(ms) {
    return tween({ duration: ms });
  }

  /**
   * 依次执行。
   * @param {Array<Function|object>} steps 函数会被调用（可返回句柄/Promise），
   *   也可直接给一个已存在的句柄
   */
  function seq(steps) {
    let killed = false;
    let currentHandle = null;

    const promise = (async () => {
      for (const step of steps) {
        if (killed) break;
        const result = typeof step === 'function' ? step() : step;
        currentHandle = result;
        // eslint-disable-next-line no-await-in-loop -- 序列动画本就要一个个等
        if (result?.then) await result;
      }
      // 【重要】绝不能 return handle。handle 自带 then，是个 thenable，
      // 从 async 函数里返回它会让 Promise 解析流程去 await 它自己，永远不 settle。
      return { killed };
    })();
    promise.catch((err) => log.error('seq 执行异常', err));

    const handle = {
      get killed() {
        return killed;
      },
      kill(jumpToEnd = false) {
        killed = true;
        currentHandle?.kill?.(jumpToEnd);
        return handle;
      },
      then: (r, j) => promise.then(r, j),
      catch: (j) => promise.catch(j),
      finally: (f) => promise.finally(f),
    };

    return track(handle);
  }

  /** 并行执行，全部完成才算完成 */
  function par(items) {
    const handles = items.map((it) => (typeof it === 'function' ? it() : it));
    const promise = Promise.all(handles.map((h) => (h?.then ? h : Promise.resolve(h))))
      // 同上：只能兑现普通值，不能是 handle 这种 thenable
      .then(() => ({ done: true }));
    promise.catch((err) => log.error('par 执行异常', err));

    const handle = {
      kill(jumpToEnd = false) {
        for (const h of handles) h?.kill?.(jumpToEnd);
        return handle;
      },
      then: (r, j) => promise.then(r, j),
      catch: (j) => promise.catch(j),
      finally: (f) => promise.finally(f),
    };

    return track(handle);
  }

  /** 从 0 到 1 的纯回调动画，适合驱动 three.js 对象 */
  function drive(duration, onUpdate, opts = {}) {
    return tween({ duration, onUpdate, ...opts });
  }

  return {
    tween,
    wait,
    seq,
    par,
    drive,

    /** 全部停下。切场景 / 重开一局时调 */
    killAll(jumpToEnd = false) {
      const n = alive.size;
      for (const h of [...alive]) h.kill?.(jumpToEnd);
      alive.clear();
      return n;
    },

    pause: () => clock.pause(),
    resume: () => clock.resume(),
    get paused() {
      return clock.paused;
    },

    /** 当前在跑的任务数，调试用 */
    get running() {
      return clock.size;
    },

    get speed() {
      return speed;
    },
    setSpeed(v) {
      speed = Math.max(0.1, Math.min(5, Number(v) || 1));
      return speed;
    },

    easings: EASINGS,

    /** 测试用：不依赖 rAF 手动推帧 */
    __step: (dt) => clock.step(dt * speed),
    __clock: clock,
  };
}
