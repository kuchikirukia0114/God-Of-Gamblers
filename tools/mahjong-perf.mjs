/**
 * 麻将牌渲染开销实测。
 *
 * 回答一个具体问题：翡翠牌底用了 transmission，
 * 摆满 136 张牌以后会不会卡？
 *
 * 不猜，直接量：
 *
 * 注意：摆盘做出来之后，桌上本来就已经有 136 张牌了。
 * 这个脚本是在那之上**额外**铺牌，所以绝对值里包含了摆盘本身。
 * 有用的是「每多一张牌的边际成本」，那个数不受基底影响。
 *   · 每种牌数（1 / 34 / 136）各测一遍
 *   · 每种牌数下翡翠（透射）与焰彩（实心）各测一遍
 *   · 取中位数而不是平均值，避开偶发的 GC 尖刺
 *
 * 重要：无头 Chrome 走的是 SwiftShader 软件光栅化，绝对值比真实 GPU 慢很多。
 * 所以只看**比值**（翡翠 ÷ 焰彩），不看绝对毫秒数。
 * 比值才能告诉我们“透射到底多花了几成”。
 *
 * 用法：node tools/mahjong-perf.mjs
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8897;
const BASE = `http://127.0.0.1:${PORT}`;
const CDP_PORT = 9334;
const PROFILE = path.join(os.tmpdir(), `mj-perf-${process.pid}-${Date.now()}`);

const VIEWPORT = { width: 1440, height: 900 };

/** 要对比的牌底预设，顺序即输出顺序 */
const BACKS = ['amber', 'jade-lite', 'jade'];

/** 每种组合量多少帧。前几帧要编译着色器，会弃掉 */
const FRAMES = 24;
const WARMUP = 6;

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);

