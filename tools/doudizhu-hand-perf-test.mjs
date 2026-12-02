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
const port = 8920, cdp = 9361;
const profile = resolve(tmpdir(), `ddz-hand-perf-${Date.now()}`);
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

  await until(() => evaluate('Boolean(window.__doudizhuReady)'), 'boot');
  await mkdir(resolve(root, '_shots'), {recursive: true});
  const shot = async name => {
    const png = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(resolve(root, `_shots/${name}.png`), Buffer.from(png.data,'base64'));
  };
  const read = () => evaluate(`({state:window.__doudizhu.snapshot(), table:window.__doudizhu.table(),
    own:window.__doudizhu.hand(), start:!document.querySelector('#dz-start').hidden,
    actions:!document.querySelector('#dz-actions').hidden,
    visibleOwn: [...document.querySelectorAll('.dz-hand-card')].filter(b=>b.style.visibility !== 'hidden').length,
    enabledOwn: document.querySelectorAll('.dz-hand-card:not(:disabled)').length})`);

  await evaluate(`(() => {
    window.__handPerf = {frames:0, renders:0, duplicateFrames:0, maxPerFrame:0, deltas:[], phase:'idle'};
    let previous = window.__doudizhu.room().renderCount(), last = performance.now();
    function sample(now) {
      const p = window.__handPerf;
      if(p.stop)return;
      const stage = window.__doudizhu.snapshot().openingStage;
      const current = window.__doudizhu.room().renderCount();
      if(stage === 'dealing') {
        const n=current-previous;
        p.frames++;p.renders+=n;p.maxPerFrame=Math.max(p.maxPerFrame,n);
        if(n>1)p.duplicateFrames++;
        if(now-last<1000)p.deltas.push(now-last);
      }
      previous=current;last=now;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  })()`);
  await evaluate("document.querySelector('#start-game').click();document.querySelector('#dz-pot-confirm').click()");
  await until(() => evaluate('window.__doudizhu.snapshot().openingStage === "ready"'), 'ready');
  await sleep(400);

  const inspect = `(() => {
    const cards=[...document.querySelectorAll('.dz-hand-card')].sort((a,b)=>+a.style.gridColumn-+b.style.gridColumn);
    const hits=cards.map(b=>{const r=b.getBoundingClientRect(); const el=document.elementFromPoint(r.left+6,r.top+14)?.closest('.dz-hand-card'); return {id:b.dataset.cardId,visible:el?.dataset.cardId===b.dataset.cardId,z:getComputedStyle(b).zIndex};});
    return {hits, order:cards.map(b=>b.dataset.cardId), dom:[...document.querySelectorAll('.dz-hand-card')].map(b=>b.dataset.cardId),
      settled:cards.every(b=>getComputedStyle(b).transform==='none' && getComputedStyle(b).perspective==='none' && getComputedStyle(b.querySelector('.dz-hand-card__flip')).transform==='none' && b.querySelector('.dz-hand-card__back').hidden),
      active:cards.some(b=>b.classList.contains('is-flipping') || b.classList.contains('is-sorting'))};
  })()`;
  const initialHand = await evaluate(inspect);
  const perf = await evaluate(`(() => {
    const p=window.__handPerf;p.stop=true;
    const deltas=p.deltas.slice().sort((a,b)=>a-b);
    return {frames:p.frames,renders:p.renders,duplicateFrames:p.duplicateFrames,maxPerFrame:p.maxPerFrame,
      meanFrameMs:deltas.reduce((a,b)=>a+b,0)/Math.max(1,deltas.length),p95FrameMs:deltas[Math.floor(deltas.length*.95)],worstFrameMs:deltas.at(-1),
      scheduling:window.__doudizhu.room().renderScheduling()};
  })()`);
  assert.ok(initialHand.hits.every(p=>p.visible), '理牌后每张牌左上角不得被相邻牌反盖');
  assert.deepEqual(initialHand.dom,initialHand.order, '理牌完成后DOM顺序必须与屏幕顺序一致');
  assert.ok(initialHand.hits.every((p,i)=>Number(p.z)===i+1), '稳定层级必须按手牌列递增');
  assert.equal(initialHand.settled,true, '翻面和理牌结束后必须释放临时3D合成状态');
  assert.equal(initialHand.active,false);
  assert.ok(perf.maxPerFrame<=1, '发牌时同一帧至多绘制一次3D房间');
  await shot('doudizhu-hand-layering-fixed');
  await until(() => evaluate('window.__doudizhu.table().photos.every(p=>p.ready && !p.animating)'), 'photos');
  await evaluate("document.querySelector('#bid-call').click()");
  await until(() => evaluate('window.__doudizhu.hand().cards===20 && !window.__doudizhu.snapshot().busy'), 'landlord hand');
  await sleep(400);
  const landlordHand = await evaluate(inspect);
  assert.equal(landlordHand.hits.length,20);
  assert.ok(landlordHand.hits.every(p=>p.visible), '补入底牌后的20张手牌也必须保持正确遮挡顺序');
  assert.ok(landlordHand.hits.every((p,i)=>Number(p.z)===i+1));
  await shot('doudizhu-landlord-layering-fixed');
  const report={perf,initialHand,landlordHand};
  await writeFile(resolve(root,'_shots/doudizhu-hand-perf.json'),JSON.stringify(report,null,2));
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS: 17/20张手牌点数区可见、稳定层级、动画清理与每帧一次房间绘制');
  console.log(JSON.stringify(perf,null,2));
} finally {
  ws?.close(); browser?.kill(); server.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}
