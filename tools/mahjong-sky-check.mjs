/**
 * 天空与房间朝向专项验收。
 *
 * 为什么单独一个脚本而不是塞进 mahjong-shot.mjs：
 *   那个脚本已经 1600 行、跑一轮很久，而本次改动要反复调参（方位、亮度），
 *   需要一个能快速重跑的窄口径工具。
 *
 * 它回答四个“光看代码看不出来”的问题：
 *   1. 房间真的转了吗？障子（半透明面）现在到底在 +Z 还是 -Z？
 *   2. 掋け軸的射线打中了侧墙还是打空了？挂在哪面墙上？
 *   3. 天空球的太阳与 environment 的高光方位是否一致（旋转符号推导对不对）？
 *   4. 各机位能不能看到天空，屋内到底亮了还是暗了？
 */

import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8894;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = join(ROOT, '_shots');
const CDP_PORT = 9224;
const PROFILE = join(ROOT, '_sky-profile');

const VIEWPORT = { width: 1440, height: 900 };

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const browserPath = CANDIDATES.find((p) => existsSync(p));
if (!browserPath) {
  console.error('没找到 Chrome / Edge，无法做无头验收');
  process.exit(1);
}

await mkdir(SHOTS, { recursive: true });

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: ROOT,
  env: { ...process.env, CASINO_PORT: String(PORT), CASINO_NO_OPEN: '1' },
  stdio: ['ignore', 'ignore', 'pipe'],
});
let serverErr = '';
server.stderr.on('data', (d) => { serverErr += d; });

const browser = spawn(browserPath, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${PROFILE}`,
  `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  'about:blank',
], { stdio: 'ignore' });

let failed = false;
let ws = null;