const browserPath= CANDIDATES.find((p) => existsSync(p));
if (!browserPath) {
  console.error('✗ 没找到 Chrome / Edge');
  process.exit(1);
}

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: ROOT,
  env: { ...process.env, CASINO_PORT: String(PORT), CASINO_NO_OPEN: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverErr = '';
server.stderr.on('data', (d) => { serverErr += d.toString(); });

await waitForHttp(`${BASE}/`, 80);

const browser = spawn(browserPath, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--hide-scrollbars',
  `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
  '--enable-unsafe-swiftshader',
  '--use-gl=angle',
  'about:blank',
], { stdio: 'ignore' });

const wsUrl = await waitForPageTarget();
const ws = new WebSocket(wsUrl);
const pending = new Map();
let msgId = 0;

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', () => reject(new Error('CDP 连接失败')), { once: true });
});

function send(method, params = {}) {
  msgId += 1;
  const id = msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }
    }, 180000);
  });
}

async function evaluate(expression, awaitPromise = false) {
  const r = await send('Runtime.evaluate', {
    expression, awaitPromise, returnByValue: true,
  });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  }
  return r.result.value;
}

let failed = false;
try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false,
  });

  await send('Page.navigate', { url: `${BASE}/?game=mahjong&preview=1` });

  const ready = await poll(
    () => evaluate('!!(window.__mahjong && document.querySelector(".mj-stage canvas"))'),
    90, 500,
  );
  if (!ready) throw new Error('超时：舞台未就绪');

  const info = await evaluate('({ renderer: window.__mahjong.stage.renderer.capabilities.isWebGL2 ? "WebGL2" : "WebGL1" })');
  console.log(`环境：无头 Chrome + SwiftShader软渲染，${info.renderer}，${VIEWPORT.width}×${VIEWPORT.height}`);
  console.log('绝对毫秒比真实 GPU 慢很多，只看比值。\n');

  /*
   * 向场景里铺 N 张牌。
   *
   * 摆成一个方阵而不是堆在一处：重叠在一起会被早期深度测试剔掉，
   * 测出来的数偏乐观。铺开才接近真实牌局的填充率。
   */
  await evaluate(`
    window.__perf = (() => {
      const { stage } = window.__mahjong;
      const y = 0.40 + 0.0109 / 2;
      const tiles = [];
      function setCount(n) {
        while (tiles.length > n) { const t = tiles.pop(); t.dispose(); }
        while (tiles.length < n) {
          const i = tiles.length;
          const t = stage.tiles.create(stage.tiles.faces[i % stage.tiles.faces.length]);
          const col = i % 17, row = Math.floor(i / 17);
          t.group.position.set((col - 8) * 0.021, y, (row - 4) * 0.028);
          stage.scene.add(t.group);
          tiles.push(t);
        }
        return tiles.length;
      }
      return { setCount };
    })();
    'ok'
  `);

  /*
   * 测一组帧。
   *
   * 直接调 renderer.render 而不是等 rAF：舞台是按需渲染的，
   * 等 rAF 量到的是“浏览器多久叫我一次”，不是“一帧多贵”。
   *
   * finish() 必须调：WebGL 命令是异步提交的，不阻塞的话
   * 测到的只是“往驱动里塞命令”的时间，跟实际渲染耗时无关。
   */
  const measure = `(count, back) => {
    const { stage } = window.__mahjong;
    stage.tiles.setBack(back);
    window.__perf.setCount(count);

    const r = stage.renderer;
    const gl = r.getContext();
    const samples = [];
    for (let i = 0; i < ${FRAMES + WARMUP}; i++) {
      const t0 = performance.now();
      r.render(stage.scene, stage.camera);
      gl.finish();
      samples.push(performance.now() - t0);
    }
    const kept = samples.slice(${WARMUP}).sort((a, b) => a - b);
    return {
      count,
      back,
      median: kept[Math.floor(kept.length / 2)],
      min: kept[0],
      max: kept[kept.length - 1],
      calls: r.info.render.calls,
      triangles: r.info.render.triangles,
    };
  }`;

  await evaluate(`window.__measure = ${measure}; 'ok'`);

  /*
   * 多轮交替测，每个组合取各轮里最快的那次。
   *
   * 为什么要这样：SwiftShader 是 CPU 光栅化，很容易被后台任务、
   * 纹理上传、着色器编译干扰。单轮里某个组合被撞一下，
   * 就会出现「34 张比 136 张还慢」这种明显不合理的数。
   *
   * 取最小值而不是平均值：干扰只会让某次变慢，不会让它变快，
   * 所以最快的那次最接近真实开销。
   */
  const ROUNDS = 3;
  const best = new Map();

  for (let round = 0; round < ROUNDS + 1; round += 1) {
    for (const count of [1, 34, 136]) {
      for (const back of BACKS) {
        const r = await evaluate(`window.__measure(${count}, '${back}')`);
        // 第 0 轮只用来预热：建 render target、编译着色器、上传缓冲
        if (round === 0) continue;
        const key = `${count}|${back}`;
        const hit = best.get(key);
        if (!hit || r.median < hit.median) best.set(key, r);
      }
    }
  }

  const rows = [...best.values()].sort(
    (a, b) => a.count - b.count || BACKS.indexOf(a.back) - BACKS.indexOf(b.back),
  );

  /*
   * 只把 draw call 和三角面当作结论依据。
   *
   * 帧时在无头 SwiftShader 下根本不稳：同一组合多轮之间能差好几倍，
   * 甚至出现「136 张比 34 张还快」。CPU 光栅化受后台任务影响太大，
   * 拿它算比值只会得出自相矛盾的结论。
   *
   * draw call 和三角面则是渲染器自己数出来的，完全确定，
   * 而且正好能回答我们真正关心的问题：透射到底多做了多少工作。
   */
  console.log('牌数   牌底         draw calls   三角面      （帧时不可信，仅列出）');
  console.log('─'.repeat(70));
  for (const r of rows) {
    console.log(
      `${String(r.count).padStart(3)}   ${r.back.padEnd(10)}  `
      + `${String(r.calls).padStart(8)}   ${String(r.triangles).padStart(8)}`
      + `   ${r.median.toFixed(1).padStart(6)} ms`,
    );
  }

  /*
   * 每张牌的边际成本。
   *
   * 用 (136 张 - 1 张) ÷ 135 算，把房间、摆件、桌子这些固定开销减掉，
   * 剩下的就是「每多一张牌要多画多少」。这才是能外推到整局的数。
   */
  console.log('\n每多一张牌的边际成本：');
  for (const back of BACKS) {
    const one = rows.find((r) => r.count === 1 && r.back === back);
    const many = rows.find((r) => r.count === 136 && r.back === back);
    const perTile = (many.calls - one.calls) / 135;
    const triPerTile = (many.triangles - one.triangles) / 135;
    console.log(
      `  ${back.padEnd(11)} ${perTile.toFixed(1)} draw call / 张，`
      + `${triPerTile.toFixed(0)} 三角面 / 张`,
    );
  }

  const a = rows.find((r) => r.count === 136 && r.back === 'amber');
  const j = rows.find((r) => r.count === 136 && r.back === 'jade');
  console.log(
    `\n满桌 136 张：焰彩 ${a.calls} calls / ${a.triangles} 面，`
    + `翡翠 ${j.calls} calls / ${j.triangles} 面`,
  );
  console.log(
    `  → 透射让 draw call ×${(j.calls / a.calls).toFixed(2)}、`
    + `三角面 ×${(j.triangles / a.triangles).toFixed(2)}`,
  );
  console.log(
    '\n原因：transmission pass 会把**整个不透明场景**再画一遍，'
    + '\n而牌身（象牙白那层）本身就是不透明的，所以牌越多这一遍越贵。'
    + '\n它不是「整场一次的固定开销」——这一点此前判断错了。',
  );
} catch (err) {
  failed = true;
  console.error(`\n✗ ${err.message}`);
  if (serverErr.trim()) console.error(serverErr);
} finally {
  try { ws.close(); } catch { /* ignore */ }
  try { browser.kill(); } catch { /* ignore */ }
  try { server.kill(); } catch { /* ignore */ }
  await sleep(400);
  await rm(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}

process.exit(failed ? 1 : 0);

/* ─────────────────── */

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function poll(fn, tries, gap) {
  for (let i = 0; i < tries; i += 1) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(gap);
  }
  return null;
}

async function waitForHttp(url, tries) {
  for (let i = 0; i < tries; i += 1) {
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(150);
    }
  }
  throw new Error(`服务器启动超时\n${serverErr}`);
}

async function waitForPageTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* 还没起来 */
    }
    await sleep(250);
  }
  throw new Error('等不到 CDP 页面 target');
}
