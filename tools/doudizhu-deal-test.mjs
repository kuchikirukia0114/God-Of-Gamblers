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
const port = 8919, cdp = 9360;
const profile = resolve(tmpdir(), `ddz-deal-${Date.now()}`);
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
  let frame = await read();
  assert.equal(frame.state.openingStage, 'idle');
  assert.equal(frame.start, true);
  assert.equal(frame.actions, false);
  assert.equal(frame.table.bottom, 0);
  assert.deepEqual(frame.table.opponents, [0,0]);
  assert.equal(frame.own.cards, 0);
  assert.ok(frame.table.opening.deckVisible);
  assert.equal(frame.table.opening.deckLayers,54);
  assert.ok(frame.table.opening.deckHeightMm > 20 && frame.table.opening.deckHeightMm < 30);
  assert.equal(frame.table.cardRendering.antialias,true);
  assert.equal(frame.table.cardRendering.roundedGeometry,true);
  assert.equal(frame.table.cardRendering.alphaCutout,0);
  assert.equal(await evaluate('document.querySelector(".jelly-wallet-sign")?.textContent'), '¥');
  assert.equal(await evaluate('document.querySelector("#wallet-val")?.textContent'), '14400');
  assert.equal(await evaluate('document.querySelectorAll("#dz-counter-well .dz-counter__cell").length'), 15);
  assert.equal(await evaluate('[...document.querySelectorAll("#dz-counter-well .dz-counter__cell")].reduce((s,c)=>s+Number(c.dataset.count),0)'), 54);
  assert.equal(await evaluate('document.querySelectorAll("#dz-counter-well .dz-counter__hat").length'), 2);
  await shot('doudizhu-deal-idle');
  await evaluate("document.querySelector('#start-game').click()");
  assert.equal(await evaluate('document.querySelector("#dz-pot-panel")?.classList.contains("is-open")'), true, '点击开始对局应弹出底池滑块面板');
  assert.equal(await evaluate('document.querySelector("#dz-pot-amount")?.textContent'), '¥100');
  await shot('doudizhu-pot-panel-open');
  await evaluate(`(() => {
    window.__dealSounds = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      window.__dealSounds.push({src:this.src, volume:this.volume});
      return play.call(this);
    };
  })()`);
  await evaluate("document.querySelector('#dz-pot-confirm').click();document.querySelector('#dz-pot-confirm').click();window.__dealSounds=[];");
  await until(() => evaluate('window.__doudizhu.table().opening.bottomCount === 1'), 'first bottom');
  frame = await read();
  assert.equal(frame.table.bottom, 1);
  assert.deepEqual(frame.table.opponents, [0,0]);
  assert.equal(frame.own.cards, 0);
  assert.equal(frame.actions, false);
  await shot('doudizhu-deal-bottom');
  await until(() => evaluate('window.__doudizhu.hand().flipping > 0'), 'received card turns over');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.dz-hand-card__back')).backfaceVisibility"),'hidden');
  await shot('doudizhu-hand-flipping');
  await until(() => evaluate('window.__doudizhu.table().opening.counts.every(n => n >= 3)'), 'three rounds');
  frame = await read();
  assert.equal(frame.table.bottom, 3);
  assert.equal(frame.enabledOwn, 0);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.dz-hand-card')).opacity"),'1', '发牌中锁定手牌不应变为半透明');
  assert.equal(frame.actions, false);
  assert.ok(frame.table.opening.counts.every(n=>n < 17));
  assert.equal(frame.table.bottomRevealed, false);
  await shot('doudizhu-deal-hands');
  await until(() => evaluate('window.__doudizhu.snapshot().openingStage === "sorting"'), 'full sorting stage');
  frame = await read();
  assert.equal(frame.own.faceUp,17);
  assert.equal(frame.own.flipping,0);
  assert.equal(frame.own.sorting,true);
  assert.equal(frame.actions,false);
  assert.equal(frame.enabledOwn,0);
  await shot('doudizhu-hand-sorting');
  await until(() => evaluate('window.__doudizhu.snapshot().openingStage === "ready"'), 'dealt');
  await until(() => evaluate('window.__doudizhu.table().photos.every(p=>p.ready && !p.animating)'), 'photos');
  frame = await read();
  assert.deepEqual(frame.table.opening.counts, [17,17,17]);
  assert.deepEqual(frame.table.opponents, [17,17]);
  assert.equal(frame.own.cards,17);
  assert.equal(frame.visibleOwn,17);
  assert.equal(frame.own.faceUp,17);
  assert.equal(frame.own.flipping,0);
  assert.equal(frame.own.sorting,false);
  const ranks = frame.own.order.map(id => id === 'JR' ? 17 : id === 'JB' ? 16 : ({A:14,'2':15,K:13,Q:12,J:11}[id.slice(1)] ?? Number(id.slice(1))));
  assert.ok(ranks.every((rank,index)=>index === 0 || ranks[index-1]>=rank), '理牌完成后应按点数降序');
  assert.equal(frame.table.opening.launched,54);
  assert.equal(frame.table.opening.arrived,54);
  assert.equal(frame.table.opening.flying,0);
  assert.equal(frame.actions,true);
  const sounds = await evaluate('window.__dealSounds');
  assert.equal(sounds.length, 0, '开局发底牌、发手牌、翻牌与理牌均不播放音效');
  assert.deepEqual(await evaluate('window.__doudizhu.audio().seatGenders'), ['male', 'female', 'male']);
  const history = frame.table.opening.history;
  assert.deepEqual(history.slice(0,3).map(e=>e.type), ['bottom','bottom','bottom']);
  assert.deepEqual(history.slice(3).map(e=>e.seat), Array.from({length:51},(_,i)=>i%3));
  assert.equal(new Set(await evaluate('[...document.querySelectorAll(".dz-hand-card")].map(b=>b.dataset.cardId)')).size,17);
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#dz-bottom-cards .dz-summary__card")].map(img=>img.dataset.cardId)'), ['back', 'back', 'back']);
  assert.equal(await evaluate('document.querySelector(".dz-summary__mult-label")?.textContent'), 'Mult');
  assert.equal(await evaluate('document.querySelector("#dz-mult-val")?.textContent'), '×1');
  assert.equal(await evaluate('[...document.querySelectorAll("#dz-counter-well .dz-counter__cell")].reduce((s,c)=>s+Number(c.dataset.count),0)'), 37);
  await shot('doudizhu-deal-ready');

  // 叫地主仍可衔接底牌与身份牌翻面。
  await evaluate("document.querySelector('#bid-call').click()");
  await until(() => evaluate('window.__doudizhu.table().bottomFlipping && window.__doudizhu.table().bottomFlipAngles.some(a=>a>0.1 && a<3.0)'), 'physical bottom flip');
  assert.equal(await evaluate("document.querySelector('#bid-call').disabled"),true);
  await shot('doudizhu-bottom-flipping');
  await until(() => evaluate('window.__doudizhu.table().photos.every(p=>p.revealed && !p.animating)'), 'reveal');
  assert.equal(await evaluate('window.__doudizhu.table().bottomRevealed'), true);
  const bidSounds = await evaluate('window.__dealSounds');
  assert.equal(bidSounds.length, 1, '点击叫地主只应播放一条叫地主人声');
  assert.ok(bidSounds[0].src.endsWith('/assets/doudizhu/audio/voices/male/bid/bid_call.mp3'), '0号位哈利叫地主应只播放男声 bid_call.mp3');
  assert.equal(await evaluate('[...document.querySelectorAll("#dz-counter-well .dz-counter__cell")].reduce((s,c)=>s+Number(c.dataset.count),0)'), 34);
  await evaluate('document.querySelector("#dz-counter-drawer").click()');
  assert.equal(await evaluate('document.querySelector("#dz-counter").classList.contains("is-collapsed")'), true);
  await evaluate('document.querySelector("#dz-counter-drawer").click()');
  assert.equal(await evaluate('document.querySelector("#dz-counter").classList.contains("is-collapsed")'), false);
  assert.deepEqual(
    await evaluate('[...document.querySelectorAll("#dz-bottom-cards .dz-summary__card")].map(img=>img.dataset.cardId)'),
    await evaluate('window.__doudizhu.snapshot().bottom'),
  );
  assert.equal(await evaluate('[...document.querySelectorAll("#dz-bottom-cards .dz-summary__card")].every(img=>img.complete && img.naturalWidth > 0)'), true);
  await evaluate(`window.__doudizhu.showCallout(1, '抢地主')`);
  await evaluate(`window.__doudizhu.playComboSound(1, [{ id: 'JB', rank: 17 }, { id: 'JR', rank: 16 }], { remainingCards: 1 })`);
  await sleep(450);
  const voiceHistory = await evaluate('window.__doudizhu.audio().history');
  assert.ok(voiceHistory.some(e => e.seat === 1 && e.gender === 'female' && e.tag.includes('bid_grab')), '1号位赫敏应播放女声抢地主语音');
  assert.ok(voiceHistory.some(e => e.tag === 'effect:bomb'), '王炸应触发 bomb 特效音');
  assert.ok(voiceHistory.some(e => e.seat === 1 && e.gender === 'female' && e.tag === 'voice:female:type/type_rocket'), '1号位赫敏出王炸应播放女声王炸语音');
  assert.ok(voiceHistory.some(e => e.tag === 'effect:warning'), '剩1张牌应触发 warning 警报音');
  assert.ok(voiceHistory.some(e => e.seat === 1 && e.gender === 'female' && e.tag === 'voice:female:alert/last1'), '1号位赫敏剩1张牌应播放女声报单语音');
  await shot('doudizhu-top-right-revealed');
  await evaluate('window.__doudizhu.restart()');
  frame = await read();
  assert.equal(frame.start,true);
  assert.equal(frame.table.bottom,0);
  assert.equal(frame.own.cards,0);
  assert.equal(frame.table.opening.flying,0);
  // 发牌中重开：旧动画与回调不得把牌补回新桌；静音时也不得继续播放发牌音。
  await evaluate("document.querySelector('#sound-toggle').click();window.__dealSounds=[];");
  await evaluate("document.querySelector('#start-game').click();document.querySelector('#dz-pot-confirm').click()");
  await until(() => evaluate('window.__doudizhu.table().opening.phase === "hands"'), 'restart during deal');
  await evaluate('window.__doudizhu.restart()');
  await sleep(800);
  frame = await read();
  assert.equal(frame.state.openingStage,'idle');
  assert.equal(frame.table.opening.flying,0);
  assert.equal(frame.table.bottom,0);
  assert.deepEqual(frame.table.opponents,[0,0]);
  assert.equal(frame.own.cards,0);
  assert.deepEqual(await evaluate('window.__dealSounds'),[], '静音需覆盖所有发牌音');
  // 理牌途中重开，等待旧动画原定结束时间后也不得恢复按钮或手牌。
  await evaluate("document.querySelector('#start-game').click();document.querySelector('#dz-pot-confirm').click()");
  await until(() => evaluate('window.__doudizhu.snapshot().openingStage === "sorting"'), 'restart during sorting');
  await evaluate('window.__doudizhu.restart()');
  await sleep(1600);
  frame = await read();
  assert.equal(frame.state.openingStage,'idle');
  assert.equal(frame.own.cards,0);
  assert.equal(frame.own.flipping,0);
  assert.equal(frame.own.sorting,false);
  assert.equal(frame.actions,false);
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS: 开始入口、固定牌堆、底牌先发、三家轮流17轮、54张发牌、叫地主衔接、重开取消与无浏览器异常');
} finally {
  ws?.close(); browser?.kill(); server.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}
