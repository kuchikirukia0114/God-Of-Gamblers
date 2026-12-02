/**
 * 渲染器：three.js 初始化、尺寸自适应、渲染循环、后期处理。
 *
 * 几个关键决定：
 *
 * 1. **ACES 胶片色调映射**
 *    暖光包厢里灯下亮部轻松超过 1.0。不做色调映射会直接削成一片白牌，
 *    黄铜与牌面的高光就“糊”在一起了。ACES 会把高光软压回来，
 *    顺便带来胶片那种偏暖的转调 —— 正好是港片调。
 *
 * 2. **渲染循环不走 core/timeline**
 *    timeline 是动画调度器，可暂停、可调速。而渲染必须永远以真实时间跑，
 *    否则“暂停动画”会连画面一起冻住，连镜头都拖不了。
 *    所以这里自己占一个 rAF。全局一共两个 rAF（渲染 + 动画），合理。
 *
 * 3. **标签页隐藏时停渲染**
 *    浏览器本来会节流 rAF，但停渲染能真正把 GPU 降到 0，笔记本不烧电。
 */

import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  ACESFilmicToneMapping,
  SRGBColorSpace,
  PCFSoftShadowMap,
  Color,
  Vector2,
} from 'three';

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { VIEWS } from './layout.mjs';

