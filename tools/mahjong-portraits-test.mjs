/** 可玩麻将浏览器烟测。独立进程/临时配置，不复用用户浏览器。 */
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const probe = net.createServer();
await new Promise((r) => probe.listen(0, '127.0.0.1', r));
const port = probe.address().port;
await new Promise((r) => probe.close(r));
const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
]
  .filter(Boolean)
  .find(existsSync);
if (!browserPath) throw new Error('未找到浏览器');
const profile = await mkdtemp(path.join(os.tmpdir(), 'mj-play-'));
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  env: { ...process.env, CASINO_PORT: String(port), CASINO_NO_OPEN: '1' },
  stdio: 'ignore',
});
let browser,
  ws,
  id = 0;
const pending = new Map(),
  errors = [];
try {
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await sleep(100);
  }
  browser = spawn(
    browserPath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--disable-extensions',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--mute-audio',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let target;
  for (let i = 0; i < 100; i++) {
    try {
      const p = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
      target = (await fetch(`http://127.0.0.1:${p}/json/list`).then((r) => r.json())).find(
        (t) => t.type === 'page',
      );
      if (target) break;
    } catch {}
    await sleep(100);
  }
  if (!target) throw new Error('浏览器启动超时');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  ws.addEventListener('message', (event) => {
    const m = JSON.parse(event.data);
    if (pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      clearTimeout(p.timer);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown')
      errors.push(
        m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text,
      );
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await new Promise((r, j) => {
    ws.addEventListener('open', r, { once: true });
    ws.addEventListener('error', j, { once: true });
  });
  function send(method, params = {}) {
    const key = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error('超时 ' + method));
      }, 90000);
      pending.set(key, { resolve, reject, timer });
      ws.send(JSON.stringify({ id: key, method, params }));
    });
  }
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url: base + '/?game=mahjong' });
  for (let i = 0; i < 160; i++) {
    if (await evaluate('Boolean(window.__mahjong?.controller)')) break;
    await sleep(250);
  }
  assert.ok(await evaluate('Boolean(window.__mahjong?.controller)'), '启动超时');

  const diagnostics = () => evaluate('window.__mahjong.stage.board.getDiagnostics().seatPlates');
  let plates = await diagnostics();
  assert.equal(plates.style, 'playing-card');
  assert.equal(plates.count, 4);
  assert.ok(plates.seats.every(p => !p.visible), '开局前隐藏照片牌');
  await evaluate('document.querySelector(".mj-start-actions button").click()');
  for (let i = 0; i < 120; i++) {
    if (await evaluate('window.__mahjong.controller.getSnapshot().players.every(p => p.handCount > 0)')) break;
    await sleep(100);
  }
  // 让正常按需渲染自行完成动画，不能通过手动 tick 掩盖停帧。
  await sleep(3900);
  plates = await diagnostics();
  assert.equal(plates.facesLoaded, 4);
  assert.equal(plates.backLoaded, true);
  assert.ok(plates.seats.every(p => p.visible && Math.abs(p.flip) < 1e-6), '四家落桌后应全部翻开');
  assert.deepEqual(plates.seats.map(p => p.yaw), [0, Math.PI/2, Math.PI, -Math.PI/2]);
  assert.equal(plates.frameHasWoodMap, false);
  const shots = path.join(root, '_shots');
  await mkdir(shots, {recursive:true});
  const shot = await send('Page.captureScreenshot', {format:'png'});
  await writeFile(path.join(shots, 'mahjong-photo-cards.png'), Buffer.from(shot.data, 'base64'));

  // 用真实模块的可控时钟验证盖牌、分批落桌、翻面及新局重置。
  const motion = await evaluate(`(async () => {
    const {createSeatPlates} = await import('./js/mahjong/view3d/seat-plate.js');
    const cards = createSeatPlates();
    const state = window.__mahjong.controller.getSnapshot();
    const now = performance.now();
    cards.update({...state, handId: 100001});
    cards.tick(now + 400);
    const early = cards.getDiagnostics();
    cards.tick(now + 2100);
    const covered = cards.getDiagnostics();
    cards.tick(now + 4000);
    const revealed = cards.getDiagnostics();
    cards.update({...state, handId: 100002});
    const reset = cards.getDiagnostics();
    cards.dispose();
    return {early, covered, revealed, reset};
  })()`);
  assert.equal(motion.early.seats.filter(p => p.visible).length, 1);
  assert.ok(motion.early.seats[0].position[1] > motion.revealed.seats[0].position[1]);
  assert.ok(motion.covered.seats.every(p => p.visible && p.flip === Math.PI));
  assert.ok(motion.revealed.seats.every(p => p.flip === 0));
  assert.ok(motion.reset.seats.every(p => !p.visible));
  await evaluate('window.__mahjong.controller.restart()');
  const restarted = await diagnostics();
  assert.ok(restarted.seats.every(p => !p.visible || p.flip > 0), '重开必须重播盖牌出场，而不是保留上一局正面');
  await sleep(3900);
  plates = await diagnostics();
  assert.ok(plates.seats.every(p => p.visible && p.flip === 0), '重开后动画正常完成');
  assert.deepEqual(errors, []);
  console.log('PASS: 麻将四方照片牌、红色牌背、朝向、落桌翻面、重开及浏览器无错误');
  console.log(JSON.stringify(plates, null, 2));
} finally {
  for (const p of pending.values()) clearTimeout(p.timer);
  ws?.close();
  for (const process of [browser, server])
    if (process) {
      const end = new Promise((r) => process.once('exit', r));
      process.kill();
      await Promise.race([end, sleep(2000)]);
    }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
