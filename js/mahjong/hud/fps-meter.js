/**
 * 帧率仪表。
 *
 * 为什么不是一个普通的 FPS 计数器：舞台是**按需渲染**的，
 * 预计鼠标不动时一帧也不画。拿“每秒几帧”去量会得到 0，
 * 那个 0 既不是问题也不是信息。
 *
 * 所以这里量的是两个不同的东西：
 *
 *   · **帧隔** —— 相邻两次渲染相隔多久。拖动时这个数就是你眼睛
 *     真正感受到的流畅度。只在“连续在画”时统计，静止后丢掉。
 *   · **帧成本** —— 一帧本身有多贵。即使静止不动也有意义，
 *     因为它决定了你一拖动能不能跟上。
 *
 * 帧成本又分 CPU 和 GPU，两者差别很大：
 *
 *   CPU 时间是“往驱动里塞命令”花了多久。WebGL 命令是异步提交的，
 *   render() 返回时 GPU 往往一笔都没画。所以 CPU 时间小并不说明快。
 *   想拿到真实 GPU 耗时，唯一正确的办法是 timer query 扩展。
 *
 * 切忌用 gl.finish() 去“测准”：它会阻塞直到 GPU 排完，
 * 把本来并行的 CPU/GPU 强行串行化。那样测到的数是真的，
 * 但它自己就把帧率拖下来了——观测行为改变了被观测对象。
 * 离线基准测试（tools/mahjong-perf.mjs）里可以用，运行时仪表里不行。
 */

/** 滚动窗口长度。太短数字乱跳，太长反应迟铝 */
const WINDOW = 30;

/**
 * 超过这么久没渲染就算“静止”，毫秒。
 *
 * 取 200ms：比最慢的正常帧（~60ms）宽得多，不会把一次卡顿
 * 误判为静止；又足够短，松开鼠标后能很快切到静止态。
 */
const IDLE_AFTER = 200;

/**
 * 建帧率仪表。
 *
 * 用法：渲染前调 begin()，渲染后调 end()。
 */
export function createFpsMeter({ renderer, container, getExtra }) {
  const el = document.createElement('div');
  el.className = 'mj-fps';
  // 默认隐藏右下角帧率调试 HUD；需要时可通过 toggleFps() 开启。
  el.hidden = true;
  container.appendChild(el);

  const gl = renderer.getContext();

  /*
   * GPU 计时扩展。
   *
   * 很多浏览器出于旁路攻击顾虑默认关掉它，拿不到是常态，
   * 所以必须能优雅退到只报 CPU。
   */
  const timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');

  /*
   * query 对象池。
   *
   * 结果不是当帧就能取的（那样就变成同步等待了），
   * 得隔几帧再来问。所以要有一批在飞的 query。
   */
  const inFlight = [];
  const freeQueries = [];
  let activeQuery = null;

  const intervals = [];
  const cpuTimes = [];
  const gpuTimes = [];

  let lastRenderAt = 0;
  let cpuStart = 0;
  let visible = false;
  let disposed = false;
  el.textContent = 'FPS 测量中…';

  function push(arr, v) {
    arr.push(v);
    if (arr.length > WINDOW) arr.shift();
  }

  /** 中位数。用它而不是平均值，因为偶发的 GC 尖刺会把平均值带偏 */
  function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  /** 收割已经出结果的 GPU query */
  function harvest() {
    if (!timerExt) return;

    // disjoint 为真说明期间 GPU 降频/上下文切换过，这批数不可信，全丢
    const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
    if (disjoint) {
      for (const q of inFlight) gl.deleteQuery(q);
      inFlight.length = 0;
      gpuTimes.length = 0;
      return;
    }

    while (inFlight.length) {
      const q = inFlight[0];
      const ready = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
      if (!ready) break;
      inFlight.shift();
      // 结果是纳秒
      push(gpuTimes, gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      freeQueries.push(q);
    }
  }

  function begin() {
    if (!visible || disposed) return;

    const now = performance.now();
    if (lastRenderAt && now - lastRenderAt < IDLE_AFTER) {
      push(intervals, now - lastRenderAt);
    } else {
      // 刚从静止醒来，这个间隔没意义，丢掉历史重新统计
      intervals.length = 0;
    }
    lastRenderAt = now;

    harvest();

    if (timerExt) {
      const q = freeQueries.pop() ?? gl.createQuery();
      // 同一时刻只能有一个 TIME_ELAPSED query 在记，开之前得确保上一个已结
      try {
        gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q);
        activeQuery = q;
      } catch {
        freeQueries.push(q);
        activeQuery = null;
      }
    }

    cpuStart = performance.now();
  }

  function end() {
    if (!visible || disposed) return;

    push(cpuTimes, performance.now() - cpuStart);

    if (activeQuery) {
      gl.endQuery(timerExt.TIME_ELAPSED_EXT);
      inFlight.push(activeQuery);
      activeQuery = null;
    }

    paint();
  }

  function paint() {
    const info = renderer.info.render;
    const cpu = median(cpuTimes);
    const gpu = median(gpuTimes);

    /*
     * 静止判定要在这里做，不能只靠 begin()。
     *
     * 松开鼠标后就不再有渲染，begin() 也就不再被调用，
     * 那套滚动窗口会一直留着最后几帧的数——面板会停在
     * 「60 fps」上，看着像还在流畅运行，其实一帧都没画。
     */
    const idle = !lastRenderAt || performance.now() - lastRenderAt > IDLE_AFTER;
    const gap = idle ? null : median(intervals);

    const lines = [];

    if (idle || gap == null) {
      // 静止时不报 fps——没在画，报出来的任何数字都是假的
      lines.push('FPS 静止·未渲染');
    } else {
      const fps = 1000 / gap;
      lines.push(`FPS ${fps.toFixed(0)}　${gap.toFixed(1)} ms/帧`);
    }

    lines.push(`CPU ${cpu == null ? '–' : `${cpu.toFixed(1)} ms`}`);
    lines.push(
      timerExt
        ? `GPU ${gpu == null ? '测量中…' : `${gpu.toFixed(1)} ms`}`
        : 'GPU 不可测（浏览器禁用了计时扩展）',
    );
    lines.push(`${info.calls} calls　${info.triangles.toLocaleString()} 面`);

    const extra = getExtra?.();
    if (extra) lines.push(extra);

    el.textContent = lines.join('\n');
  }

  /*
   * 低频自刷。
   *
   * 只为了让面板在停止拖动后能翻到「静止」。paint() 不触发渲染，
   * 只读 renderer.info 和几个数组，开销可以忽略。
   */
  const idleTimer = setInterval(() => {
    if (visible && !disposed) paint();
  }, 250);

  return {
    begin,
    end,

    get visible() { return visible; },

    setVisible(next) {
      visible = next;
      el.hidden = !next;
      if (!next) {
        intervals.length = 0;
        cpuTimes.length = 0;
        gpuTimes.length = 0;
        lastRenderAt = 0;
      } else {
        el.textContent = 'FPS 测量中…';
      }
    },

    toggle() {
      this.setVisible(!visible);
      return visible;
    },

    dispose() {
      disposed = true;
      clearInterval(idleTimer);
      if (timerExt) {
        for (const q of inFlight) gl.deleteQuery(q);
        for (const q of freeQueries) gl.deleteQuery(q);
      }
      inFlight.length = 0;
      freeQueries.length = 0;
      el.remove();
    },
  };
}
