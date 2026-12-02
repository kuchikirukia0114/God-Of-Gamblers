/**
 * 斗地主 · 浏览器全流程验收
 * 运行：node tools/doudizhu-browser-test.mjs
 *
 * 覆盖：旧包间入座、叫地主、底牌翻开、手牌/提示、出牌与 AI 回应、
 * 一整局到结算、NEXT ROUND 重开、手牌不压操作按钮、无控制台异常。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find(existsSync);
if (!browserPath) throw new Error('Chrome/Edge not found');

const port = 8906;
const cdp = 9346;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = resolve(root, '_shots');
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  env: { ...process.env, CASINO_PORT: String(port), CASINO_NO_OPEN: '1' },
  stdio: 'ignore',
});
let browser, ws, userDataDir;
const checks = [];
function check(name, condition, extra = '') {
  checks.push({ name, ok: Boolean(condition) });
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`);
}
async function pollJson(url) {
  for (let i = 0; i < 120; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {}
    await sleep(150);
  }
  throw new Error(`Timeout ${url}`);
}

try {
  await mkdir(shots, { recursive: true });
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/doudizhu.html`)).ok) break;
    } catch {}
    await sleep(100);
  }

  userDataDir = resolve(tmpdir(), `doudizhu-${Date.now()}`);
  browser = spawn(browserPath, [
    '--headless=new',
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disk-cache-size=1',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: 'ignore' });

  const targets = await pollJson(`http://127.0.0.1:${cdp}/json`);
  ws = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen, { once: true });
    ws.addEventListener('error', rejectOpen, { once: true });
  });

  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const task = pending.get(message.id);
      if (!task) return;
      pending.delete(message.id);
      if (message.error) task.reject(message.error);
      else task.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails);
    }
  });
  const call = (method, params = {}) => new Promise((resolveCall, rejectCall) => {
    const requestId = ++id;
    pending.set(requestId, { resolve: resolveCall, reject: rejectCall });
    ws.send(JSON.stringify({ id: requestId, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const screenshot = async (name) => {
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(shots, name), Buffer.from(shot.data, 'base64'));
  };
  const snapshot = () => evaluate('window.__doudizhu.snapshot()');

  await call('Runtime.enable');
  await call('Page.enable');
  await call('Page.navigate', { url: `http://127.0.0.1:${port}/doudizhu.html` });

  let ready = false;
  for (let i = 0; i < 240; i += 1) {
    const error = await evaluate('window.__doudizhuError || null');
    if (error) throw new Error(`页面启动失败：${error}`);
    ready = await evaluate('window.__doudizhuReady === true');
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('斗地主页面启动超时');

  const initial = await snapshot();
  const table0 = await evaluate('window.__doudizhu.table()');
  const room0 = await evaluate('({seat: window.__doudizhu.room().playerSeat, camera: window.__doudizhu.room().camera.position.toArray(), stools: window.__doudizhu.room().stools, layout: window.__doudizhu.room().seatLayout})');
  check('旧包间 + UNO 同款座位', table0.scene === 'private' && room0.seat === 'east');
  check('玩家坐在 +X 侧（与 UNO 一致）', room0.camera[0] > room0.layout.center[0] + 0.8);
  check('布局测试：直接当地主', initial.phase === 'play' && initial.landlord === 0 && initial.hands[0] === 20 && initial.turn === 0);
  check('底牌翻开', table0.bottom === 3 && table0.bottomRevealed === true);
  check('对手牌背 17/17', table0.opponents[0] === 17 && table0.opponents[1] === 17);
  check('杂乱 HUD 与提示已清理', await evaluate(`!document.querySelector('#dz-status') && !document.querySelector('.dz-seat') && !document.querySelector('#dz-callout') && !document.querySelector('#hint') && !document.querySelector('#bid-dialog')`));
  check('扑克手牌使用小圆角', await evaluate(`getComputedStyle(document.querySelector('.dz-hand-card canvas')).borderRadius === '2px'`));
  await screenshot('doudizhu-bid.png');

  // 等发牌/补牌动画停稳，再测手牌布局
  for (let i = 0; i < 40; i += 1) {
    const animating = await evaluate(`[...document.querySelectorAll('.dz-hand-card')].some(b => b.getAnimations().length > 0)`);
    if (!animating) break;
    await sleep(100);
  }
  await sleep(200);

  check('手牌 20 张', await evaluate(`document.querySelectorAll('.dz-hand-card').length`) === 20);
  const layoutRead = await evaluate('window.__doudizhu.layout.read()');
  check('布局测试接口可用', Boolean(layoutRead.camera.eye && layoutRead.hand && layoutRead.table && layoutRead.table.opponentRows === 2));

  await evaluate('window.__doudizhu.hint()');
  await sleep(120);
  check('提示会选中可出的牌', await evaluate(`document.querySelectorAll('.dz-hand-card.is-selected').length > 0`));
  await evaluate('window.__doudizhu.select([])');
  await sleep(300);

  // 手牌不压住操作按钮，且已停稳在同一行
  const layout = await evaluate(`(()=>{const buttons=[...document.querySelectorAll('.dz-hand-card')];const cards=buttons.map(b=>b.getBoundingClientRect());const play=document.querySelector('#play').getBoundingClientRect();return {right:Math.max(...cards.map(r=>r.right)),playLeft:play.left,ys:[...new Set(cards.map(r=>Math.round(r.y)))],transforms:[...new Set(buttons.map(b=>getComputedStyle(b).transform))]};})()`);
  check('手牌不压操作按钮', layout.right < layout.playLeft, `handRight=${layout.right} playLeft=${layout.playLeft}`);
  check('手牌停稳在同一行', layout.ys.length === 1 && layout.transforms.length === 1 && layout.transforms[0] === 'none', JSON.stringify(layout));

  const legal = await evaluate('window.__doudizhu.legal()');
  const firstIds = legal[0].ids;
  await evaluate(`window.__doudizhu.select(${JSON.stringify(firstIds)})`);
  await evaluate('window.__doudizhu.play()');
  await sleep(1000);
  const afterPlay = await snapshot();
  check('玩家出牌后轮到 AI', afterPlay.hands[0] < 20 && afterPlay.turn !== 0);
  check('桌面出现出牌', (await evaluate('window.__doudizhu.table()')).played >= 1);
  await screenshot('doudizhu-play.png');

  // 自动把这一局打完（真人座位也按提示的第一手出牌）
  let finished = false;
  for (let step = 0; step < 500; step += 1) {
    const current = await snapshot();
    if (current.phase === 'over') {
      finished = true;
      break;
    }
    if (current.phase === 'play' && current.turn === 0 && !current.busy) {
      const plays = await evaluate('window.__doudizhu.legal()');
      if (!plays.length) {
        await evaluate('window.__doudizhu.pass()');
      } else {
        await evaluate(`window.__doudizhu.select(${JSON.stringify(plays[0].ids)})`);
        await evaluate('window.__doudizhu.play()');
      }
    }
    await sleep(160);
  }
  const final = await snapshot();
  check('一整局能正常结束', finished && final.phase === 'over' && final.winner !== null);
  check('赢家手牌清空', final.hands[final.winner] === 0);
  await sleep(900);
  check('结算横幅显示', await evaluate(`document.querySelector('#turn').hidden === false && document.querySelectorAll('#turn-words .win-char').length > 0`));
  check('NEXT ROUND 按钮可见', await evaluate(`(()=>{const b=document.querySelector('#next-round'),cs=getComputedStyle(b),r=b.getBoundingClientRect();return cs.opacity==='1' && r.width>0 && r.height>0 && r.top<innerHeight;})()`));
  await screenshot('doudizhu-win.png');

  await evaluate(`document.querySelector('#next-round').click()`);
  for (let i = 0; i < 160; i += 1) {
    const current = await snapshot();
    if (current.phase === 'bid') break;
    await sleep(150);
  }
  const restarted = await snapshot();
  check('NEXT ROUND 重新发牌', restarted.phase === 'play' && restarted.hands[0] === 20 && restarted.hands[1] === 17 && restarted.hands[2] === 17 && (await evaluate(`document.querySelector('#turn').hidden === true`)));

  // 布局接口：参数能即时生效
  await evaluate('window.__doudizhu.layout.table({ opponentRows: 1 })');
  await sleep(200);
  check('layout.table 即时生效', (await evaluate('window.__doudizhu.layout.read().table.opponentRows')) === 1 && (await evaluate('window.__doudizhu.table().opponents[0]')) === 17);
  await evaluate('window.__doudizhu.layout.table({ opponentRows: 2 })');

  await evaluate('window.__doudizhu.layout.hand({ overlap: 0.5 })');
  await sleep(200);
  check('layout.hand 即时生效', (await evaluate('window.__doudizhu.layout.read().hand.overlap')) === 0.5 && (await evaluate('window.__doudizhu.hand().cards')) === 20);
  await evaluate('window.__doudizhu.layout.hand({ overlap: 0.36 })');
  await sleep(200);

  // 小屏布局：手牌不能压住右侧按钮，也不能出屏
  const checkViewport = async (width, height, name) => {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    const result = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#play-area button')].map(b => b.getBoundingClientRect());
      const cards = [...document.querySelectorAll('.dz-hand-card')].map(b => b.getBoundingClientRect());
      const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0;
      return {
        overlap: cards.some(card => buttons.some(button => hit(card, button))),
        inView: cards.every(card => card.left >= 0 && card.right <= innerWidth && card.top >= 0 && card.bottom <= innerHeight),
      };
    })()`);
    check(`${width}×${height} 手牌不压按钮`, !result.overlap);
    check(`${width}×${height} 手牌在屏内`, result.inView);
    await screenshot(name);
  };
  await checkViewport(1280, 800, 'doudizhu-1280.png');
  await checkViewport(1024, 720, 'doudizhu-1024.png');

  check('无运行时异常', errors.length === 0, errors.slice(0, 2).map((error) => error.text).join(' | '));
} finally {
  try { ws?.close(); } catch {}
  try { browser?.kill(); } catch {}
  try { server.kill(); } catch {}
  await sleep(200);
  if (userDataDir) await rm(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
  const failed = checks.filter((entry) => !entry.ok);
  console.log(`\n${failed.length ? 'FAILED' : 'ALL PASS'} (${checks.length - failed.length}/${checks.length})`);
  if (failed.length) process.exitCode = 1;
}
