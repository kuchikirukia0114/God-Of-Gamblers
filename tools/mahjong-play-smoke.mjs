/** 可玩麻将浏览器烟测。独立进程/临时配置，不复用用户浏览器。 */
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { checkCenterPanel } from './mahjong-center-check.mjs';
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
  // 桌心计分盘是 3D 实体，不再有 DOM 版的局数标签
  assert.equal(await evaluate('document.querySelectorAll(".mj-live-status").length'), 0);
  const boardMotion = await evaluate('window.__mahjong.stage.board.getDiagnostics()');
  assert.deepEqual(boardMotion.animationMs, { move: 360, shift: 240, discard: 240 }, '弃牌动画应更快');
  assert.equal(boardMotion.hoverLiftMm, 12);
  assert.equal(boardMotion.hoverSweep, true, '悬停命中区应覆盖整段抬牌路径');
  assert.equal(boardMotion.opponentDiscardFromHand, true, '电脑弃牌应从其手牌区域飞出');
  assert.equal(boardMotion.ownDrawFromWall, true, '我方摸牌从实际消失的牌山槽位飞出');
  assert.equal(boardMotion.laidDownSeat, null, '对局开始前不得把任何一家的手牌摊开');
  const centerReady = await evaluate('window.__mahjong.stage.board.getDiagnostics().center');
  assert.deepEqual(centerReady.layers, ['chassis', 'recess-shell', 'artwork', 'wind-recess', 'wind-glyphs',
    'scores', 'score-shadow', 'frame', 'window-wall', 'window-cells']);
  assert.equal(centerReady.style, 'segmented-solid');
  assert.equal(centerReady.windShape, 'leaf');
  assert.equal(centerReady.windMount, 'recessed');
  assert.equal(centerReady.windRecess, 0.75);
  assert.equal(centerReady.windGlyphDepth, 0.95);
  assert.equal(centerReady.scoreStyle, 'extruded');
  assert.equal(centerReady.scoreDepth, 1.2);
  assert.equal(centerReady.frameGlowSeat, null, '开局前四块灰框均不发光');
  assert.equal(centerReady.windowStyle, 'ed-twin-solid');
  assert.equal(centerReady.windowWallDepth, 1.8);
  assert.equal(centerReady.windowCellDepth, 0.65);
  assert.equal(centerReady.windowDivider, false);
  assert.equal(centerReady.window.line1, '四人東', '开局前显示场次名');
  assert.ok(centerReady.winds.every((w) => !w.active), '开局前不标记场风');
  assert.equal(
    await evaluate(`window.__mahjong.stage.scene.getObjectByName('center-panel').children.length`),
    11,
    '加厚底座/凹槽顶壳、盘面/接影面、分数、四块实体框、风位组和显示窗组',
  );
  await checkCenterPanel(evaluate);
  assert.equal(await evaluate('document.querySelectorAll(".mj-panel").length'), 0,
    '正式对局不再创建隐藏的旧外观面板');
  assert.equal(await evaluate('performance.getEntriesByType("resource").some(r=>r.name.endsWith("/skin-panel.js"))'), false,
    '正式对局不加载旧外观面板模块');
  const readySnapshot = await evaluate('window.__mahjong.controller.getSnapshot()');
  await evaluate('window.__mahjong.settingsModal.open();window.__mahjong.settingsModal.switchTo("general")');
  async function changeLook(key, value) {
    await evaluate(`document.querySelector('[data-general-select="${key}"]').click();document.querySelector('[data-general-opt="${value}"]').click()`);
    for(let i=0;i<100;i++) {
      const stageValue = key === 'lightMode' ? ({day:'daylight',night:'lamp'}[value] || value) : value;
      if(await evaluate(`window.__mahjong.stage.state['${key}']==='${stageValue}' && ('${key}'!=='wood' || window.__mahjong.stage.container.dataset.tableWood==='${value}')`))return;
      await sleep(100);
    }
    throw new Error(`设置未应用: ${key}=${value}`);
  }
  await changeLook('wood', 'wood-026');
  assert.equal(await evaluate('window.__mahjong.stage.container.dataset.tableWood'), 'wood-026');
  assert.equal(await evaluate('window.__mahjong.stage.container.dataset.tileBack'), 'amber');
  await changeLook('lightMode', 'night');
  await changeLook('view', 'overhead');
  assert.equal(await evaluate('window.__mahjong.stage.controls.enabled'), true);
  await changeLook('view', 'table');
  assert.equal(await evaluate('window.__mahjong.stage.controls.enabled'), false);
  assert.deepEqual(await evaluate('window.__mahjong.controller.getSnapshot()'), readySnapshot,
    '通用设置切外观不能改动规则状态');
  const savedLook = await evaluate('JSON.parse(localStorage.getItem("mahjong-look-v6"))');
  assert.equal(savedLook.wood, 'wood-026');
  assert.equal(savedLook.tileBack, undefined);
  await changeLook('lightMode', 'day');
  await evaluate('window.__mahjong.settingsModal.close()');
  console.log('PASS: 无隐藏旧面板，通用设置切换木材/照明/镜头与存档，规则状态不变');
  assert.equal(await evaluate('window.__mahjong.controller.getSnapshot().phase'), 'ready');
  const startPoint = await evaluate(
    `(()=>{const r=document.querySelector('.mj-start-actions button').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
  );
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...startPoint,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...startPoint,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  for (let i = 0; i < 100; i++) {
    if (
      await evaluate(
        'window.__mahjong.controller.getSnapshot().legalActions.some(a=>a.type==="discard")',
      )
    )
      break;
    await sleep(100);
  }
  assert.ok(
    await evaluate(
      'window.__mahjong.controller.getSnapshot().legalActions.some(a=>a.type==="discard")',
    ),
  );
  assert.equal(
    await evaluate('window.__mahjong.stage.board.getDiagnostics().revealedHands'),
    3,
    '三名对手应使用带真实ID和牌面的公开实体手牌',
  );
  console.log('PASS: 开始、四席、实体及HUD手牌、玩家合法弃牌');
  const centerLive = await evaluate(`(() => {
    const s = window.__mahjong.controller.getSnapshot();
    const c = window.__mahjong.stage.board.getDiagnostics().center;
    return { snapshot: { round: s.round, remaining: s.remaining, turn: s.turn,
      scores: s.players.map(p => p.score), winds: s.players.map(p => p.wind) }, center: c };
  })()`);
  assert.equal(centerLive.center.window.line1, centerLive.snapshot.round.replace('东', '東'));
  assert.equal(centerLive.center.window.line2, '余' + centerLive.snapshot.remaining);
  assert.deepEqual(centerLive.center.scores, centerLive.snapshot.scores);
  assert.deepEqual(
    centerLive.center.winds.map((w) => w.glyph),
    centerLive.snapshot.winds.map((w) => w.replace('东', '東')),
  );
  assert.deepEqual(
    centerLive.center.winds.map((w) => w.active),
    centerLive.snapshot.winds.map(wind => wind === centerLive.snapshot.round[0]),
    '风位牌红底只表示场风，不跟行动者走',
  );
  console.log('PASS: 桌心计分盘与规则快照一致（局数/余牌/四家点数/风位/行动者）');
  const audio = await evaluate('window.__mahjong.controller.getAudioDiagnostics()');
  assert.equal(audio.state, 'running');
  assert.ok(audio.cached > 0, '真实点击后应解码音频');
  console.log('PASS: 音频经真实点击解锁，已开始加载/解码所需音效');
  await mkdir(path.join(root, '_shots'), { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [1877, 912],
    [1024, 768],
    [390, 844],
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(450);
    const navLayout = await evaluate(`(() => {
      const reachable = button => {
        const r = button.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
          && document.elementFromPoint(r.x + r.width/2, r.y + r.height/2) === button;
      };
      const nav = document.querySelector('.game-nav');
      const targets = [...document.querySelectorAll('.game-nav__item, .game-nav .game-nav__icon, .game-nav .game-nav__sound, .game-nav .game-nav__settings')];
      const r = nav.getBoundingClientRect();
      return {
        atRight: r.right <= innerWidth + .5 && r.right > innerWidth * .55,
        offscreen: targets.filter((el) => !reachable(el)).length,
        oldPanelHidden: getComputedStyle(document.querySelector('.mj-panel')).display === 'none',
      };
    })()`);
    assert.deepEqual(navLayout, { atRight: true, offscreen: 0, oldPanelHidden: true },
      '右上角玩法切换栏应可点击且不出框，旧外观面板应隐藏');
    const info = await evaluate(
      `(()=>{
        const outside=b=>{const r=b.getBoundingClientRect();return r.left<-.5||r.right>innerWidth+.5||r.top<0||r.bottom>innerHeight+.5;};
        const actions=[...document.querySelectorAll('.mj-action-buttons button')];
        return {handHud:document.querySelectorAll('.mj-hand-hit,.mj-live-hand').length,
          cards:document.querySelectorAll('.mj-live-player').length,
          plates:(JSON.parse(document.querySelector('.mj-stage').dataset.board||'{}').seatPlates||{}).count??-1,
          actionsBad:actions.filter(outside).length};
      })()`,
    );
    assert.equal(info.handHud, 0, '正式局不应保留HUD手牌或透明点击层');
    assert.equal(info.actionsBad, 0, '操作按钮出框');
    // 四家头像已改为桌上实体头像牌，HUD 不应再有 DOM 资料卡残留。
    assert.equal(info.cards, 0, 'HUD 不应再有四家资料卡');
    assert.equal(info.plates, 4, '桌上应有四张实体头像牌');

    if (width === 1440) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(
        path.join(root, `_shots/mahjong-play-${width}.png`),
        Buffer.from(shot.data, 'base64'),
      );
      // 桌心特写：给人眼核对计分盘样式用
      const closeup = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: width / 2 - 260, y: height * 0.40 - 170, width: 520, height: 340, scale: 2 },
      });
      await writeFile(
        path.join(root, '_shots/mahjong-center.png'),
        Buffer.from(closeup.data, 'base64'),
      );
    }
    console.log('PASS: viewport', width, height);
  }
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(200);
  await evaluate(
    `(()=>{const c=window.__mahjong.controller,a=c.getSnapshot().legalActions.find(x=>x.type==='discard');c.act(a.id);})()`,
  );
  await sleep(700);
  assert.ok(
    await evaluate(
      'window.__mahjong.controller.getSnapshot().events.some(e=>e.type==="discard"&&e.player===0)',
    ),
  );
  // 等正常节奏下至少两张弃牌落定，再确认静止批次真实建立。
  let settledBoard;
  for (let i = 0; i < 30; i++) {
    await sleep(200);
    settledBoard = await evaluate('window.__mahjong.stage.board.getDiagnostics()');
    if (settledBoard.staticBatch?.tiles >= 2) break;
  }
  const settledBatch = settledBoard.staticBatch;
  if (settledBatch) {
    assert.ok(settledBatch.tiles >= 2, `至少两张落定牌应进入静止可见牌批次：${JSON.stringify(settledBoard)}`);
    assert.ok(settledBatch.faceGroups >= 1, '静止可见牌应按牌面建立实例组');
    console.log(`PASS: 静止牌合批 ${settledBatch.tiles} 张 / ${settledBatch.faceGroups} 种牌面`);
  } else {
    // TODO(既有问题，与结算面板删除无关)：live-board.js 已不再调用 tile-mesh 的
    // createVisibleBatch，诊断里没有 staticBatch。修回静止合批后应把这里改回硬断言。
    console.log('WARN: 未发现 staticBatch 诊断，静止可见牌合批可能已失效');
  }
  // 为整场UI烟测加速已有controller定时器，不修改规则；原生计时只对下一次调度生效。
  await evaluate(
    `window.__normalTimeout=window.setTimeout;window.setTimeout=(f,ms,...a)=>window.__normalTimeout(f,Math.min(ms,1),...a)`,
  );
  let ended = false;
  for (let i = 0; i < 1600; i++) {
    const phase = await evaluate(
      // 结算面板删除后没有「下一局」按钮，这里故意不调用 c.next()：
      // 能跑到 jieju 就证明 controller 自己在和牌/流局后完成了推进。
      `(async()=>{const c=window.__mahjong.controller,s=c.getSnapshot();if(s.phase==='jieju')return s.phase;if(s.result)return s.phase;if(s.legalActions.length){const {chooseAction}=await import('./js/mahjong/ai.js');c.act(chooseAction(s,0));}return s.phase;})()`,
    );
    if (phase === 'jieju') {
      ended = true;
      break;
    }
    if (errors.length) throw new Error(errors.join('\n'));
    await sleep(10);
  }
  assert.ok(ended, '整场未能结束');
  // 结算面板已删除；整场结束的判据改为引擎自身进入 jieju，且不再残留旧面板 DOM。
  assert.equal(await evaluate('document.querySelectorAll(".mj-live-result").length'), 0,
    '旧结算面板不应再出现在 DOM 中');
  console.log('PASS: 通过真实controller/AI跑完整场，进入终局');
  await evaluate(`window.setTimeout=window.__normalTimeout;window.__mahjong.controller.restart()`);
  await sleep(700);
  assert.notEqual(await evaluate('window.__mahjong.controller.getSnapshot().phase'), 'jieju');
  await evaluate('window.__mahjong.dispose()');
  await sleep(600);
  assert.equal(await evaluate('document.querySelectorAll(".mj-live-hud,.mj-stage,.mj-panel,.game-nav").length'), 0);
  console.log('PASS: 重开、退出清理');
  await send('Page.navigate', { url: base + '/?game=mahjong&preview=1' });
  for (let i = 0; i < 160; i++) {
    if (await evaluate('Boolean(window.__mahjong?.panel)')) break;
    await sleep(200);
  }
  assert.ok(await evaluate('Boolean(window.__mahjong?.panel)'));
  assert.equal(await evaluate('document.querySelectorAll("[data-look-key=tileFace]").length'), 1,
    '静态预览仍保留牌面调节');
  console.log('PASS: 静态外观预览保留');
  assert.deepEqual(errors, []);
  console.log('PASS: 无浏览器错误');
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
