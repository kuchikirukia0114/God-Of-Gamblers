import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const browserPath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(existsSync);
assert(browserPath, 'Chrome/Edge required');
const port = 8918, cdp = 9359;
const profile = resolve(tmpdir(), `ddz-photos-${Date.now()}`);
const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, CASINO_PORT: String(port), CASINO_NO_OPEN: '1' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, label) {
  for (let i = 0; i < 160; i++) { if (await fn()) return; await sleep(200); }
  throw new Error(`Timeout: ${label}`);
}
let browser, ws;
try {
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${port}/doudizhu.html`)).ok; } catch { return false; } }, 'server');
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
  let targets;
  await until(async () => { try { targets = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json(); return targets.some(t => t.type === 'page'); } catch { return false; } }, 'browser');
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  let id = 0; const pending = new Map(), errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); } }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async expression => {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  await call('Runtime.enable'); await call('Page.enable');
  await call('Page.navigate', { url: `http://127.0.0.1:${port}/doudizhu.html` });
  await until(() => evaluate('Boolean(window.__doudizhuReady)'), 'waiting for start');
  await evaluate("document.querySelector('#start-game').click();document.querySelector('#dz-pot-confirm').click()");
  await until(() => evaluate('Boolean(window.__doudizhu.snapshot().openingStage === "ready" && window.__doudizhu.table().photos.every(p => p.ready && !p.animating))'), 'three photos drop settled');
  await mkdir(resolve(root, '_shots'), { recursive: true });

  // 1. 开局掉落完成：三张皆竖放（portrait）、盖着（!faceUp）
  const initialPhotos = await evaluate('window.__doudizhu.table().photos');
  assert.equal(initialPhotos.length, 3);
  assert(initialPhotos.every(p => p.orientation === 'portrait' && !p.faceUp && !p.revealed));
  assert(initialPhotos.every(p => Math.abs(p.width - 0.073 * 0.95) < 1e-8 && Math.abs(p.height - 0.113 * 0.95) < 1e-8));
  const initialShot = await call('Page.captureScreenshot', { format: 'png' });
  await writeFile(resolve(root, '_shots/doudizhu-photo-cards-seat.png'), Buffer.from(initialShot.data, 'base64'));

  // 2. 点击「叫地主」按钮：触发揭晓动画（农民直接翻面，地主先旋转 90° 横放再翻面）
  await evaluate("document.querySelector('#bid-call').click()");
  await until(() => evaluate('window.__doudizhu.table().photos.every(p => p.revealed && p.faceUp && !p.animating)'), 'bid reveal settled');
  const afterBid = await evaluate('window.__doudizhu.table().photos');
  assert.equal(afterBid[0].orientation, 'landscape');
  assert(afterBid[0].landlord && afterBid[0].faceUp);
  assert(afterBid.slice(1).every(p => p.orientation === 'portrait' && !p.landlord && p.faceUp));
  const revealShot = await call('Page.captureScreenshot', { format: 'png' });
  await writeFile(resolve(root, '_shots/doudizhu-three-photo-cards.png'), Buffer.from(revealShot.data, 'base64'));

  // 3. 测试各座位当地主
  for (const seat of [1, 2, -1]) {
    await evaluate(`window.__doudizhu.photoPlayers({landlord:${seat}})`);
    const updated = await evaluate('window.__doudizhu.table().photos');
    assert.equal(updated.filter(p => p.landlord).length, seat === -1 ? 0 : 1);
    updated.forEach((p, i) => assert.equal(p.orientation, i === seat ? 'landscape' : 'portrait'));
  }

  // 4. 测试头像回退
  await evaluate("window.__doudizhu.photoPlayers({landlord:2, avatars:['./missing-photo.png']})");
  await until(() => evaluate("window.__doudizhu.table().photos[0].ready && window.__doudizhu.table().photos[0].source.endsWith('harry.webp')"), 'fallback');
  assert((await evaluate('window.__doudizhu.table().photos[0].source')).endsWith('harry.webp'));

  // 5. 测试重开一局：手牌发完后重新触发空中掉落盖牌动画
  await evaluate('window.__doudizhu.restart()');
  assert.equal(await evaluate('window.__doudizhu.snapshot().openingStage'), 'idle');
  await evaluate("document.querySelector('#start-game').click();document.querySelector('#dz-pot-confirm').click()");
  await until(() => evaluate('window.__doudizhu.table().photos.some(p => p.animating)'), 'restart drop started');
  await until(() => evaluate('window.__doudizhu.table().photos.every(p => !p.revealed && !p.faceUp && !p.animating)'), 'restart drop settled');
  const reset = await evaluate('window.__doudizhu.table().photos');
  assert(reset.every(p => p.orientation === 'portrait' && !p.faceUp));

  const count = await evaluate("(() => { let n=0; window.__doudizhu.room().scene.traverse(o=>{if(/^doudizhu-photo-seat-/.test(o.name))n++}); return n; })()");
  assert.equal(count, 3);
  await evaluate("window.dispatchEvent(new Event('casino2d-settings-changed'))");
  assert.equal((await evaluate('window.__doudizhu.table().photos')).length, 3);

  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log('PASS: drop face-down portrait, bid reveal (landlord turn+flip, farmers flip), all landlord seats, fallback, restart; no JS exceptions.');
  console.log(JSON.stringify({ initialPhotos, afterBid }, null, 2));
} finally {
  ws?.close(); browser?.kill(); server.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}