export function createRenderer({ log, bus, perf, theme, container }) {
  const profile = () => perf.profile;

  /* ═════ 渲染器 ═════ */

  const canvas = document.createElement('canvas');
  canvas.className = 'cs-stage__canvas';
  container.appendChild(canvas);

  let renderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: profile().antialias,
      // 不需要透明背景，关掉可以少一次合成
      alpha: false,
      powerPreference: 'high-performance',
      // 截图功能要用；不保留的话 toDataURL 拿到的是黑图
      preserveDrawingBuffer: false,
      stencil: false,
    });
  } catch (err) {
    log.error('WebGL 初始化失败', err);
    throw new Error('当前环境不支持 WebGL，无法启动 3D 舞台');
  }

  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  // 原 1.15 会过曝；0.82 又把牌面压得过暗。
  // 0.92 配合已降低的主灯与 Bloom，是保住暗部和牌面细节的中间值。
  renderer.toneMappingExposure = 0.92;

  /**
   * 手动管理 info 计数。
   *
   * 默认 autoReset = true 时，每次 renderer.render() 开头都会清零。
   * 开了后期处理之后，一帧里有多次 render 调用（RenderPass、
   * Bloom 的若干次模糊、OutputPass），读到的只会是**最后一个 pass** ——
   * OutputPass 就是一个全屏方块，于是显示“1 draw call”，完全没意义。
   * 关掉自动清零、每帧开头自己清一次，拿到的才是整帧总量。
   */
  renderer.info.autoReset = false;

  /**
   * 上一帧的完整渲染统计快照。
   *
   * 【为什么要快照而不是直接读 renderer.info】
   * info 在一帧之内是**不断累加**的：帧开头清零 → 阴影 pass →
   * 主 pass → 后期各 pass。外部代码在任意时刻读它，
   * 拿到的是“读的那一瞬间累加到哪儿了”。
   * 探针是异步的，它的 await 可能恰好落在帧中间，
   * 于是读出“仅 252 个三角面”这种莫名其妙的数字。
   *
   * 帧末统一快照，stats() 只读快照 —— 什么时候问都是同一个答案。
   */
  const snapshot = { calls: 0, triangles: 0, lines: 0, points: 0 };



  applyShadowSettings();

  /* ═════ 场景与相机 ═════ */

  const scene = new Scene();
  scene.background = new Color(theme.get().color.void);

  const view = VIEWS.player;
  const camera = new PerspectiveCamera(view.fov, 1, 0.05, 60);
  camera.position.set(...view.position);

  /* ═════ 后期 ═════ */

  let composer = null;
  let bloomPass = null;

  function buildComposer() {
    disposeComposer();
    if (!profile().postfx) return;

    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));

    // 泛光参数很关键：
    // 泛光只留给灯泡最亮的核心。原 threshold 0.82 / strength 0.34
    // 会把白牌和浅色木沿也拖进 Bloom，导致整张桌子蒙上一层白雾。
    bloomPass = new UnrealBloomPass(new Vector2(1, 1), 0.12, 0.42, 0.94);
    composer.addPass(bloomPass);

    // OutputPass 必须放最后：它负责色调映射 + sRGB 转换。
    // 少了这一 pass，后期开启后画面会变得又亮又灌（因为跳过了 tone mapping）
    composer.addPass(new OutputPass());

    resizeComposer();
  }

  function disposeComposer() {
    if (!composer) return;
    composer.dispose();
    composer = null;
    bloomPass = null;
  }

  function applyShadowSettings() {
    const p = profile();
    renderer.shadowMap.enabled = p.shadow;
    renderer.shadowMap.type = PCFSoftShadowMap;
    /**
     * 场景绝大部分时间是静止的，阴影图不应每帧重绘。
     * autoUpdate=false 后，只有显式设置 needsUpdate 的帧才渲染 shadow pass。
     * 发牌/翻牌/下注动画期间由 invalidateShadows() 临时连续刷新。
     */
    renderer.shadowMap.autoUpdate = false;
    // 开关阴影后必须强制重编译所有材质的 shader，
    // 否则已存在的材质不会重新拿到阴影 uniform
    renderer.shadowMap.needsUpdate = true;
  }

  let shadowRefreshUntil = 0;

  function invalidateShadows(durationMs = 0) {
    renderer.shadowMap.needsUpdate = true;
    shadowRefreshUntil = Math.max(shadowRefreshUntil, performance.now() + Math.max(0, durationMs));
    requestFrame();
  }

  /**
   * 静态牌桌不需要永久占用 GPU。场景变化时唤醒一帧；动画通过
   * shadowRefreshUntil 保持连续渲染，结束后自动休眠。
   */
  function requestFrame() {
    if (running && rafId === null && document.visibilityState !== 'hidden') {
      lastTime = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  /* ═════ 尺寸 ═════ */

  let width = 1;
  let height = 1;

  function resize() {
    const rect = container.getBoundingClientRect();
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));

    const dpr = Math.min(globalThis.devicePixelRatio ?? 1, profile().pixelRatioCap);

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);

    camera.aspect = width / height;
    // 竖屏时水平视野会被碎揉，牌桌两头会出画。
    // 横屏基准 fov 适用于 16:9；更窄就抬 fov 把桌子装回来。
    camera.fov = fovFor(camera.aspect);
    camera.updateProjectionMatrix();

    resizeComposer();
    invalidateShadows(40);
  }

  /**
   * 根据宽高比算垂直 fov。
   *
   * 原理：three 的 fov 是**垂直**的。屏幕变窄时垂直 fov 不变，
   * 但水平 fov = 2*atan(tan(fov/2) * aspect) 会变小 → 桌子被裁。
   * 所以锁住一个水平 fov 目标，反推垂直 fov。
   */
  function fovFor(aspect) {
    const base = VIEWS.player.fov;
    const baseAspect = 16 / 9;
    if (aspect >= baseAspect) return base;

    const targetHalfH = Math.tan((base * Math.PI) / 360) * baseAspect;
    const halfV = Math.atan(targetHalfH / aspect);
    // 上限 70°：再大就成鱼眼，近处的牌会被拉变形
    return Math.min(70, (halfV * 360) / Math.PI);
  }

  function resizeComposer() {
    if (!composer) return;
    const dpr = renderer.getPixelRatio();
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    bloomPass?.setSize(width * dpr, height * dpr);
  }

  const observer =
    typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  observer?.observe(container);
  globalThis.addEventListener?.('resize', resize);

  /* ═════ 画质变更 ═════ */

  const offPerf = perf.onChange(() => {
    applyShadowSettings();
    buildComposer();
    resize();
    log.info(`渲染参数已重建（${perf.tier}）`);
    bus.emit('stage3d:quality', { tier: perf.tier });
  });

  /* ═════ 循环 ═════ */

  /** @type {Set<(dt:number, elapsed:number)=>void>} */
  const updaters = new Set();
  /**
   * 渲染**之后**的回调。
   *
   * 为什么必须分开：`preserveDrawingBuffer: false` 时，
   * canvas 的绘制缓冲只在本帧渲染完、且控制权还没交回浏览器合成器之前有效。
   * 在渲染前读会拿到一片全零 —— 探针最初就踩了这个坑。
   */
  const afterUpdaters = new Set();

  let rafId = null;
  let running = false;
  let forceContinuous = false;
  let lastTime = 0;
  let elapsed = 0;
  let frames = 0;

  function frame(now) {
    rafId = null;
    if (!running) return;

    // dt 封顶 100ms：切回前台时 dt 可能是几秒，
    // 不封顶会让尘埃粒子一下子飞到天边去
    const dt = lastTime ? Math.min(now - lastTime, 100) : 16.7;
    lastTime = now;
    elapsed += dt;
    frames += 1;

    // 自己清零（autoReset 已关），这样 info 统计的是整帧所有 pass 的总量
    renderer.info.reset();

    // 动态物体运动期间逐帧更新；静止后自动冻结阴影贴图。
    if (renderer.shadowMap.enabled && now <= shadowRefreshUntil) {
      renderer.shadowMap.needsUpdate = true;
    }

    for (const fn of updaters) {
      try {
        fn(dt, elapsed);
      } catch (err) {
        log.error('渲染回调异常，已移除', err);
        updaters.delete(fn);
      }
    }

    if (composer) composer.render(dt / 1000);
    else renderer.render(scene, camera);

    // 帧末快照：此刻 info 才是整帧的完整累加值。
    // 放在 afterUpdaters **之前**，这样渲染后回调里读 stats()
    // 拿到的就是刚刚完成的这一帧，而不是再上一帧。
    snapshot.calls = renderer.info.render.calls;
    snapshot.triangles = renderer.info.render.triangles;
    snapshot.lines = renderer.info.render.lines;
    snapshot.points = renderer.info.render.points;

    for (const fn of afterUpdaters) {
      try {
        fn(dt, elapsed);
      } catch (err) {
        log.error('渲染后回调异常，已移除', err);
        afterUpdaters.delete(fn);
      }
    }

    // 房间、桌子和 UI 大部分时间完全静止。只在动画/交互期间继续逐帧画，
    // 其余时间保留 Canvas 上一帧，GPU 开销降为接近零。
    if (forceContinuous || now <= shadowRefreshUntil) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function start() {
    if (running) return;
    running = true;
    lastTime = 0;
    requestFrame();
  }

  function stop() {
    running = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  /** 页面隐藏时真正停渲染，而不是任由浏览器节流 */
  function onVisibility() {
    if (document.visibilityState === 'hidden') stop();
    else if (mounted) { start(); invalidateShadows(40); }
  }
  document.addEventListener('visibilitychange', onVisibility);

  let mounted = true;

  /* ═════ 主题 ═════ */

  const offTheme = theme.onChange((t) => {
    scene.background = new Color(t.color.void);
    invalidateShadows(40);
  });

  buildComposer();
  resize();

  return {
    renderer,
    scene,
    camera,
    canvas,

    get size() {
      return { width, height };
    },
    get running() {
      return running;
    },
    get frames() {
      return frames;
    },
    get postfx() {
      return Boolean(composer);
    },

    start,
    stop,
    resize,
    /** 请求刷新阴影；durationMs>0 时在动画期间持续刷新 */
    invalidateShadows,
    /** 仅供确实需要永久逐帧更新的效果使用；牌桌默认按需渲染。 */
    setContinuous(on) {
      forceContinuous = Boolean(on);
      if (forceContinuous) requestFrame();
    },
    requestRender(durationMs = 0) {
      invalidateShadows(durationMs);
    },

    /** 注册每帧回调。返回取消函数 */
    onFrame(fn) {
      updaters.add(fn);
      return () => updaters.delete(fn);
    },

    /**
     * 注册**渲染之后**的回调。
     * 想读回像素（截图、像素级自检）必须用这个，onFrame 里读到的是上一帧或全零。
     */
    onAfterFrame(fn) {
      afterUpdaters.add(fn);
      return () => afterUpdaters.delete(fn);
    },

    /** 渲染信息，调试面板用 */
    info() {
      const i = renderer.info;
      return {
        // 渲染计数读上一完整帧快照，不直接读本帧正在累加的 i.render
        calls: snapshot.calls,
        triangles: snapshot.triangles,
        lines: snapshot.lines,
        points: snapshot.points,
        geometries: i.memory.geometries,
        textures: i.memory.textures,
        programs: i.programs?.length ?? 0,
        pixelRatio: renderer.getPixelRatio(),
        postfx: Boolean(composer),
        shadow: renderer.shadowMap.enabled,
      };
    },

    dispose() {
      mounted = false;
      stop();
      offPerf();
      offTheme();
      observer?.disconnect();
      globalThis.removeEventListener?.('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      updaters.clear();
      afterUpdaters.clear();
      disposeComposer();
      renderer.dispose();
      canvas.remove();
    },
  };
}