try {
  await waitForHttp(`${BASE}/index.html`);
  const wsUrl = await waitForPageTarget();

  ws = new WebSocket(wsUrl);
  const pending = new Map();
  let msgId = 0;
  const consoleErrors = [];
  const pageErrors = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: res, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else res(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails.exception?.description ?? 'unknown');
    }
  });

  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', () => rej(new Error('CDP 连不上')), { once: true });
  });

  const send = (method, params = {}) => {
    const id = ++msgId;
    return new Promise((res, rej) => {
      pending.set(id, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          rej(new Error(`CDP 超时：${method}`));
        }
      }, 60000);
    });
  };

  const evalJs = async (expression, awaitPromise = false) => {
    const r = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise,
    });
    if (r.exceptionDetails) {
      throw new Error(`页面求值出错：${r.exceptionDetails.exception?.description ?? ''}`);
    }
    return r.result.value;
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width, height: VIEWPORT.height,
    deviceScaleFactor: 1, mobile: false,
  });

  /*
   * 必须先清 localStorage。
   * 本机可能存着上一次手动调的方位/亮度，不清的话验收量到的不是默认值。
   */
  await send('Page.navigate', { url: `${BASE}/?game=mahjong&preview=1` });
  await sleep(500);
  await evalJs("localStorage.clear(); location.reload(); 1");
  await sleep(300);
  await send('Page.navigate', { url: `${BASE}/?game=mahjong&preview=1` });

  await poll(async () => await evalJs('!!window.__mahjong'), 240, 500);
  // 等 HDR 解码 + PMREM 烧完
  await poll(
    async () => await evalJs("!!document.querySelector('.mj-stage')?.dataset.sky"),
    120, 500,
  );
  await sleep(1200);

  /* ═════ 1. 房间朝向 ═════ */

  console.log('\n══ 1. 房间朝向与障子位置 ══');

  const orient = await evalJs(`(() => {
    const { stage } = window.__mahjong;
    const THREE_Box3 = stage.board.group.constructor;
    const room = stage.room;

    // 找出所有半透明材质（障子纸/玻璃）的网格，量它们的世界位置
    let n = 0, sumZ = 0, minZ = 1e9, maxZ = -1e9, minX = 1e9, maxX = -1e9;
    let minY = 1e9, maxY = -1e9;
    room.model.updateWorldMatrix(true, true);
    room.model.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (!mats.some((m) => m && m.transparent && m.opacity < 0.5)) return;
      n += 1;
      const g = o.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld);
      sumZ += (bb.min.z + bb.max.z) / 2;
      minZ = Math.min(minZ, bb.min.z); maxZ = Math.max(maxZ, bb.max.z);
      minX = Math.min(minX, bb.min.x); maxX = Math.max(maxX, bb.max.x);
      minY = Math.min(minY, bb.min.y); maxY = Math.max(maxY, bb.max.y);
    });

    return {
      rotationY: stage.room.getDiagnostics().rotationY,
      shojiMeshes: n,
      shojiCenterZ: n ? sumZ / n : null,
      shojiZ: [minZ, maxZ], shojiX: [minX, maxX], shojiY: [minY, maxY],
    };
  })()`);

  console.log(`  房间 rotationY = ${orient.rotationY} rad (期望 ≈ 3.1416)`);
  console.log(`  障子网格数 = ${orient.shojiMeshes}`);
  if (orient.shojiMeshes) {
    console.log(`  障子 Z 范围 = [${orient.shojiZ.map((v) => v.toFixed(2))}]  中心 Z = ${orient.shojiCenterZ.toFixed(2)}`);
    console.log(`  障子 X 范围 = [${orient.shojiX.map((v) => v.toFixed(2))}]`);
    console.log(`  障子 Y 范围 = [${orient.shojiY.map((v) => v.toFixed(2))}]`);
  }

  check(Math.abs(orient.rotationY - Math.PI) < 0.01, '房间已绕 Y 转半圈');
  check(orient.shojiMeshes > 0, '找到障子（半透明）网格');
  check(
    orient.shojiCenterZ !== null && orient.shojiCenterZ < -2,
    `障子已转到玩家对面（-Z），实测中心 Z = ${orient.shojiCenterZ?.toFixed(2)}`,
  );

  /* ═════ 2. 掋け軸 ═════ */

  console.log('\n══ 2. 掋け軸贴墙 ══');

  const scroll = await evalJs(`(() => {
    const d = JSON.parse(document.querySelector('.mj-stage').dataset.roomProps);
    return d.props.scroll;
  })()`);

  const sp = scroll.placements[0];
  console.log(`  位置 = [${sp.position}]`);
  console.log(`  射线命中距离 = ${sp.mountDistance}`);
  console.log(`  归一后尺寸 = [${scroll.fittedSize.map((v) => v.toFixed(3))}]`);

  check(sp.mountDistance !== null, '掋け軸射线命中了墙面（未用回退坐标）');
  check(
    sp.position[0] < -2.5,
    `掋け軸贴在 -X 侧墙上（X = ${sp.position[0]}，应 < -2.5）`,
  );
  check(
    Math.abs(sp.position[2]) < 1.5,
    `掋け軸 Z 在房间中部（Z = ${sp.position[2]}）`,
  );

  /* ═════ 3. 天空与环境 ═════ */

  console.log('\n══ 3. 天空球与环境反射 ══');

  const skyInfo = await evalJs(
    "JSON.parse(document.querySelector('.mj-stage').dataset.sky)",
  );
  console.log(`  ${JSON.stringify(skyInfo)}`);

  check(skyInfo.source === 'ninomaru-teien', '天空源 = ninomaru-teien');
  check(skyInfo.visible === true, '天空球可见');
  check(skyInfo.hasSkyMap === true, '天空球已挂上 HDR 贴图');
  check(skyInfo.hasEnvironment === true, 'scene.environment 已设置（PMREM）');
  check(skyInfo.radius < 40, `天空球半径 ${skyInfo.radius} < camera.far 40`);
  check(
    Math.abs(skyInfo.rotationDeg + skyInfo.envRotationDeg) < 0.1,
    `天空与环境旋转取反（${skyInfo.rotationDeg}° vs ${skyInfo.envRotationDeg}°）`,
  );

  /* ═════ 4. 方位一致性（天空球 vs environment）═════ */

  console.log('\n══ 4. 太阳方位一致性 ══');

  /*
   * 验证思路：把相机指向「按公式算出来的太阳方向」，看太阳是不是真在画面中心。
   *
   * 为什么不用镶面球探针（上一版的做法，已删）：
   *   scene.environment 只影响 PBR 材质的反射，它自己不会显影。
   *   而那个探针场景里一个几何体都没有，CubeCamera 渲染出来是空画面，
   *   “最亮点”量到的其实是噪声——那 80.9° 的偏差是验证方法的错，不是被测代码的错。
   *
   * 现在分两路各拍一张，两路都要把太阳落在画面中心：
   *   A 天空球：equirect(UVMapping, repeat.x=-1) + mesh.rotation.y
   *   B 环境光：把 scene.environment 那张 PMREM 临时接到 scene.background，
   *              配 backgroundRotation = environmentRotation
   *
   * B 路可以代表 environment，是因为两者在 shader 里是同一形式：
   * background 用 backgroundRotation * vWorldDirection，
   * environment 用 envMapRotation * reflectVec，且用的是**同一张** cubeUV 贴图。
   * 所以它验的正是 environment 实际在用的那份数据与旋转约定。
   *
   * 不比绝对亮度：无头 SwiftShader 下两路的数值不可比，
   * 但「高光落在屏幕哪里」是几何事实，与光栅化精度无关。
   */
  const azimuth = await evalJs(`(async () => {
    const { stage } = window.__mahjong;
    const mod = await import('/vendor/three/three.module.js');
    const {
      Vector3, WebGLRenderTarget, PerspectiveCamera, SRGBColorSpace, Euler,
    } = mod;

    const skyMesh = stage.scene.getObjectByName('mahjong-sky');

    /* ── 从 HDR 像素算出太阳的世界方向 ── */

    const img = skyMesh.material.map.image;
    const W = img.width, H = img.height;
    const data = img.data;

    let best = -1, bx = 0, by = 0;
    // 只扫上半球（太阳在天上），步长 2 兼顾精度与开销
    for (let y = 0; y < H / 2; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const i = (y * W + x) * 4;
        const L = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
        if (L > best) { best = L; bx = x; by = y; }
      }
    }

    /*
     * 贴图像素 → 世界方向。
     *
     * SphereGeometry 的 UV：u 绕 +Y 轴、从 +Z 方向起算；v=0 在北极。
     * BackSide 配 repeat.x=-1 又把 u 翻了一次，所以要用 (1-u) 回到几何 u。
     * 最后再叠上天空球自己的 rotation.y。
     */
    const u = bx / W;
    const theta = (by / H) * Math.PI;
    const phi = (1 - u) * Math.PI * 2;
    const dir = new Vector3(
      -Math.sin(theta) * Math.sin(phi),
      Math.cos(theta),
      -Math.sin(theta) * Math.cos(phi),
    ).normalize().applyAxisAngle(new Vector3(0, 1, 0), skyMesh.rotation.y);

    const azim = Math.atan2(dir.x, dir.z) * 180 / Math.PI;
    const elev = Math.asin(dir.y) * 180 / Math.PI;

    /* ── 探针相机：直指这个方向 ── */

    const SIZE = 256;
    const FOV = 30;
    const rt = new WebGLRenderTarget(SIZE, SIZE);
    rt.texture.colorSpace = SRGBColorSpace;

    const cam = new PerspectiveCamera(FOV, 1, 0.1, 60);
    cam.position.set(0, 1.2, 0);
    cam.lookAt(dir.x * 20, 1.2 + dir.y * 20, dir.z * 20);
    cam.updateMatrixWorld(true);

    /**
     * 量高光在画面里的位置，返回偏离画面中心的角度。
     *
     * 取饱和区质心而不是单个最亮像素：ACES 会把太阳压成一大片白，
     * 单点最亮在那片白里是随机的，质心才稳定。
     */
    function probe() {
      const prev = stage.renderer.getRenderTarget();
      stage.renderer.setRenderTarget(rt);
      stage.renderer.clear();
      stage.renderer.render(stage.scene, cam);
      stage.renderer.setRenderTarget(prev);

      const buf = new Uint8Array(SIZE * SIZE * 4);
      stage.renderer.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, buf);

      let wsum = 0, cx = 0, cy = 0, peak = 0;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const i = (y * SIZE + x) * 4;
          const L = (buf[i] * 0.2126 + buf[i + 1] * 0.7152 + buf[i + 2] * 0.0722) / 255;
          if (L > peak) peak = L;
          // 权重用 L^8 突出高光，把天空漫射的贡献压下去
          const w = Math.pow(L, 8);
          wsum += w; cx += x * w; cy += y * w;
        }
      }
      if (wsum <= 1e-9) return { found: false };

      cx /= wsum; cy /= wsum;
      // readRenderTargetPixels 从左下角开始，NDC 也是下为 -1，两边一致
      const ndcX = (cx / (SIZE - 1)) * 2 - 1;
      const ndcY = (cy / (SIZE - 1)) * 2 - 1;
      const t = Math.tan(FOV / 2 * Math.PI / 180);
      const offDeg = Math.atan(Math.hypot(ndcX * t, ndcY * t)) * 180 / Math.PI;
      return { found: true, ndc: [ndcX, ndcY], offDeg, peak };
    }

    /* ── A 路：天空球 ── */

    /*
     * 隐掩除天空球外的一切顶层节点。
     * 不隐的话屋顶与墙会把天空挡掉，探针量到的就是墙面。
     */
    const hidden = [];
    for (const child of stage.scene.children) {
      if (child === skyMesh) continue;
      if (child.visible) { hidden.push(child); child.visible = false; }
    }

    const skyProbe = probe();

    /* ── B 路：environment（临时当背景）── */

    skyMesh.visible = false;
    const prevBg = stage.scene.background;
    const prevBgRot = stage.scene.backgroundRotation.clone();
    const prevBgInt = stage.scene.backgroundIntensity;

    stage.scene.background = stage.scene.environment;
    stage.scene.backgroundRotation.copy(stage.scene.environmentRotation);
    stage.scene.backgroundIntensity = 1;

    const envProbe = probe();

    /* ── 恢复现场 ── */

    stage.scene.background = prevBg;
    stage.scene.backgroundRotation.copy(prevBgRot);
    stage.scene.backgroundIntensity = prevBgInt;
    skyMesh.visible = true;
    for (const child of hidden) child.visible = true;
    rt.dispose();
    stage.requestRender();

    return {
      pixel: [bx, by], u, azim, elev,
      sky: skyProbe, env: envProbe,
    };
  })()`, true);

  console.log(`  HDR 太阳像素 [${azimuth.pixel}]  u=${azimuth.u.toFixed(3)}`);
  console.log(`    → 推导的世界方位角 ${azimuth.azim.toFixed(1)}°  仰角 ${azimuth.elev.toFixed(1)}°`);
  console.log('  相机直指该方向，量高光偏离画面中心多少度：');
  console.log(`    天空球      偏离 ${azimuth.sky.found ? azimuth.sky.offDeg.toFixed(1) + '°' : '未找到高光'}`
    + (azimuth.sky.found ? `  峰值亮度 ${azimuth.sky.peak.toFixed(3)}` : ''));
  console.log(`    environment 偏离 ${azimuth.env.found ? azimuth.env.offDeg.toFixed(1) + '°' : '未找到高光'}`
    + (azimuth.env.found ? `  峰值亮度 ${azimuth.env.peak.toFixed(3)}` : ''));

  check(
    Math.abs(azimuth.elev - 20) < 8,
    `HDR 太阳仰角与 manifest 实测值对得上（${azimuth.elev.toFixed(1)}° ≈ 20°）`,
  );

  /*
   * 天空球容差紧（太阳是锐利的小点），environment 容差宽：
   * PMREM 会把太阳模糊成一大块，质心会被周围亮天拉偏。
   * 重点不是精确到几度，而是它不能差 90° 或正好反向。
   */
  check(
    azimuth.sky.found && azimuth.sky.offDeg < 6,
    `天空球的太阳落在画面中心（偏 ${azimuth.sky.offDeg?.toFixed(1)}° < 6°）`,
  );
  check(
    azimuth.env.found && azimuth.env.offDeg < 14,
    `environment 的高光也落在同一方向（偏 ${azimuth.env.offDeg?.toFixed(1)}° < 14°）`,
  );


  /* ═════ 5. 各机位能否看到天空 + 屏幕亮度 ═════ */

  console.log('\n══ 5. 各机位取景与亮度 ══');

  const views = ['table', 'room', 'corner', 'overhead'];
  const report = {};

  for (const view of views){
    await evalJs(`window.__mahjong.stage.set('view', ${JSON.stringify(view)})`, true);
    await sleep(700);

    const m = await evalJs(`(() => {
      const { stage } = window.__mahjong;
      const cam = stage.camera;
      const sky = stage.scene.getObjectByName('mahjong-sky');
      const mat = sky.material;

      /*
       * 天空入镜判定：掩码渲染。
       *
       * 「球在不在视锥内」完全没用——天空球包住了整个场景，视锥判定恒为真，
       * 可实际上它几乎全被墙和屋顶挡着。而当前渠道读不了截图，
       * 没法靠肉眼确认，所以改成让 GPU 自己数。
       *
       * 做法：把天空球临时涂成纯品红并关掉色调映射，渲染一帧，数品红像素。
       * 关 toneMapped 是关键——ACES 会把品红拧成别的颜色，判据就失效了。
       *
       * 分 pure / tinted 两档只是为了容错，**不能**据此区分「直接看到」
       * 和「透过障子看到」：障子 alpha 只有 0.148，品红透过率高达 85%，
       * 透过它的天空照样会落进 pure 档。实测 room 机位 pure 20.5%、
       * tinted 0.4%，而那 20.5% 基本全是透过障子看到的。
       * 所以两档相加才是「天空可见占比」这一个指标。
       */
      const saved = {
        map: mat.map, toneMapped: mat.toneMapped, color: mat.color.clone(),
      };
      mat.map = null;
      mat.toneMapped = false;
      mat.color.setRGB(1, 0, 1);
      mat.needsUpdate = true;

      /*
       * 直接画到默认 framebuffer 再读，省一个 render target。
       * 同一个 JS 执行帧内 render 完立刻 readPixels 是安全的——
       * drawing buffer 还没被合成器 swap 掉。之后 requestRender 会重画回正常画面。
       */
      stage.renderer.clear();
      stage.renderer.render(stage.scene, cam);

      const gl = stage.renderer.getContext();
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);

      let pure = 0, tinted = 0, total = 0;
      // 步长 4 像素采样，够精确又不至于卡住
      for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
          const i = (y * w + x) * 4;
          const r = buf[i] / 255, g = buf[i + 1] / 255, b = buf[i + 2] / 255;
          total += 1;
          if (r > 0.85 && b > 0.85 && g < 0.15) pure += 1;
          else if (r > 0.25 && b > 0.25 && g < r * 0.75 && g < b * 0.75) tinted += 1;
        }
      }

      mat.map = saved.map;
      mat.toneMapped = saved.toneMapped;
      mat.color.copy(saved.color);
      mat.needsUpdate = true;
      stage.requestRender();

      return {
        fov: cam.fov,
        pos: cam.position.toArray().map(v => +v.toFixed(3)),
        // 天空（含透过障子的部分）占画面的比例
        skyVisible: (pure + tinted) / total,
      };
    })()`);

    // 数屏幕里有多少比例的像素是“亮的”，用于判断屋内是否被泛光洗平
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const stats = await evalJs(`(async () => {
      const img = new Image();
      img.src = 'data:image/png;base64,${shot.data}';
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0, bright = 0, dark = 0, n = 0;
      for (let i = 0; i < d.length; i += 16) {
        const L = (d[i] * 0.2126 + d[i+1] * 0.7152 + d[i+2] * 0.0722) / 255;
        sum += L; n += 1;
        if (L > 0.75) bright += 1;
        if (L < 0.06) dark += 1;
      }
      return {
        mean: sum / n,
        brightRatio: bright / n,
        darkRatio: dark / n,
      };
    })()`, true);

    report[view] = { ...m, ...stats };
    console.log(
      `  ${view.padEnd(9)} fov ${String(m.fov).padStart(3)}  `
      + `平均亮度 ${stats.mean.toFixed(3)}  `
      + `高光占比 ${(stats.brightRatio * 100).toFixed(1)}%  `
      + `死黑占比 ${(stats.darkRatio * 100).toFixed(1)}%  `
      + `天空可见 ${(m.skyVisible * 100).toFixed(1)}%`,
    );

    await writeFile(join(SHOTS, `sky-${view}.png`), Buffer.from(shot.data, 'base64'));
  }

  /*
   * 房间全景应该明显比对局机位亮——因为它正对着障子和屋外天空。
   * 反之则说明要么天空没亮、要么机位还对着墙。
   */
  check(
    report.room.mean > report.table.mean,
    `房间全景比对局机位亮（${report.room.mean.toFixed(3)} > ${report.table.mean.toFixed(3)}）`,
  );
  check(
    report.table.brightRatio < 0.5,
    `对局机位未被泛光洗白（高光占比 ${(report.table.brightRatio * 100).toFixed(1)}% < 50%）`,
  );
  check(
    report.table.darkRatio < 0.5,
    `对局机位未死黑（死黑占比 ${(report.table.darkRatio * 100).toFixed(1)}% < 50%）`,
  );

  /*
   * 天空到底看不看得见，按机位分开卡。
   *
   * room 是这次改动的主展示机位，必须真的看到天空；
   * 而 table 近景不看窗外是预期行为（俯角 41°、FOV 20°，
   * 视野上边缘仍朝下 31°）。
   * 仍然断言它，是因为哪天有人调俯角让天空入镜了，那是重大构图变化，
   * 应该被这条红掉提醒，而不是悄悄改变了对局观感。
   */
  check(
    report.room.skyVisible > 0.05,
    `房间全景真的看到了天空（占画面 ${(report.room.skyVisible * 100).toFixed(1)}% > 5%）`,
  );
  check(
    report.corner.skyVisible > 0.02,
    `斜侧机位也能看到天空（占画面 ${(report.corner.skyVisible * 100).toFixed(1)}% > 2%）`,
  );
  check(
    report.table.skyVisible < 0.01,
    `对局近景只拍桌面，不直接看到天空`
    + `（${(report.table.skyVisible * 100).toFixed(1)}% < 1%）`,
  );

  /* ═════ 6. 面板开关 ═════ */

  console.log('\n══ 6. 面板开关天空 ══');

  await evalJs("window.__mahjong.stage.set('view', 'room')", true);
  await sleep(500);

  await evalJs("window.__mahjong.stage.set('sky', 'off')", true);
  await sleep(900);
  const offInfo = await evalJs(
    "JSON.parse(document.querySelector('.mj-stage').dataset.sky)",
  );
  console.log(`  关闭后：${JSON.stringify(offInfo)}`);
  check(offInfo.visible === false, '关闭后天空球隐藏');
  check(
    offInfo.hasEnvironment === true,
    '关闭后仍保留 environment（退回 hotel-room，不能让木头变塑料）',
  );
  check(offInfo.source === 'hotel-room', '关闭后反射源 = hotel-room');

  await evalJs("window.__mahjong.stage.set('sky', 'ninomaru-teien')", true);
  await sleep(900);
  const backInfo = await evalJs(
    "JSON.parse(document.querySelector('.mj-stage').dataset.sky)",
  );
  check(backInfo.visible === true && backInfo.source === 'ninomaru-teien', '可以切回天空');

  /* ═════ 7. 照明与房间朝向绑定 ═════ */

  console.log('\n══ 7. 天光方向 ══');

  const lightInfo = await evalJs(
    "JSON.parse(document.querySelector('.mj-stage').dataset.lighting)",
  );
  console.log(`  ${JSON.stringify(lightInfo)}`);
  check(
    lightInfo.skyPosition[2] < 0,
    `天光从 -Z（障子那侧）斜射，Z = ${lightInfo.skyPosition[2]}`,
  );
  check(
    lightInfo.hemi < lightInfo.sky,
    `半球泛光低于有方向的天光（hemi ${lightInfo.hemi} < sky ${lightInfo.sky}）`,
  );

  /* ═════ 8. 照明模式互斥 ═════ */

  console.log('\n══ 8. 照明模式（天光 / 开灯 互斥）══');

  /**
   * 切模式并回收一组度量。
   *
   * 除了读诊断，还要**真的看画面**：模式表填错、天空染色没生效这类问题
   * 在诊断里全是"正常"的，只有量像素才暴露。
   */
  async function measureMode(id) {
    await evalJs(`window.__mahjong.stage.set('lightMode', ${JSON.stringify(id)})`, true);
    await sleep(800);

    const diag = await evalJs(`({
      lighting: JSON.parse(document.querySelector('.mj-stage').dataset.lighting),
      sky: JSON.parse(document.querySelector('.mj-stage').dataset.sky),
      envIntensity: window.__mahjong.stage.state.envIntensity,
    })`);

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const px = await evalJs(`(async () => {
      const img = new Image();
      img.src = 'data:image/png;base64,${shot.data}';
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0, n = 0, rs = 0, gs = 0, bs = 0;
      for (let i = 0; i < d.length; i += 16) {
        rs += d[i]; gs += d[i+1]; bs += d[i+2];
        sum += d[i] * 0.2126 + d[i+1] * 0.7152 + d[i+2] * 0.0722;
        n += 1;
      }
      return {
        mean: sum / n / 255,
        // 暖冷比：>1 偏暖（开灯），<1 偏冷（天光）
        warmth: rs / Math.max(1, bs),
      };
    })()`, true);

    return { ...diag, ...px };
  }

  await evalJs("window.__mahjong.stage.set('view', 'table')", true);
  await sleep(400);

  const day = await measureMode('daylight');
  const lamp = await measureMode('lamp');

  for (const [name, m] of [['天光', day], ['开灯', lamp]]) {
    console.log(
      `  ${name}  spot ${String(m.lighting.spot).padStart(5)}`
      + `  sky ${String(m.lighting.sky).padStart(5)}`
      + `  hemi ${String(m.lighting.hemi).padStart(4)}`
      + `  env ${String(m.envIntensity).padStart(4)}`
      + `  投影源 ${m.lighting.shadowFrom.padEnd(4)}`
      + `  天空染色 ${m.sky.tint}`
      + `  画面亮度 ${m.mean.toFixed(3)}`
      + `  暖冷比 ${m.warmth.toFixed(3)}`,
    );
  }

  /* 互斥性：一个模式的主光亮，另一个必须暗 */
  check(
    day.lighting.spot === 0,
    `天光模式下灯是全关的（spot = ${day.lighting.spot}）`,
  );
  check(
    lamp.lighting.spot > 0,
    `开灯模式下灯亮着（spot = ${lamp.lighting.spot}）`,
  );
  check(
    lamp.lighting.sky < day.lighting.sky * 0.2,
    `开灯模式下天光大幅降低（${lamp.lighting.sky} < ${day.lighting.sky} 的两成）`,
  );
  check(
    lamp.lighting.sky > 0,
    `但天光不为 0，障子仍微微透亮（sky = ${lamp.lighting.sky}）`,
  );

  /* 阴影必须且只能有一盏在投，且随模式转移 */
  check(
    day.lighting.shadowCasters === 1 && day.lighting.shadowFrom === 'sky',
    '天光模式由方向光投影（关灯后若不转移，牌就一点阴影都没有）',
  );
  check(
    lamp.lighting.shadowCasters === 1 && lamp.lighting.shadowFrom === 'spot',
    '开灯模式由聚光投影',
  );
  check(
    day.lighting.skyShadow === true && day.lighting.spotShadow === false,
    '天光模式：方向光投影、聚光不投',
  );
  check(
    lamp.lighting.spotShadow === true && lamp.lighting.skyShadow === false,
    '开灯模式：聚光投影、方向光不投',
  );

  /* 方向光阴影图的精度必须够画出一张牌 */
  check(
    day.lighting.sunShadowMmPerPixel < 5,
    `方向光阴影精度 ${day.lighting.sunShadowMmPerPixel}mm/像素，`
    + `远小于牌宽 20mm（默认 ±5m 时是 9.8，牌影只有 2 像素会糊掉）`,
  );

  /* 屋外与屋内必须同步，不能出现「屋里点灯、窗外白天」 */
  check(
    day.sky.tint === '#ffffff',
    `天光模式天空不染色（${day.sky.tint}）`,
  );
  check(
    lamp.sky.tint !== '#ffffff',
    `开灯模式天空被压暗压蓝（${lamp.sky.tint}）`,
  );
  check(
    lamp.envIntensity < day.envIntensity * 0.3,
    `开灯模式环境反射大幅降低（${lamp.envIntensity} < ${day.envIntensity} 的三成）`,
  );

  /* 画面必须真的不一样，而且色温方向要对 */
  check(
    Math.abs(day.mean - lamp.mean) > 0.02,
    `两种照明的画面亮度有明显差别（${day.mean.toFixed(3)} vs ${lamp.mean.toFixed(3)}）`,
  );
  check(
    lamp.warmth > day.warmth,
    `开灯比天光暖（暖冷比 ${lamp.warmth.toFixed(3)} > ${day.warmth.toFixed(3)}）`,
  );

  /* ═════ 9. 阴影是否真的画出来了 ═════ */

  console.log('\n══ 9. 阴影实际存在性 ══');

  /*
   * 为什么必须单独验这一条：
   *
   * 上面那些断言只能证明 castShadow = true，**不能**证明画面上真有阴影。
   * 方向光的阴影用正交相机，若 near/far 没覆盖桌面所在的深度区间，
   * 或者正交范围偏出了桌子，阴影图会是全空——此时 shadowCasters 仍是 1、
   * shadowFrom 仍是 sky，所有断言照样全绿，而画面上一道影子都没有。
   *
   * 这次改动刚好把阴影从聚光（透视，near/far 0.2~4）转到了方向光
   * （正交，near/far 2.5~8.5、范围 ±1.1m），是最容易踩这个坑的地方。
   *
   * 唯一可靠的验证是把阴影开关切一下、看画面有没有变。
   */
  async function shadowDelta(modeId) {
    await evalJs(`window.__mahjong.stage.set('lightMode', ${JSON.stringify(modeId)})`, true);
    await sleep(600);

    /*
     * 必须用**斜侧**机位，不能用俯视。
     *
     * 开灯模式的聚光在桌子正上方垂直向下照，而俯视机位也在正上方——
     * 光线方向与视线几乎重合时，阴影完全藏在物体自己正下方，
     * 一个像素都看不到（正午从飞机往下看没有影子，同一个道理）。
     * 第一版用 overhead 测，开灯模式得 0.0%，那是机位选错、
     * 不是阴影没画出来。
     *
     * corner 在桌子斜上方约 50°，两种光源的阴影都能露出来。
     */
    await evalJs("window.__mahjong.stage.set('view', 'corner')", true);
    await sleep(600);

    const grab = async () => {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      return evalJs(`(async () => {
        const img = new Image();
        img.src = 'data:image/png;base64,${s.data}';
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        // 只取画面中央 50%：桌子在那儿，边缘的墙不参与比较
        const x0 = (c.width * 0.25) | 0, y0 = (c.height * 0.25) | 0;
        const w = (c.width * 0.5) | 0, h = (c.height * 0.5) | 0;
        const d = g.getImageData(x0, y0, w, h).data;
        const out = [];
        for (let i = 0; i < d.length; i += 4) {
          out.push(d[i] * 0.2126 + d[i+1] * 0.7152 + d[i+2] * 0.0722);
        }
        return out;
      })()`, true);
    };

    await evalJs('window.__mahjong.stage.lighting.setShadow(true); window.__mahjong.stage.requestRender()');
    await sleep(500);
    const withShadow = await grab();

    await evalJs('window.__mahjong.stage.lighting.setShadow(false); window.__mahjong.stage.requestRender()');
    await sleep(500);
    const without = await grab();

    // 还原，别把关阴影的状态留下
    await evalJs('window.__mahjong.stage.lighting.setShadow(true); window.__mahjong.stage.requestRender()');
    await sleep(300);

    let changed = 0;
    let sumAbs = 0;
    for (let i = 0; i < withShadow.length; i++) {
      const diff = Math.abs(withShadow[i] - without[i]);
      sumAbs += diff;
      // 阈值 6/255：躲开无头渲染的浮点抖动，又能抓住真实的明暗变化
      if (diff > 6) changed += 1;
    }

    return {
      changedRatio: changed / withShadow.length,
      meanDelta: sumAbs / withShadow.length,
    };
  }

  const dayShadow = await shadowDelta('daylight');
  const lampShadow = await shadowDelta('lamp');

  console.log(`  天光（方向光投影）  受影响像素 ${(dayShadow.changedRatio * 100).toFixed(1)}%  平均亮度差 ${dayShadow.meanDelta.toFixed(2)}`);
  console.log(`  开灯（聚光投影）    受影响像素 ${(lampShadow.changedRatio * 100).toFixed(1)}%  平均亮度差 ${lampShadow.meanDelta.toFixed(2)}`);
  console.log(
    '  （量的是「开关阴影后画面变了多少」，'
    + '这是唯一能证明阴影真的被渲染出来的办法）',
  );

  check(
    dayShadow.changedRatio > 0.01,
    `天光模式的阴影真的画出来了（开关阴影使 ${(dayShadow.changedRatio * 100).toFixed(1)}% 的桌面像素变化 > 1%）`,
  );
  check(
    lampShadow.changedRatio > 0.01,
    `开灯模式的阴影真的画出来了（${(lampShadow.changedRatio * 100).toFixed(1)}% > 1%）`,
  );

  /* 两个模式各存一张图 */
  for (const [id, label] of [['daylight', 'day'], ['lamp', 'lamp']]) {
    await evalJs(`window.__mahjong.stage.set('lightMode', ${JSON.stringify(id)})`, true);
    await sleep(700);
    const s = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SHOTS, `light-${label}.png`), Buffer.from(s.data, 'base64'));

    await evalJs("window.__mahjong.stage.set('view', 'room')", true);
    await sleep(700);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SHOTS, `light-${label}-room.png`), Buffer.from(r.data, 'base64'));
    await evalJs("window.__mahjong.stage.set('view', 'table')", true);
    await sleep(400);
  }

  /* ═════ 10. 面板与键盘快捷键 ═════ */

  console.log('\n══ 10. 面板照明控件与 L 快捷键 ══');

  /*
   * 前面的验收都直接调 stage API，只能证明底层能切，不能证明用户真的能操作。
   * 这里走真实 DOM change 事件，再走一次 window keydown，覆盖两条入口。
   */
  const uiSwitch = await evalJs(`(async () => {
    const rows = [...document.querySelectorAll('.mj-row')];
    const byLabel = (label) => rows.find(
      (r) => r.querySelector('.mj-row__label')?.textContent.trim() === label
    );
    const select = byLabel('照明')?.querySelector('select');
    const envRange = byLabel('环境光')?.querySelector('input');
    if (!select || !envRange) return { missing: true };

    // A. 模拟用户在下拉框选「开灯」
    select.value = 'lamp';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 100 && window.__mahjong.stage.state.lightMode !== 'lamp'; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    // 等 addSelect 的 afterChange 把滑块与存档同步完
    await new Promise((r) => setTimeout(r, 100));

    const afterSelect = {
      mode: window.__mahjong.stage.state.lightMode,
      select: select.value,
      envState: window.__mahjong.stage.state.envIntensity,
      envInput: Number(envRange.value),
    };

    // B. 模拟用户按 L，应该切回 daylight，同时反向同步下拉框与滑块
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'L', bubbles: true }));
    for (let i = 0; i < 100 && window.__mahjong.stage.state.lightMode !== 'daylight'; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    await new Promise((r) => setTimeout(r, 100));

    const afterKey = {
      mode: window.__mahjong.stage.state.lightMode,
      select: select.value,
      envState: window.__mahjong.stage.state.envIntensity,
      envInput: Number(envRange.value),
      saved: JSON.parse(localStorage.getItem('mahjong-look-v6') ?? '{}'),
    };

    /*
     * C. 在天光模式手调环境光为 0.57、并刷新。
     *
     * 切模式应该重置到推荐值，但**刷新页面不应该重置**。
     * 这是两个不同场景：前者跨模式，旧值不适用；后者仍是同一模式，
     * 用户的微调必须保留。第一版 applyLightMode 首屏也重置，
     * 导致 currentLook 明明存了 envIntensity，刷新后却永远回到 0.65。
     */
    envRange.value = '0.57';
    envRange.dispatchEvent(new Event('input', { bubbles: true }));
    envRange.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));

    const beforeReload = JSON.parse(localStorage.getItem('mahjong-look-v6') ?? '{}');

    return {
      missing: false,
      afterSelect,
      afterKey,
      beforeReload,
      requestReload: true,
    };
  })()`, true);

  check(!uiSwitch.missing, '面板存在「照明」下拉框与「环境光」滑块');
  if (!uiSwitch.missing) {
    console.log(`  下拉选开灯：${JSON.stringify(uiSwitch.afterSelect)}`);
    console.log(`  按 L 切天光：${JSON.stringify(uiSwitch.afterKey)}`);

    check(
      uiSwitch.afterSelect.mode === 'lamp' && uiSwitch.afterSelect.select === 'lamp',
      '下拉框可以切到开灯，UI 与 state 一致',
    );
    check(
      Math.abs(uiSwitch.afterSelect.envState - 0.08) < 1e-6
        && Math.abs(uiSwitch.afterSelect.envInput - 0.08) < 1e-6,
      '切到开灯后环境光重置到 0.08，滑块位置同步',
    );
    check(
      uiSwitch.afterKey.mode === 'daylight' && uiSwitch.afterKey.select === 'daylight',
      '按 L 可以切回天光，下拉框反向同步',
    );
    check(
      Math.abs(uiSwitch.afterKey.envState - 0.65) < 1e-6
        && Math.abs(uiSwitch.afterKey.envInput - 0.65) < 1e-6,
      '按 L 切回后环境光恢复 0.65，滑块同步',
    );
    check(
      uiSwitch.afterKey.saved.lightMode === 'daylight'
        && Math.abs(uiSwitch.afterKey.saved.envIntensity - 0.65) < 1e-6,
      '快捷键切换结果已写入 mahjong-look-v6 存档',
    );

    check(
      Math.abs(uiSwitch.beforeReload.envIntensity - 0.57) < 1e-6,
      '手调环境光 0.57 已写入存档',
    );

    /* 真的刷新一次，确认首屏不会把手调值重置回 0.65*/
    await evalJs('location.reload(); 1');
    await poll(async () => {
      const v = await evalJs('window.__mahjong?.stage?.state?.envIntensity');
      return Math.abs((v ?? -1) - 0.57) < 1e-6;
    }, 180, 300);

    const afterReload = await evalJs(`({
      mode: window.__mahjong.stage.state.lightMode,
      envIntensity: window.__mahjong.stage.state.envIntensity,
      input: Number([...document.querySelectorAll('.mj-row')]
        .find(r => r.querySelector('.mj-row__label')?.textContent.trim() === '环境光')
        ?.querySelector('input')?.value),
    })`);
    console.log(`  刷新后保留微调：${JSON.stringify(afterReload)}`);
    check(
      afterReload.mode === 'daylight'
        && Math.abs(afterReload.envIntensity - 0.57) < 1e-6
        && Math.abs(afterReload.input - 0.57) < 1e-6,
      '刷新后仍是天光 + 环境光 0.57，state 与滑块都保留手调值',
    );
  }

  /* 回到默认模式，别把非默认状态留在 localStorage 里 */
  await evalJs("localStorage.removeItem('mahjong-look-v6'); window.__mahjong.stage.set('lightMode', 'daylight')", true);
  await sleep(400);

  /* ═════ 错误 ═════ */

  const realErrors = consoleErrors.filter((e) => !/favicon/i.test(e));
  if(realErrors.length || pageErrors.length) {
    failed = true;
    console.log('\n══ 控制台错误 ══');
    for (const e of realErrors) console.log(`  [console] ${e}`);
    for (const e of pageErrors) console.log(`  [page] ${e}`);
  } else {
    console.log('\n✓ 无控制台错误');
  }

  console.log(`\n截图已写入 _shots/sky-*.png 与 _shots/light-*.png`);
} catch (err) {
  failed = true;
  console.error('\n验收失败：', err.message);
  if (serverErr) console.error('服务器 stderr：', serverErr);
} finally {
  try { ws?.close(); } catch { /* 已关 */ }
  browser.kill();
  server.kill();
  await sleep(300);
  await rm(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}

console.log(failed ? '\n✗ 有失败项' : '\n✓ 全部通过');
process.exit(failed ? 1 : 0);

function check(ok, label) {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failed = true;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function poll(fn, times, gap) {
  for (let i = 0; i < times; i++) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(gap);
  }
  throw new Error('等待超时');
}

async function waitForHttp(url) {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* 还没起来 */ }
    await sleep(250);
  }
  throw new Error('服务器没起来');
}

async function waitForPageTarget() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* 浏览器还没起来 */ }
    await sleep(250);
  }
  throw new Error('拿不到 CDP page target');
}
