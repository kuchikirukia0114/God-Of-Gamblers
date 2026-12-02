/**
 * 时间驱动器。
 *
 * 统一一个 rAF 循环驱动所有动画 —— 而不是每个动画自己开一个。
 * 一局牌可能同时有几十个动画在跑，几十个 rAF 会白白浪费性能。
 *
 * 两个关键处理：
 *   1. dt 封顶：切后台回来后 dt 可能是几秒，不封顶会让动画直接闪到终点
 *   2. 空闲停转：没动画时不跑 rAF，省电
 */

const MAX_DT = 100; // 毫秒

export function createClock({ getSpeed }) {
  /** @type {Set<{update:(dt:number)=>boolean}>} */
  const tasks = new Set();
  let rafId = null;
  let last = 0;
  let paused = false;

  function loop(now) {
    rafId = null;

    const rawDt = last ? now - last : 16.7;
    last = now;

    if (!paused) {
      const dt = Math.min(rawDt, MAX_DT) * getSpeed();
      // 遍历前先快照：回调里可能会 add/remove，直接迭代 Set 会出问题
      for (const task of [...tasks]) {
        let done = false;
        try {
          done = task.update(dt);
        } catch (err) {
          done = true; // 出错就把它踢出去，不能让一个坏动画卡死整条时间线
          task.onError?.(err);
        }
        if (done) tasks.delete(task);
      }
    }

    if (tasks.size) {
      rafId = requestAnimationFrame(loop);
    } else {
      last = 0; // 下次启动重新计时，避免产生巨大 dt
    }
  }

  function ensureRunning() {
    if (rafId === null && tasks.size && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(loop);
    }
  }

  return {
    add(task) {
      tasks.add(task);
      ensureRunning();
      return () => tasks.delete(task);
    },
    remove: (task) => tasks.delete(task),
    get size() {
      return tasks.size;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      last = 0;
      ensureRunning();
    },
    get paused() {
      return paused;
    },
    stop() {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      tasks.clear();
      last = 0;
    },
    /** 测试用：手动推进一帧，不依赖 rAF */
    step(dt) {
      for (const task of [...tasks]) {
        let done = false;
        try {
          done = task.update(dt);
        } catch (err) {
          done = true;
          task.onError?.(err);
        }
        if (done) tasks.delete(task);
      }
    },
  };
}
