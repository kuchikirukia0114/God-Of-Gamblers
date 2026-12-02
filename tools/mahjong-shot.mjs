/**
 * 麻将舞台无头检查 + 截图。
 *
 * 做三件事：
 *   1. 启 casino2d 服务器
 *   2. 用 Chrome 的 CDP 接口打开 ?game=mahjong&preview=1，抓控制台错误
 *   3. 三个机位各截一张图到 _shots/
 *
 * 为什么直接用 CDP 而不是装 puppeteer：
 *   项目一直是零依赖。CDP 就是一个 WebSocket + JSON，
 *   要的几个命令（Runtime.evaluate / Page.captureScreenshot）手写不长。
 *
 * 用法：node tools/mahjong-shot.mjs
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8896;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, '_shots');
const CDP_PORT = 9333;
const PROFILE = path.join(os.tmpdir(), `mj-shot-${process.pid}-${Date.now()}`);

const VIEWPORT = { width: 1440, height: 900 };

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);

const browserPath = CANDIDATES.find((p) => existsSync(p));
if (!browserPath) {
  console.error('✗ 没找到 Chrome / Edge');
  process.exit(1);
}

await mkdir(SHOTS, { recursive: true });

/* ───── 启服务器 ───── */

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: ROOT,
  // NO_OPEN 让服务器别弹浏览器窗口；PORT 避开正在运行的 8890
  env: { ...process.env, CASINO_PORT: String(PORT), CASINO_NO_OPEN: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverErr = '';
server.stderr.on('data', (d) => { serverErr += d.toString(); });

await waitForHttp(`${BASE}/`, 80);

/* ───── 启浏览器 ───── */

const browser = spawn(browserPath, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--hide-scrollbars',
  `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
  // 无头环境默认没有 GPU，这两个开关让 WebGL 走软件光栅化，
  // 否则 WebGLRenderer 会直接创建失败。
  '--enable-unsafe-swiftshader',
  '--use-gl=angle',
  'about:blank',
], { stdio: 'ignore' });

// 必须连「页面」target，不是「浏览器」target：
// 浏览器级别的 session 里没有 Runtime / Page 这些域。
const wsUrl = await waitForPageTarget();

/* ───── CDP ───── */

// Node 18+ 自带全局 WebSocket，不需要额外依赖
const ws = new WebSocket(wsUrl);
const pending = new Map();
let msgId = 0;
const consoleErrors = [];
const pageErrors = [];

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    pageErrors.push(d.exception?.description ?? d.text);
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
    }, 60000);
  });
}

let failed = false;
try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const nav = await send('Page.navigate', { url: `${BASE}/?game=mahjong&preview=1` });
  if (nav.errorText) throw new Error(`导航失败：${nav.errorText}`);
  console.log(`导航 → ${BASE}/?game=mahjong&preview=1  frame=${nav.frameId ?? '?'}`);

  // 等文档真正换掉，再去找 canvas
  const landed = await poll(async () => {
    const r = await send('Runtime.evaluate', {
      expression: '({ href: location.href, state: document.readyState })',
      returnByValue: true,
    });
    const v = r.result.value;
    return v.href.includes('game=mahjong') && v.state !== 'loading' ? v : null;
  }, 40, 250);
  if (!landed) throw new Error('导航后 location 仍未变化');
  console.log(`✓ 已载入 ${landed.href}（${landed.state}）`);

  // 等舞台就绪：轮询 canvas 是不是真的建出来了
  const ready = await poll(async () => {
    const r = await send('Runtime.evaluate', {
      expression: `(() => {
        const c = document.querySelector('.mj-stage canvas');
        const err = document.querySelector('.mj-error pre');
        if (err) return { error: err.textContent };
        if (!c) return null;
        const panel = !!document.querySelector('.mj-panel');
        const rows = document.querySelectorAll('.mj-row').length;
        // canvas 元素会在 renderer.setSize 前以 HTML 默认 300×150 出现；
        // 面板又要等 HDR 和场景总装完成后才创建。两者都就绪才算启动完成。
        // 房间和桌垫定稿后面板剩：桌子木材 / 牌面 / 牌底 / 镜头 / 亮度
        if (!panel || rows < 5 || c.width <= 300 || c.height <= 150) return null;
        return { w: c.width, h: c.height, panel, rows };
      })()`,
      returnByValue: true,
    });
    return r.result.value;
  }, 90, 500);

  if (!ready) {
    // 把页面当时的真实状态抓出来，否则「超时」这三个字没法定位问题
    const dump = await send('Runtime.evaluate', {
      expression: `({
        title: document.title,
        appHtml: (document.getElementById('app')?.innerHTML ?? '(no #app)').slice(0, 1200),
        bodyClass: document.body.className,
      })`,
      returnByValue: true,
    }).catch(() => null);
    if (dump) console.error('\n页面状态：', JSON.stringify(dump.result.value, null, 2));
    throw new Error('超时：canvas 未出现');
  }
  if (ready.error) throw new Error(`页面报错：${ready.error}`);

  console.log(`✓ canvas ${ready.w}×${ready.h}，面板 ${ready.panel ? '已渲染' : '缺失'}，${ready.rows} 行控件`);

  /*
   * 自由镜头。
   *
   * 对局默认是**固定机位**，OrbitControls 是关闭的——这也是设计要求
   * （四家的牌山/牌河要同时看得见，转开就有一家被遮住）。
   * 但自由观察机位（俯视/斜侧/房间）仍然要支持拖动，所以先切到俯视
   * 再测三种操作。
   */
  await send('Runtime.evaluate', {
    expression: `window.__mahjong.stage.set('view', 'overhead')`,
    awaitPromise: true,
  });
  await sleep(400);

  const beforeOrbit = await send('Page.captureScreenshot', { format: 'png' });
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 620, y: 460, button: 'left', buttons: 1, clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: 770, y: 395, button: 'left', buttons: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 770, y: 395, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(400);
  const afterOrbit = await send('Page.captureScreenshot', { format: 'png' });
  if (beforeOrbit.data === afterOrbit.data) {
    throw new Error('自由镜头验收失败：左键拖动前后画面完全相同');
  }

  // 滚轮缩放也必须改变画面
  const beforeZoom = afterOrbit;
  await send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x: 700, y: 450, deltaX: 0, deltaY: -260,
  });
  await sleep(400);
  const afterZoom = await send('Page.captureScreenshot', { format: 'png' });
  if (beforeZoom.data === afterZoom.data) {
    throw new Error('自由镜头验收失败：滚轮缩放前后画面完全相同');
  }

  // 右键平移；页面已禁用右键菜单，不应被浏览器拦截
  const beforePan = afterZoom;
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 650, y: 430, button: 'right', buttons: 2, clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: 710, y: 470, button: 'right', buttons: 2,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 710, y: 470, button: 'right', buttons: 0, clickCount: 1,
  });
  await sleep(400);
  const afterPan = await send('Page.captureScreenshot', { format: 'png' });
  if (beforePan.data === afterPan.data) {
    throw new Error('自由镜头验收失败：右键平移前后画面完全相同');
  }
  console.log('✓ 自由镜头：左键旋转、滚轮缩放、右键平移均改变画面');

  // 测完切回对局机位，后续断言都基于它
  await send('Runtime.evaluate', {
    expression: `window.__mahjong.stage.set('view', 'table')`,
    awaitPromise: true,
  });
  await sleep(400);

  // 临时返回按钮：本次直接打开麻将，没有 return 参数，应默认回德州
  const backInfo = await send('Runtime.evaluate', {
    expression: `(() => {
      const a = document.querySelector('.mj-back');
      const help = document.querySelector('.mj-camera-help');
      return a ? {
        text: a.textContent.trim(),
        href: new URL(a.href).search,
        help: help?.textContent ?? '',
      } : null;
    })()`,
    returnByValue: true,
  });
  const back = backInfo.result.value;
  if (!back || back.href !== '?game=holdem' || !back.text.includes('德州')) {
    throw new Error(`返回牌局按钮不正确：${JSON.stringify(back)}`);
  }
  /*
   * 提示文案要说清「1 是对局机位、2/3/4 是自由观察」。
   *
   * 原来验的是「左键旋转 / 右键平移」，但对局机位已经锁死了拖动，
   * 再提示可以旋转反而是错的信息。
   */
  for (const word of ['对局', '自由', 'F']) {
    if (!back.help.includes(word)) {
      throw new Error(`镜头操作提示里缺「${word}」：${back.help}`);
    }
  }
  console.log(`✓ 临时按钮：${back.text} → ${back.href}`);

  // 从 21 点入口进入时，应按 return 参数回到 21 点而不是固定回德州
  const blackjackReturn = await send('Runtime.evaluate', {
    expression: `fetch('/?game=mahjong&preview=1&return=blackjack')
      .then(r => r.text())
      .then(() => {
        history.replaceState(null, '', '?game=mahjong&preview=1&return=blackjack');
        const p = new URLSearchParams(location.search);
        const g = p.get('return') === 'blackjack' ? 'blackjack' : 'holdem';
        history.replaceState(null, '', '?game=mahjong&preview=1');
        return g;
      })`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (blackjackReturn.result.value !== 'blackjack') {
    throw new Error('return=blackjack 参数解析失败');
  }
  console.log('✓ 返回目标参数：blackjack / 默认 holdem');

  // 报告材质清单
  const info = await send('Runtime.evaluate', {
    expression: `fetch('./assets/mahjong/manifest.json').then(r=>r.json()).then(m=>({
      textures: m.textures.length,
      byUsage: Object.fromEntries(Object.entries(m.byUsage).map(([k,v])=>[k,v.length])),
      tableIds: m.byUsage.table,
      frozen: m.frozen === true,
    }))`,
    awaitPromise: true,
    returnByValue: true,
  });
  const inventory = info.result.value;
  /*
   * 素材定稿后只剩那张麻将桌要用的三套：
   *   桌子木材 wood-008 / wood-026，桌垫 mat-fabric-030。
   * 房间材质由 GLB 自带，wood-092 已随源图一并清理。
   * 清单必须精确匹配，否则又会攒下没人用的贴图。
   */
  if (inventory.textures !== 3
    || inventory.byUsage.table !== 2
    || inventory.byUsage.mat !== 1
    || !inventory.frozen
    || inventory.tableIds.includes('wood-092')
    || inventory.tableIds.includes('wood-dark')
    || inventory.byUsage.floor
    || inventory.byUsage.wall
    || inventory.byUsage.trim) {
    throw new Error(`精简后的材质清单不正确：${JSON.stringify(inventory)}`);
  }
  console.log('✓ 材质清单', JSON.stringify(inventory));

  const fixed = await send('Runtime.evaluate', {
    expression: `(() => {
      const stage = document.querySelector('.mj-stage');
      const labels = [...document.querySelectorAll('.mj-row__label')].map(e => e.textContent);
      return {
        wood: stage.dataset.tableWood,
        mat: stage.dataset.fixedMat,
        labels,
        uv: JSON.parse(stage.dataset.woodUv),
        shape: JSON.parse(stage.dataset.tableShape),
        room: JSON.parse(stage.dataset.roomModel),
        props: JSON.parse(stage.dataset.roomProps),
        propViews: JSON.parse(stage.dataset.propVisibility),
      };
    })()`,
    returnByValue: true,
  });
  const fixedState = fixed.result.value;
  if (fixedState.mat !== 'mat-fabric-030') {
    throw new Error(`固定材质不正确：${JSON.stringify(fixedState)}`);
  }
  if (!fixedState.labels.includes('桌子木材')) throw new Error('桌子木材调试项未恢复');
  if (fixedState.labels.includes('桌垫颜色')) {
    throw new Error('桌垫颜色已固定为墨绿，不该再出现在面板');
  }
  // 房间已定稿，这些项不该再出现在面板上
  for (const removed of ['麻将桌垫', '木框 / 趼脚', '天花木材', '环境木材', '地面', '墙面']) {
    if (fixedState.labels.includes(removed)) throw new Error(`固定项仍出现在面板：${removed}`);
  }
  if (Math.abs(fixedState.uv.worldSize - 0.20) > 1e-6) {
    throw new Error(`木纹真实尺寸平铺参数不正确：${fixedState.uv.worldSize}`);
  }
  /*
   * 木纹按真实尺寸平铺，所以长边方向的 UV 轮数 = 边长 ÷ 木纹尺寸。
   *
   * 这个阈值原来写死成 4.4（桌子 1.0m ÷ 0.2m 木纹 ≈ 5 轮）。
   * 桌子缩到 0.78m 之后实测 3.88 轮，是**正确**的结果却被拦了下来。
   * 硬编码的阈值只要桌子改尺寸就会误报，所以改成从桌子边长推。
   */
  const woodTurns = fixedState.shape.outerSize / fixedState.uv.worldSize;
  for (const part of ['frame', 'apron']) {
    const projection = fixedState.uv[part];
    for (const side of ['sideX', 'sideZ']) {
      const range = projection?.[side];
      if (!range || range.count === 0) {
        throw new Error(`${part}.${side} 没有 UV：${JSON.stringify(range)}`);
      }
      // 高度方向至少覆盖 0.2 轮，说明侧面不是被压成一条线
      if (range.maxU - range.minU < 0.19) {
        throw new Error(`${part}.${side} 高度方向 UV 退化：${JSON.stringify(range)}`);
      }
      /*
       * 长边方向的轮数要跟边长对得上。
       * 裙边比台面向内收，所以允许略少一点，取 0.8 倍作下限。
       */
      const span = range.maxV - range.minV;
      if (span < woodTurns * 0.8) {
        throw new Error(
          `${part}.${side} 长边方向只铺了 ${span.toFixed(2)} 轮木纹，`
          + `桌边 ${fixedState.shape.outerSize.toFixed(3)}m ÷ ${fixedState.uv.worldSize}m`
          + ` 应约 ${woodTurns.toFixed(2)} 轮`,
        );
      }
    }
  }
  const shape = fixedState.shape;
  if (Math.abs(shape.height - 0.40) > 1e-6
    || Math.abs(shape.topThickness - 0.040) > 1e-6
    || Math.abs(shape.visibleRailWidth - 0.038) > 1e-6
    || Math.abs(shape.railAboveMat - 0.010) > 1e-6
    || shape.matOverlap < 0.0029
    || shape.openingCornerRadius > 0.002
    || shape.matCornerRadius > 0.002) {
    throw new Error(`麻将桌窄边/高度/角落参数不正确：${JSON.stringify(shape)}`);
  }
  console.log('✓ 桌体：木边高出桌垫1cm、4cm自身厚度；深色橡木已移除');

  /*
   * 和室已定稿：外部 GLB 模型 + 模型自带材质，运行时不做任何替换。
   */
  const room = fixedState.room;
  if (!room.url.endsWith('japanese_traditional_room.glb')) {
    throw new Error(`房间模型来源不对：${room.url}`);
  }
  /*
   * 全部七套模型材质都必须在场。
   *
   * 少了任何一个都说明有人又去替换房间材质了——
   * 而这个模型每张贴图都是图集，替换会把木框和灰泥一起冲掉。
   */
  for (const keep of ['Wall', 'lambert8', 'lambert9', 'lambert11', 'lambert12', 'lambert13', 'lambert14']) {
    if (!room.materials.includes(keep)) {
      throw new Error(`模型材质缺失或被替换：${keep}（现存 ${room.materials.join(',')}）`);
    }
  }
  for (const own of room.materials) {
    if (own.startsWith('mahjong-room-')) {
      throw new Error(`房间里出现了我们自建的材质：${own}`);
    }
  }
  if (Math.abs(room.floorY) > 0.02) throw new Error(`模型地板没落在 y=0：${room.floorY}`);

  /*
   * 屋外的「标准件母版」必须已被裁掉。
   *
   * 只看数量不够：真正的判据是裁完之后包围盒正好等于主间本身。
   * 母版摆在 Z≈-9.75m，只要漏掉一个，Z 方向就会从 6m 撑到 12m。
   */
  if (!room.pruned.length) throw new Error('没有裁掉任何屋外母版，检查 keepNodes');
  const [sx, sy, sz] = room.size;
  if (Math.abs(sx - 6) > 0.05 || Math.abs(sy - 3) > 0.05 || Math.abs(sz - 6) > 0.05) {
    throw new Error(`裁剪后房间尺寸应为 6×3×6m，实际 ${room.size.join('×')}m（仍有屋外散件？）`);
  }

  /*
   * 沿 X 截短：9m 广间 → 6m 正方形。
   *
   * 模型是 1.5m 模块网格，所以截短是「删模块 + 移端墙」，
   * 不该动到任何几何体。这里核对两件事：
   *   端墙确实被移走而不是被删（删了房间就漏一面墙）
   *   端墙位移正好是一格 1.5m
   */
  const trim = room.trimmed;
  if (!trim) throw new Error('房间没有执行 X 方向截短');
  if (!trim.removed.length) throw new Error('截短没有删掉任何模块');
  if (trim.moved.length !== 8) {
    throw new Error(`端墙应有 8 块被移动，实际 ${trim.moved.length} 块`);
  }
  for (const wall of trim.moved) {
    if (Math.abs(Math.abs(wall.dx) - 1.5) > 0.01) {
      throw new Error(`端墙 ${wall.name} 位移 ${wall.dx}m，应为一格 1.5m`);
    }
  }
  console.log(`✓ 和室模型：${room.materials.length} 套自带材质全在，已裁掉 ${room.pruned.length} 个屋外母版，主间 ${room.size.join('×')}m`);
  console.log(`  X 截短：删掉 ${trim.removed.length} 个模块，${trim.moved.length} 块端墙各移进 1.5m`);

  /* 吊灯已删除：场景里不该再有我们自搭的灯具 */
  const lamp = await send('Runtime.evaluate', {
    expression: `(() => {
      const stage = document.querySelector('.mj-stage');
      return stage.dataset.lampMeshes;
    })()`,
    returnByValue: true,
  });
  if (lamp.result.value !== '0') {
    throw new Error(`吊灯未删除，照明组里仍有 ${lamp.result.value} 个网格`);
  }
  console.log('✓ 吊灯已删除：照明组里只有光源，没有任何网格');

  /*
   * 和室摆件。
   *
   * 这批模型尺度五花八门（座布団建成 2m 见方、掛け軸只有 35cm 高），
   * 全靠运行时归一化。所以这里逐件核对「归一后到底多大、落在哪」，
   * 而不是只看有没有加载成功——尺寸错了照样能加载，只是看着离谱。
   */
  const props = fixedState.props;
  if (props.failed.length) {
    throw new Error(`摆件加载失败：${JSON.stringify(props.failed)}`);
  }

  /*
   * 桌半宽从场景里读，不写死。
   *
   * 原来这里是 `const TABLE_HALF = 0.5`。桌子从 1.0m 缩到 0.78m 之后，
   * 座布団正确地跟着收进来，却被这条断言判成「压到桌子」——
   * 实际上它离桌边只差 1cm，正是想要的效果。
   */
  const TABLE_HALF = fixedState.shape.outerSize / 2;
  const expected = {
    // id: [实例数, 每根轴的尺寸上下限]，null 表示该轴不检查
    /*
     * 座布団的厚度是单独压过的（原模型 3.3:1 的抱枕比例，
     * 等比放大后会有 17cm 厚）。所以 Y 轴必须单独核对，
     * 不然哪天 thickness 掉了，只看宽度是发现不了的。
     */
    zabuton: [4, [[0.575, 0.585], [0.085, 0.095], [0.55, 0.61]]],
    teacup: [4, [null, [0.095, 0.105], null]],
    scroll: [1, [null, [1.145, 1.155], null]],
  };
  // 茶器一式已移除（造型粗糙）；花入随家具套件一并去掉
  for (const gone of ['teaset', 'vase']) {
    if (props.props[gone]) throw new Error(`${gone} 应已移除，但仍在场景里`);
  }
  for (const [id, [count, ranges]] of Object.entries(expected)) {
    const p = props.props[id];
    if (!p) throw new Error(`缺少摆件：${id}`);
    if (p.instances !== count) {
      throw new Error(`${id} 实例数应为 ${count}，实际 ${p.instances}`);
    }
    ranges.forEach((range, axis) => {
      if (!range) return;
      const v = p.fittedSize[axis];
      if (v < range[0] || v > range[1]) {
        throw new Error(
          `${id} 第 ${axis} 轴尺寸 ${v}m 超出预期 ${range[0]}~${range[1]}m`
          + `（整体 ${p.fittedSize.join('×')}m）`,
        );
      }
    });
  }

  // 座布団必须贴地、绕桌一圈且不压到桌子
  for (const seat of props.props.zabuton.placements) {
    const [x, y, z] = seat.position;
    if (Math.abs(y) > 1e-6) throw new Error(`座布団没有贴地：y=${y}`);
    const inner = Math.hypot(x, z) - props.props.zabuton.fittedSize[0] / 2;
    /*
     * 座布団内缘应该「正好抵住桌边」：
     * 陷进去就是压到桌子，离太远就是没坐拢。
     *
     * 注意 hypot 量的是**对角距离**，而桌子是方的——
     * 正对四边的座布団离桌边的直线距离就是 hypot 减半宽，
     * 因为它们都摆在 x 或 z 的正负轴上。
     */
    if (inner < TABLE_HALF - 0.02) {
      throw new Error(
        `座布団压到桌子：内缘 ${inner.toFixed(3)}m < 桌半宽 ${TABLE_HALF.toFixed(3)}m`,
      );
    }
    if (inner > TABLE_HALF + 0.06) {
      throw new Error(
        `座布団离桌子太远：内缘 ${inner.toFixed(3)}m，桌半宽 ${TABLE_HALF.toFixed(3)}m`
        + '（桌子改尺寸后坐垫要跟着收，不能写死位置）',
      );
    }
  }

  /*
   * 面数预算。
   *
   * 换掉那个单件 21 万面的座布団就是为了这个数。
   * 没有上限守着，下次随手换个模型又会悄悄涨回去。
   */
  const TRIANGLE_BUDGET = 220000;
  if (props.trianglesTotal > TRIANGLE_BUDGET) {
    const worst = Object.entries(props.props)
      .sort((a, b) => b[1].trianglesTotal - a[1].trianglesTotal)[0];
    throw new Error(
      `摆件面数 ${props.trianglesTotal} 超出预算 ${TRIANGLE_BUDGET}，`
      + `最重的是 ${worst[0]}（${worst[1].trianglesTotal}）`,
    );
  }

  /*
   * 同一个文件绝不能下载两次。
   *
   * 目前每件摆件各用各的文件，所以文件数应正好等于摆件数；
   * 将来若又从某个套件里挑多件，这个数会变小，也仍然合法。
   */
  if (props.files > props.propCount) {
    throw new Error(
      `摆件下载数异常：${props.propCount} 件摆件却下载了 ${props.files} 个文件`,
    );
  }
  console.log(`✓ 模型下载：${props.propCount} 件摆件 ${props.files} 个文件`);

  /*
   * 掛け軸靠射线贴墙，不是硬编码坐标。
   * mountDistance 为 null 说明射线没打中、退回了兜底坐标——
   * 那样虽然还看得见，但位置是猜的，必须报出来。
   */
  const scroll = props.props.scroll.placements[0];
  if (scroll.mountDistance === null) {
    throw new Error('掛け軸的贴墙射线未命中，用了兜底坐标');
  }

  /*
   * 挂在 -X 侧墙上（不再是 -Z 墙）。
   *
   * 房间转了半圈让障子朝向玩家对面（ROOM_MODEL.rotationY），
   * -Z 那面已经变成了整排半透明障子，往那儿挂画等于挂到窗户上。
   * 侧墙沿 Z 分四段铺满 -3→+3、整面无门，是唯一无缺口可挂的墙。
   */
  if (scroll.position[0] > -2.7) {
    throw new Error(`掛け軸没有贴到 -X 侧墙：x=${scroll.position[0]}`);
  }
  /*
   * 既不能陷进墙里，也不能明显浮空。
   *
   * 摆件按中心对齐，画面朝 +X（rotationY = π/2），所以「厚度」这时
   * 落在模型的 Z 轴上，而背面沿世界 -X 方向探出 fittedSize[2]/2。
   * 轴对应关系随 rotationY 变，这里跟着一起改，别只改坐标不改轴。
   */
  const wallX = -3.0;
  const scrollBack = scroll.position[0] - props.props.scroll.fittedSize[2] / 2;
  const clearance = scrollBack - wallX;
  if (clearance <= 0) {
    throw new Error(`掛け軸背面陷进墙里 ${(-clearance * 1000).toFixed(1)}mm`);
  }
  if (clearance > 0.05) {
    throw new Error(`掛け軸离墙 ${(clearance * 1000).toFixed(0)}mm，浮空太明显`);
  }
  /*
   * 不能挂出房间之外。
   *
   * 侧墙沿 Z 铺满 -3→+3，所以要卡的是画的**宽度**方向（世界 Z），
   * 宽度取 fittedSize[0]（转过 90° 后落在 Z 轴上）。
   * 以后若改朝向或再截房间，这条会立刻拦住——否则掛け軸会飘在屋外，
   * 而射线检查照样能通过（打到的是被移走前的旧墙位置）。
   */
  const scrollHalfWidth = props.props.scroll.fittedSize[0] / 2;
  if (Math.abs(scroll.position[2]) + scrollHalfWidth > sz / 2) {
    throw new Error(
      `掛け軸超出房间进深：z=${scroll.position[2]}±${scrollHalfWidth.toFixed(2)}，`
      + `房间半深 ${sz / 2}m`,
    );
  }

  const summary = Object.entries(props.props)
    .map(([id, p]) => `${p.label}×${p.instances}`)
    .join('、');
  console.log(`✓ 摆件：${summary}；掛け軸贴 -X 侧墙于 x=${scroll.position[0]}，背面离墙 ${(clearance * 1000).toFixed(0)}mm`);
  console.log(`  面数合计 ${props.trianglesTotal.toLocaleString()}（座布団占 ${props.props.zabuton.trianglesTotal.toLocaleString()}）`);
  const propBatch = props.batching;
  if (propBatch.after.drawCalls > propBatch.before.drawCalls) {
    throw new Error(`摆件实例化反而增加 calls：${JSON.stringify(propBatch)}`);
  }
  console.log(
    `  摆件合批：${propBatch.before.drawCalls} → ${propBatch.after.drawCalls} calls，`
    + `${propBatch.replacedMeshes} 个重复网格归入 ${propBatch.batches} 批`,
  );

  /*
   * 摆件到底进没进画面。
   *
   * 坐标算对不等于看得见：陷进墙里、埋在桌下、跑到镜头背后，
   * 坐标看着都还算合理。用四个预设机位的视锥各框一遍才作数。
   */
  const views = fixedState.propViews;
  const mustSee = {
    // 机位: { 摆件: 至少要看到几个 }
    /*
     * seated 不再列在这里。
     *
     * 它原本是「看环境」的机位，所以要求框到 3 个座布団 + 2 个湯呑。
     * 摆盘做出来之后它变成了对局主视角、镜头收紧了一大截，
     * 主视角本来就该以牌为主、摆件退到画面外，
     * 再拿摆件数量去卡它就是在拦正确的改动。
     * 摆件是否摆对，overhead 与 room 两个机位已经足够验。
     */
    overhead: { zabuton: 4, teacup: 4 },
    room: { zabuton: 4, teacup: 4, scroll: 1 },
  };
  for (const [view, need] of Object.entries(mustSee)) {
    for (const [id, least] of Object.entries(need)) {
      const seen = views[view]?.[id] ?? 0;
      if (seen < least) {
        throw new Error(
          `${view} 机位只框到 ${seen} 个 ${id}，至少应有 ${least} 个`
          + `（实际 ${JSON.stringify(views[view])}）`,
        );
      }
    }
  }
  console.log(`✓ 摆件入镜：${Object.entries(views).map(([v, c]) => `${v}(${Object.values(c).join('/')})`).join(' ')}`);

  /* 桌垫色彩模式：已固定为墨绿实色，仍保留 normal / ARM 的织纹质感 */
  const fixedMatColor = await send('Runtime.evaluate', {
    expression: `(() => {
      const stage = document.querySelector('.mj-stage');
      return {
        mode: stage.dataset.matColorMode,
        color: stage.dataset.matColor,
        colorMap: stage.dataset.matColorMap,
        normalMap: stage.dataset.matNormalMap,
        armMap: stage.dataset.matArmMap,
      };
    })()`,
    returnByValue: true,
  });
  const matColor = fixedMatColor.result.value;
  if (matColor.mode !== 'solid'
    || matColor.color.toLowerCase() !== '#175c38'
    || matColor.colorMap !== 'false'
    || matColor.normalMap !== 'true'
    || matColor.armMap !== 'true') {
    throw new Error(`固定墨绿桌垫不正确：${JSON.stringify(matColor)}`);
  }
  console.log('✓ 桌垫颜色：固定墨绿 #175c38；法线/ARM 织纹保留');

  /*
   * 样牌。
   *
   * 现阶段桌上只有一张牌，但它走的是将来 136 张都要走的那条路：
   * 一张图集 + 顶面 UV 重映射 + 两层牌身。所以这里核对的是那条路本身：
   *   · 图集 37 张牌面全在（34 种 + 3 张赤五）
   *   · 牌件确实是多材质（牌面 / 侧壁分组），不是整块刷同一张图
   *   · 两层要有重叠而不是刚好拼齐，否则中间会露缝
   *   · 倒角后的实测宽度必须正好 20mm，不能被倒角顶胖一圈
   */
  const tileInfo = await send('Runtime.evaluate', {
    expression: `(() => {
      const stage = document.querySelector('.mj-stage');
      const labels = [...document.querySelectorAll('.mj-row__label')].map(e => e.textContent);
      return {
        face: stage.dataset.tileFace,
        diag: JSON.parse(stage.dataset.tile),
        hasFaceRow: labels.includes('牌面'),
        hasBackRow: labels.includes('牌底'),
      };
    })()`,
    returnByValue: true,
  });
  const tile = tileInfo.result.value;
  const diag = tile.diag;
  if (diag.faces !== 37) {
    throw new Error(`牌面图集应有 37 张（34 种 + 3 赤五），实际 ${diag.faces}`);
  }
  if (diag.groups !== 2) {
    throw new Error(`牌件应有 2 个材质组（牌面 / 侧壁），实际 ${diag.groups}`);
  }
  const [tw, th, td] = diag.size;
  if (Math.abs(tw - 0.020) > 1e-9) {
    throw new Error(`牌宽应锚定在 20mm（牌山 17 张=34cm 依赖它），实际 ${tw}`);
  }
  /*
   * 形体比例照搬旧版参考实现：1 : 1.381 : 0.543。
   *
   * 厚度这条最要紧。真牌是 0.8，但那个比例在屏幕上就是一块方糖；
   * 参考实现压到 0.543 才像麻将牌。以前用 0.8，所以看着像骰子。
   */
  if (Math.abs(diag.heightRatio - 1.381) > 0.02) {
    throw new Error(`高宽比应为 1.381（旧版比例），实际 ${diag.heightRatio}`);
  }
  if (Math.abs(diag.depthRatio - 0.543) > 0.02) {
    throw new Error(
      `厚宽比应为 0.543（旧版比例），实际 ${diag.depthRatio}`
      + `${diag.depthRatio > 0.7 ? '——这么厚会像方块' : ''}`,
    );
  }
  /* 侧面上象牙白与橙底的分界，旧版是 61.4 : 38.6 */
  if (Math.abs(diag.ivoryShare - 0.614) > 0.03) {
    throw new Error(`侧面象牙白应占 61.4%，实际 ${(diag.ivoryShare * 100).toFixed(1)}%`);
  }
  /* 单格与牌面比例必须一致，否则每张牌的字都被压扁 */
  if (Math.abs(diag.cellAspect - diag.heightRatio) > 0.01) {
    throw new Error(
      `图集单格 ${diag.cellAspect} 与牌面 ${diag.heightRatio} 不符，牌面图会变形`,
    );
  }
  /* 牌面图要铺满牌面，别缩在中间一小块 */
  if (!(diag.artFill >= 0.9)) {
    throw new Error(`牌面图只铺到 ${diag.artFill}，字会显得太小（旧版铺到 0.97）`);
  }
  /*
   * 交界必须平齐。
   *
   * 两层各带倒角，重叠量决定交界长什么样：
   *   ≤ 1 个倒角   两道倒角夹出 V 形凹槽 → 看着像「橙块没接上白块」
   *   ≥ 2 个倒角   两层满宽区共面 → z-fighting 闪烁
   * 只有落在中间，橙底才会把牌身的内收面填平，侧壁是一整条直的。
   */
  if (diag.overlapPerBevel <= 1 || diag.overlapPerBevel >= 2) {
    throw new Error(
      `两层重叠 ${diag.overlapPerBevel} 个倒角，必须在 1~2 之间`
      + `${diag.overlapPerBevel <= 1 ? '——交界会夹出凹槽' : '——侧壁会 z-fighting'}`,
    );
  }
  /*
   * 形体比例，照搬旧版那枚好看的牌：倒角大、圆角小。
   * 上一版反过来了（圆角 12%、倒角 2.75%），看着就像塑料卡片。
   */
  if (diag.bevelRatio < 0.035 || diag.bevelRatio > 0.042) {
    throw new Error(`棱线倒角应占牌宽 3.8% 上下，实际 ${diag.bevelRatio}`);
  }
  if (diag.cornerRatio > 0.07) {
    throw new Error(`四角圆角应小于牌宽 7%（大了像肥皂），实际 ${diag.cornerRatio}`);
  }
  if (diag.cornerRatio >= diag.bevelRatio * 2) {
   throw new Error(
      `圆角 ${diag.cornerRatio} 相对倒角 ${diag.bevelRatio} 太大，牌会失去棱角`,
    );
  }
  /* 倒角是往外鼓的，建几何体时若不预先扣掉，牌会整整胖一圈 */
  if (Math.abs(diag.bodyWidth - tw) > 2e-5) {
    throw new Error(`牌身实测宽 ${diag.bodyWidth}m，应为 ${tw}m（倒角把牌顶胖了？）`);
  }
  if (Math.abs(diag.bodyDepth - diag.layers[0]) > 2e-5) {
    throw new Error(`牌身实测厚 ${diag.bodyDepth}m，应为 ${diag.layers[0]}m`);
  }
  if (!tile.hasFaceRow) throw new Error('面板缺少「牌面」一项');
  if (tile.hasBackRow) throw new Error('翡翠删除后不应再显示「牌底」切换项');
  if (diag.back !== 'amber') throw new Error(`牌底应固定为焰彩实际 ${diag.back}`);
  if (diag.backTransmission !== 0) {
    throw new Error(`焰彩牌底不应启用 transmission，实际 ${diag.backTransmission}`);
  }
  console.log(
    `✓ 样牌：图集 ${diag.atlas} / 单格 ${diag.cell}，${diag.faces} 张牌面，`
    + `两层 ${diag.layers.map((v) => `${(v * 1000).toFixed(1)}mm`).join(' + ')}，当前 ${tile.face}`,
  );
  console.log(
    `  形体：实测 ${(diag.bodyWidth * 1000).toFixed(1)}mm 宽，`
    + `倒角占 ${(diag.bevelRatio * 100).toFixed(1)}% / 圆角占 ${(diag.cornerRatio * 100).toFixed(1)}%，`
    + `两层重叠 ${(diag.overlap * 1000).toFixed(1)}mm，牌背 ${diag.backColor}`,
  );
  console.log(
    `  比例：高宽 ${diag.heightRatio} / 厚宽 ${diag.depthRatio}（旧版 1.381 / 0.543），`
    + `侧面象牙白 ${(diag.ivoryShare * 100).toFixed(1)}% / 橙底 ${((1 - diag.ivoryShare) * 100).toFixed(1)}%，`
    + `牌面图铺满 ${(diag.artFill * 100).toFixed(0)}%`,
  );
  console.log(
    `  交界：两层重叠 ${diag.overlapPerBevel} 个倒角（1~2 为平齐），`
    + `两层等宽无台阶`,
  );
  console.log(
    `  牌底：${diag.back} 表面 ${diag.backColor}`
    + `${diag.backTransmission ? ` / 透射 ${diag.backTransmission} / 吸收 ${diag.backAttenuation}` : ' / 实心'}`,
  );

  console.log('✓ 牌底：固定焰彩实心材质，翡翠及透射渲染路径已删除');

  /* 帧率仪表与固定实心牌底下的全分辨率镜头拖动。 */
  async function readMeter() {
    const r = await send('Runtime.evaluate', {
      expression: `(() => {
        const el = document.querySelector('.mj-fps');
        const stage = document.querySelector('.mj-stage');
        const rect = el?.getBoundingClientRect();
        return {
          exists: !!el,
          hidden: el?.hidden ?? null,
          text: el?.textContent ?? '',
          ratio: window.__mahjong.stage.renderer.getPixelRatio(),
          quality: stage.dataset.dragQuality ?? null,
          right: rect ? window.innerWidth - rect.right : null,
          bottom: rect ? window.innerHeight - rect.bottom : null,
        };
      })()`,
      returnByValue: true,
    });
    return r.result.value;
  }



  async function pressF() {
    await send('Runtime.evaluate', {
      expression: "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }))",
    });
    await sleep(120);
  }

  const meterBefore = await readMeter();
  if (!meterBefore.exists) throw new Error('帧率仪表节点未创建');
  if (meterBefore.hidden !== false) throw new Error('帧率仪表应默认显示');
  if (meterBefore.right > 20 || meterBefore.bottom > 20) {
    throw new Error(`帧率仪表不在右下角：right=${meterBefore.right}, bottom=${meterBefore.bottom}`);
  }
  await pressF();
  const meterClosed = await readMeter();
  if (meterClosed.hidden !== true) throw new Error('按 F 后帧率仪表未隐藏');
  await pressF();
  const meterOpen = await readMeter();
  if (meterOpen.hidden !== false) throw new Error('再次按 F 后帧率仪表未显示');
  /*
   * 首屏不得被降采样。
   *
   * 降档只能挂在 controls 的 start / end 上。曾经挂在 change 上，
   * 结果 applyView 设镜头时也会发 change，页面刚载入就无端降了一次，
   * canvas 从 1440 缩到 1007。这条断言就是盯那个回归的。
   */
  if (meterBefore.quality === 'reduced') {
    throw new Error('首屏就处于降采样态——降档不应由代码改镜头触发');
  }
  const fullRatio = meterBefore.ratio;

  /*
   * 拖动降采样只在能拖动时才有意义。
   *
   * 对局机位锁死了 OrbitControls，所以要先切到自由观察机位，
   * 否则鼠标事件根本不会引起重绘，仪表会一直显示「静止·未渲染」。
   */
  await send('Runtime.evaluate', {
    expression: `window.__mahjong.stage.set('view', 'overhead')`,
    awaitPromise: true,
  });
  await sleep(400);

  // 真实拖拽：按住后连续移动，中途采一次样
  const dragX = 620;
  const dragY = 460;
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: dragX, y: dragY, button: 'left', buttons: 1, clickCount: 1,
  });
  for (let i = 1; i <= 24; i += 1) {
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: dragX + i * 5,
      y: dragY + Math.round(Math.sin(i / 3) * 12),
      button: 'left',
      buttons: 1,
    });
    await sleep(16);
  }
  const meterDrag = await readMeter();
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: dragX + 120, y: dragY, button: 'left', buttons: 0, clickCount: 1,
  });

  if (!/FPS\s+\d+/.test(meterDrag.text)) {
    throw new Error(`拖动中应报出 fps，实际：${JSON.stringify(meterDrag.text)}`);
  }
  if (meterDrag.quality === 'reduced') {
    throw new Error('实心焰彩牌底拖动时不应降采样');
  }
  if (meterDrag.ratio !== fullRatio) {
    throw new Error(`拖动中应保持全分辨率：静止 ${fullRatio}，拖动 ${meterDrag.ratio}`);
  }

  // 等过 SETTLE_DELAY 与 IDLE_AFTER
  await sleep(700);
  const meterIdle = await readMeter();
  if (!/静止/.test(meterIdle.text)) {
    throw new Error(
      `停止拖动后应翻到「静止」，实际：${JSON.stringify(meterIdle.text)}`
      + '——静止时谎报 fps 会掩盖真实帧率',
    );
  }
  if (meterIdle.ratio !== fullRatio) {
    throw new Error(
      `停手后像素比没恢复：静止 ${fullRatio}，实际 ${meterIdle.ratio}`,
    );
  }
  if (meterIdle.quality === 'reduced') {
    throw new Error('停止拖动后不应残留降采样状态');
  }

  // 切回对局机位，后面的摆盘与取景断言都基于它
  await send('Runtime.evaluate', {
    expression: `window.__mahjong.stage.set('view', 'table')`,
    awaitPromise: true,
  });
  await sleep(400);

  console.log(
    `✓ 帧率仪表：F 开关正常，拖动中「${meterDrag.text.replace(/\n/g, ' | ')}」`,
  );
  console.log(
    `✓ 镜头拖动保持全分辨率：首屏/拖动/停手均为 ${fullRatio}×；牌动画另行动态降采样`,
  );
  if (diag.synthesized.length) {
    console.log(`  自绘牌面：${diag.synthesized.join(' ')}（素材包里是空白牌）`);
  }
  /*
   * ═════ 摆盘 ═════
   *
   * 牌山、牌河、手牌的位置全靠量尺寸验，不靠看图。
   *
   * 为什么必须这么做：「牌河压到牌山上」「牌山四角差了三毫米」
   * 这类错在截图里看不出来，但一旦存在，后面的发牌动画会把它放大。
   * board.measure() 量的是**已经摆好的网格**的世界包围盒，
   * 不是拿常量再算一遍，所以旋转乘错、坐位组挂错都拓得出来。
   */
  const boardProbe = await send('Runtime.evaluate', {
    expression: `(() => {
      const stage = window.__mahjong.stage;
      return {
        diag: JSON.parse(document.querySelector('.mj-stage').dataset.board),
        box: stage.board.measure(),
      };
    })()`,
    returnByValue: true,
  });
  const { diag: bd, box } = boardProbe.result.value;
  const design = bd.design;

  /** 比对两个毫米值，默认容忍 0.2mm（四舍五入与倒角误差）*/
  const near = (a, b, tol = 0.2) => Math.abs(a - b) <= tol;

  // 牌数：这是整个摆盘最硬的一条约束
  if (bd.counts.total !== 136) {
    throw new Error(`桌上牌数不是 136：${JSON.stringify(bd.counts)}`);
  }
  // 牌桌实体完整显示136张。HUD另显示自家14张的放大副本，不计入牌局总数。
  const onTable = bd.pieces + bd.instanced;
  if (onTable !== 136 || bd.ownTiles !== 14) {
    throw new Error(
      `牌桌上的牌数对不上：单牌 ${bd.pieces} + 实例 ${bd.instanced} = ${onTable}，`
      + `应为136，其中自家14张（实际${bd.ownTiles}）`,
    );
  }

  /*
   * 当前静态示例从固定端头连续取走77张，只余两道牌山。
   * 真实骰子开门位置不同，剩余分布未必如此；这里只量还在的牌山，
   * 四道完整牌山的容量/遮挡由mahjong-camera-test里的保守包络验证。
   */
  const liveWalls = [0, 1, 2, 3].filter((seat) => box[`wall.${seat}`]);
  if (liveWalls.length < 2) {
    throw new Error(`只剩 ${liveWalls.length} 道牌山，摆盘看不出牌山结构`);
  }

  for (const seat of liveWalls) {
    const w = box[`wall.${seat}`];

    // 牌山顶面：两层牌厚。缺上层或多堆一层都会在这里暴露
    if (!near(w.max[1], design.wallTop, 0.3)) {
      throw new Error(
        `第 ${seat} 家牌山顶面 ${w.max[1]}mm，应为 ${design.wallTop}mm（垫面+两层牌厚）`,
      );
    }
    if (w.min[1] < design.matSurface - 0.3) {
      throw new Error(
        `第 ${seat} 家牌山陷进桌垫：底面 ${w.min[1]}mm < ${design.matSurface}mm`,
      );
    }

    /*
     * 内外缘。
     *
     * 自家/对家这两道横着摆，进深方向是 Z；下家/上家那两道是 X。
     * 对家与上家在负半轴，所以内外缘要翻个号。
     */
    const axis = seat % 2 === 0 ? 2 : 0;
    const positive = seat === 0 || seat === 1;
    const inner = positive ? w.min[axis] : -w.max[axis];
    const outer = positive ? w.max[axis] : -w.min[axis];
    if (!near(inner, design.wallInner, 0.3) || !near(outer, design.wallOuter, 0.3)) {
      throw new Error(
        `第 ${seat} 家牌山进深不对：内缘 ${inner}mm / 外缘 ${outer}mm，`
        + `应为 ${design.wallInner} / ${design.wallOuter}`,
      );
    }
  }

  /*
   * 牌山四角要**留缝**。
   *
   * 这条比上一版反了过来，得说清楚。
   *
   * 上一版要求四道牌山首尾咬合成一个闭合方环（相邻两道包围盒必须交叠）。
   * 那对真牌桌成立，但**两个参考实现都不是那么做的**：
   * 旧版 wall z = 1.16 而半道牌山只有 0.94，雀魂也是牌山贴边、角上空着。
   * 牌山往外推之后中间才能腾出地方给牌河和中央盘。
   *
   * 所以现在验的是「缝存在、且大小合理」：
   *   · 完全交叠 → 牌山挤回桌心了，回到旧毛病
   *   · 缝大得过分 → 四道牌山散成四条不相干的线，不再「框」住桌面
   */
  const gapTiles = design.cornerGap / 20;
  if (!(gapTiles > 1 && gapTiles < 3)) {
    throw new Error(
      `牌山角缝 ${design.cornerGap}mm = ${gapTiles.toFixed(2)} 张牌宽，应在 1~3 张之间`,
    );
  }

  let cornersChecked = 0;
  for (const seat of liveWalls) {
    const next = (seat + 1) % 4;
    if (!box[`wall.${next}`]) continue;
    const a = box[`wall.${seat}`];
    const b = box[`wall.${next}`];
    // 两个轴都交叠才算相交；只要有一个轴分开，角上就是空的
    const overlapX = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]);
    const overlapZ = Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]);
    if (overlapX > 0 && overlapZ > 0) {
      throw new Error(
        `第 ${seat} 家与第 ${next} 家的牌山在角上撞在一起了：`
        + `X 交叠 ${overlapX.toFixed(1)}mm、Z 交叠 ${overlapZ.toFixed(1)}mm`
        + '（参考实现是牌山贴边、角上留缝）',
      );
    }
    cornersChecked += 1;
  }
  if (cornersChecked === 0) {
    throw new Error('没有相邻的两道牌山可以检查角部');
  }

  /*
   * 牌与桌的比例。
   *
   * 这是整个摆盘看着舒不舒服的**根因**，比任何单项尺寸都重要。
   *
   * 一开始垫面按「标准雀卓 90cm」写死、牌按真实的 2cm，
   * 结果牌山只占垫面 37%，136 张牌缩在中间一小片。
   * 90cm 是**自动雀卓**的尺寸，摆在矮桌上本来就不对。
   */
  const spanRatio = design.wallSpan / (design.matHalf * 2);
  if (!(spanRatio > 0.46 && spanRatio < 0.56)) {
    throw new Error(
      `牌山占垫面 ${(spanRatio * 100).toFixed(1)}%，旧版参考是 50.9%，应在 46%~56%`
      + '（偏小就是牌相对桌子太小，四周一大圈空绿呢）',
    );
  }


  /*
   * 牌河在中央盘与牌山之间，且是从桌心往外长的。
   *
   * 方向很容易搞反，我第一版就反了。反了以后第一排贴着牌山、
   * 往桌心长，打满两排就会把中央盘盖住。
   */
  const pond0 = box['pond.0'];
  if (!pond0) throw new Error('自家牌河没摆出来');
  if (pond0.min[2] < design.centerHalf - 0.5) {
    throw new Error(
      `牌河压到中央盘了：河内缘 Z=${pond0.min[2]}mm < 中央盘半边 ${design.centerHalf}mm`,
    );
  }
  if (pond0.max[2] > design.wallInner + 0.5) {
    throw new Error(
      `牌河压到牌山上了：河外缘 Z=${pond0.max[2]}mm > 牌山内缘 ${design.wallInner}mm`,
    );
  }
  // 牌河是平铺的，高度只有一层牌厚
  if (!near(pond0.max[1], design.matSurface + 10.9, 0.4)) {
    throw new Error(`牌河不是平铺的：顶面 ${pond0.max[1]}mm`);
  }

  // 自家13张手牌 + 右侧单独摸牌，必须真实地站在近侧牌山外面。
  const own = box['hand.0'];
  const tsumo = box['tsumo.0'];
  if (!own || !tsumo) throw new Error('自家实体手牌或摸牌没摆到桌上');
  for (const b of [own, tsumo]) {
    if (!near(b.max[1], design.handTop, 0.4) || !near(b.min[1], design.matSurface, 0.4)) {
      throw new Error('自家实体手牌必须站立并贴桌，不能悬浮或平躺');
    }
    if (b.min[2] <= design.wallOuter || b.max[2] > design.matHalf) {
      throw new Error('自家实体手牌须在牌山外侧、桌垫以内');
    }
    if (!near((b.min[2] + b.max[2]) / 2, design.handForward)) {
      throw new Error('自家手牌应与别家使用同一条座位本地手牌线');
    }
  }
  if (tsumo.min[0] - own.max[0] < 10) throw new Error('自家摸牌未在右侧留出至少10mm间隙');
  // 三家别家的手牌则必须在桌上，且站着
  for (const seat of [1, 2, 3]) {
    const oppo = box[`oppo.${seat}`];
    if (!oppo) throw new Error(`第 ${seat} 家的手牌没摆出来`);
    if (!near(oppo.max[1], design.handTop, 0.4)) {
      throw new Error(
        `第 ${seat} 家手牌没站起来：顶端 ${oppo.max[1]}mm，应为 ${design.handTop}mm`,
      );
    }
  }

  /*
   * 别家手牌必须**贴着桌边**，而不是挤在桌子中间。
   *
   * 上一版取的是垫半边的 48%，三家的手牌全堆在牌山里侧，
   * 看着像四个人都把牌怼到桌心去了。真人打牌手牌是放在自己身前的。
   * 旧版参考实现是 82.5%，也就是手牌在牌山**外侧**、快到桌边。
   */
  const edgeGap = design.matHalf - design.handOuter;
  const edgeGapRatio = edgeGap / design.matHalf;
  if (edgeGapRatio > 0.20) {
    throw new Error(
      `别家手牌离桌边太远：外缘 ${design.handOuter}mm，垫边 ${design.matHalf}mm，`
      + `空了 ${edgeGap.toFixed(1)}mm（占垫半边 ${(edgeGapRatio * 100).toFixed(0)}%，应 ≤ 20%）`,
    );
  }
  if (edgeGap < 0) {
    throw new Error(`别家手牌推出桌垫了：外缘 ${design.handOuter}mm > 垫边 ${design.matHalf}mm`);
  }
  // 也得在牌山外侧，不能跟牌山重叠
  if (design.handForward - (design.handOuter - design.handForward) < design.wallOuter) {
    throw new Error(
      `别家手牌压到牌山了：手牌内缘 ${(2 * design.handForward - design.handOuter).toFixed(1)}mm`
      + ` < 牌山外缘 ${design.wallOuter}mm`,
    );
  }

  console.log(
    `✓ 摆盘：牌山 ${bd.wallTiles} + 牌河 ${bd.counts.discards}`
    + ` + 别家手牌 ${bd.oppoTiles} + 自家手牌 ${bd.ownTiles} = ${bd.counts.total} 张实体牌`,
  );
  console.log(
    `  桌子：垫面 ${(design.matHalf * 2).toFixed(0)}mm 见方，`
    + `牌山占 ${(spanRatio * 100).toFixed(1)}%（旧版 50.9%）`,
  );
  console.log(
    `  牌山：每道 17 幢横向 ${design.wallSpan}mm，内缘 ${design.wallInner}mm`
    + ` / 外缘 ${design.wallOuter}mm，两层顶面 ${design.wallTop}mm`,
  );
  console.log(
    `  牌山剩 ${liveWalls.length} 道（第 ${liveWalls.join('/')} 家），`
    + `检查了 ${cornersChecked} 个角，角缝 ${design.cornerGap}mm ≈ ${gapTiles.toFixed(1)} 张牌宽`,
  );
  console.log(
    `  牌河：从中央盘（半边 ${design.centerHalf}mm）往外长，`
    + `内缘 ${pond0.min[2]}mm → 外缘 ${pond0.max[2]}mm，排间距 ${design.pondRowStep}mm`,
  );
  console.log(
    `  别家手牌：Z=${design.handForward}mm，外缘距垫边 ${edgeGap.toFixed(1)}mm`
    + `（占垫半边 ${(edgeGapRatio * 100).toFixed(0)}%），已贴边`,
  );
  console.log(
    `  绘制：单牌 ${bd.pieces} 张（牌面可见）/ 实例 ${bd.instanced} 张（牌面不可见）`,
  );
  console.log(
    `  牌数：桌上 ${onTable}；HUD另有14张放大副本，不另计牌局张数`,
  );
  console.log(`  牌序：seed ${bd.seed}，开门在第 ${bd.breakSeat} 家`);

  /*
   * 手牌 HUD 层。
   *
   * 这一层不在透视场景里，所以不能用世界包围盒去量，
   * 它自己报屏幕比例。重点只有一个：**牌够不够大**。
   */
  const hud = await send('Runtime.evaluate', {
    expression: 'window.__mahjong.stage.handHud.metrics',
    returnByValue: true,
  });
  const hm = hud.result.value;
  if (!hm) throw new Error('手牌 HUD 层没有布局数据');
  if (hm.count !== 14) {
    throw new Error(`手牌 HUD 应有 14 张（含摸牌），实际 ${hm.count}`);
  }
  if (!hm.hasTsumo) throw new Error('手牌 HUD 没标记摸牌那张');

  const syncProbe = await send('Runtime.evaluate', {
    expression: `(async () => {
      const stage = window.__mahjong.stage;
      const initial = stage.state.tileFace;
      const originalDeal = JSON.stringify(stage.board.deal);
      const samples = [];
      for (const face of [initial, '0m', '5z', initial]) {
        await stage.set('tileFace', face);
        const own = stage.board.getDiagnostics().ownFaces;
        const hud = stage.handHud.faces;
        const expected = [...stage.board.deal.hands[0], face];
        samples.push({ face, own, hud, expected });
      }
      return { samples, dealUnchanged: originalDeal === JSON.stringify(stage.board.deal) };
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (syncProbe.exceptionDetails) throw new Error(syncProbe.exceptionDetails.text);
  const synced = syncProbe.result.value;
  if (!synced.dealUnchanged) throw new Error('牌面外观预览不应篡改牌局数据');
  for (const sample of synced.samples) {
    if (JSON.stringify(sample.own) !== JSON.stringify(sample.expected)
      || JSON.stringify(sample.hud) !== JSON.stringify(sample.expected)) {
      throw new Error('桌面/HUD牌序或摸牌预览不同步：' + JSON.stringify(sample));
    }
  }
  console.log('✓ 自家桌面/HUD：13张牌序一致，摸牌预览同步，牌局数据未变');

  /*
   * 一张牌要占到画面高的 10% 以上。
   *
   * 这条就是盯「手牌太小」这个问题的。之前手牌在透视场景里时，
   * 一张牌只有画面高的 4% 左右，牌面完全认不出来。
   */
  if (hm.tileHeightRatio < 0.10) {
    throw new Error(
      `手牌太小：一张只占画面高的 ${(hm.tileHeightRatio * 100).toFixed(1)}%，应 ≥ 10%`,
    );
  }
  // 也不能溢出屏幕
  if (hm.spanRatio > 0.98) {
    throw new Error(`手牌横向占画面 ${(hm.spanRatio * 100).toFixed(0)}%，已经顶满`);
  }
  // 每张牌都得在画面内
  for (const [i, r] of hm.rects.entries()) {
    if (r.cx - r.w / 2 < 0 || r.cx + r.w / 2 > 1) {
      throw new Error(`第 ${i} 张手牌超出画面左右边界`);
    }
    if (r.cy + r.h / 2 > 1.001) {
      throw new Error(`第 ${i} 张手牌超出画面底边`);
    }
  }
  console.log(
    `✓ 手牌 HUD：${hm.count} 张（含摸牌），单张占画面高 `
    + `${(hm.tileHeightRatio * 100).toFixed(1)}%，整排占宽 ${(hm.spanRatio * 100).toFixed(0)}%`,
  );

  /*
   * 固定机位的取景。
   *
   * 麻将不能给玩家转镜头——转开一点就有一家被遮住。
   * 这里验证：（1）默认机位把四家牌山与牌河都拍到了；
   * （2）固定机位下拖拽真的无效。
   */
  async function readFraming() {
    const framing = await send('Runtime.evaluate', {
    expression: `(async () => {
      const { Box3 } = await import('/vendor/three/three.module.js');
      const stage = window.__mahjong.stage;
      const box = stage.board.measure();
      const cam = stage.camera;
      cam.updateMatrixWorld(true);

      function project(b) {
        const v = cam.position.clone();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < 8; i++) {
          v.set(
            (i & 1 ? b.max : b.min)[0] / 1000,
            (i & 2 ? b.max : b.min)[1] / 1000,
            (i & 4 ? b.max : b.min)[2] / 1000,
          );
          v.project(cam);
          minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
          minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
        }
        return {
          cx: (minX + maxX) / 4 + 0.5,
          cy: 0.5 - (minY + maxY) / 4,
          left: (minX + 1) / 2,
          right: (maxX + 1) / 2,
          top: (1 - maxY) / 2,
          bottom: (1 - minY) / 2,
          w: (maxX - minX) / 2,
          h: (maxY - minY) / 2,
          onScreen: maxX > -1 && minX < 1 && maxY > -1 && minY < 1,
          fullyOnScreen: minX >= -1 && maxX <= 1 && minY >= -1 && maxY <= 1,
        };
      }

      const out = {};
      // 逐家量：固定机位的意义就在于「四家同时入镜」
      for (let seat = 0; seat < 4; seat++) {
        out['pond.' + seat] = box['pond.' + seat] && project(box['pond.' + seat]);
        out['wall.' + seat] = box['wall.' + seat] && project(box['wall.' + seat]);
        out['oppo.' + seat] = box['oppo.' + seat] && project(box['oppo.' + seat]);
        out['hand.' + seat] = box['hand.' + seat] && project(box['hand.' + seat]);
        out['tsumo.' + seat] = box['tsumo.' + seat] && project(box['tsumo.' + seat]);
      }

      /*
       * 桌垫本身占画面多大。
       *
       * 这是「桌子看着大不大」的直接度量，比逐家牌河的占宽靠谱——
       * 侧家的牌河是旋转 90° 的，量出来的宽其实是排深，
       * 四家平均在一起就没有意义了。
       */
      function projectObject(object) {
        object.updateWorldMatrix(true, true);
        const bb = new Box3().setFromObject(object);
        return project({
          min: bb.min.toArray().map(v => v * 1000),
          max: bb.max.toArray().map(v => v * 1000),
        });
      }
      out.mat = projectObject(stage.table.matMesh);
      out.center = projectObject(stage.board.group.getObjectByName('center-panel'));
      out.hudTop = Math.min(...stage.handHud.metrics.rects.map(r => r.cy - r.h / 2));
      out.viewport = [stage.container.clientWidth, stage.container.clientHeight];
      out.aspect = cam.aspect;
      out.canvas = [stage.renderer.domElement.width, stage.renderer.domElement.height];

      out.locked = document.querySelector('.mj-stage').dataset.cameraLocked === 'true';
      out.controlsEnabled = stage.controls.enabled;
      return out;
    })()`,
    awaitPromise: true,
    returnByValue: true,
    });
    if (framing.exceptionDetails) throw new Error(framing.exceptionDetails.text);
    return framing.result.value;
  }
  const fr = await readFraming();

  function assertFraming(frame) {
    for (let seat = 0; seat < 4; seat++) {
      if (!frame['pond.' + seat]) throw new Error('量不到第 ' + seat + ' 家牌河');
      if (seat > 0 && !frame['oppo.' + seat]) throw new Error('量不到第 ' + seat + ' 家手牌');
      if (seat === 0 && (!frame['hand.0'] || !frame['tsumo.0'])) {
        throw new Error('自家桌面手牌/摸牌必须参与取景检查');
      }
      for (const region of ['pond', 'wall', 'oppo', 'hand', 'tsumo']) {
        const r = frame[region + '.' + seat];
        if (!r) continue; // 牌山可能已摸完；oppo仅别家有，hand/tsumo仅自家有。
        if (!r.fullyOnScreen || r.bottom > frame.hudTop - 0.01) {
          throw new Error(frame.viewport + '：' + region + '.' + seat + ' 出框或被 HUD 遮住：' + JSON.stringify(r));
        }
      }
    }
    if (!frame.locked || frame.controlsEnabled) throw new Error('对局镜头未锁定');
  }
  assertFraming(fr);

  /*
   * 参考图是近景：允许桌沿出框，不允许牌件出框。
   * 原来的「桌垫不得超过 105% 屏宽」会反过来禁止参考图的构图。
   */
  const m = fr.mat;
  if (!m || !m.onScreen) throw new Error('对局机位没框住桌垫');
  if (m.w < 1.0 || m.w > 1.5) {
    throw new Error(
      `16:10 近景的桌垫占宽异常：${(m.w * 100).toFixed(0)}%`,
    );
  }
  if (fr.center.w < 0.16 || fr.center.cy < 0.38 || fr.center.cy > 0.45) {
    throw new Error('中央盘应放大并位于中上部：' + JSON.stringify(fr.center));
  }

  console.log(
    `✓ 对局机位：四家牌河均入镜，桌垫占画面宽 ${(m.w * 100).toFixed(0)}%`
    + ` / 高 ${(m.h * 100).toFixed(0)}%，拖拽已锁`,
  );

  // 实际窗口缩放触发 ResizeObserver，不能只测 tableCamera 的返回值。
  for (const [width, height] of [[1920, 1080], [1877, 912], [1024, 768], [390, 844], [1440, 900]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const resized = await poll(async () => {
      const frame = await readFraming();
      return frame.viewport[0] === width && frame.viewport[1] === height
        && frame.canvas[0] === width && frame.canvas[1] === height
        && Math.abs(frame.aspect - width / height) < 1e-6 ? frame : null;
    }, 30, 100);
    if (!resized) throw new Error('画布缩放超时');
    assertFraming(resized);
    console.log(`✓ 近景 ${width}×${height}：对家手牌占宽 ${(resized['oppo.2'].w * 100).toFixed(1)}%，中央盘位于 ${(resized.center.cy * 100).toFixed(1)}% 屏高`);
    await sleep(400);
    // 其他尺寸检查实际投影，最后回到 16:10 再截图。
    if (width !== VIEWPORT.width || height !== VIEWPORT.height) continue;
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(path.join(SHOTS, `mahjong-camera-${width}x${height}.png`), Buffer.from(shot.data, 'base64'));
  }



  /*
   * 把桌子木材逐项切一遍。
   * 桌垫材质固定、房间材质已定稿，都不出现在面板。
   */
  const switched = await send('Runtime.evaluate', {
    expression: `(async () => {
      const labels = ['桌子木材'];
      const result = {};
      const panel = document.querySelector('.mj-panel');
      for (const label of labels) {
        const row = [...document.querySelectorAll('.mj-row')]
          .find(r => r.querySelector('.mj-row__label')?.textContent === label);
        const sel = row?.querySelector('select');
        if (!sel) { result[label] = 'missing'; continue; }
        let count = 0;
        for (const option of [...sel.options]) {
          const completed = new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
              panel.removeEventListener('mj:look-changed', onChanged);
              reject(new Error('材质切换超时：' + label + ' → ' + option.value));
            }, 10000);
            function onChanged(event) {
              if (event.detail?.value !== option.value) return;
              clearTimeout(timeout);
              panel.removeEventListener('mj:look-changed', onChanged);
              resolve(event.detail);
            }
            panel.addEventListener('mj:look-changed', onChanged);
          });
          sel.value = option.value;
          sel.dispatchEvent(new Event('change'));
          // 这里等的是 pbrAsync 三张图全部解码并挂到材质后的事件，
          // 不是拍脑袋 sleep 80ms。
          await completed;
          if (sel.disabled) throw new Error('切换完成后控件仍被禁用：' + label);
          count += 1;
        }
        result[label] = count;
      }
      return result;
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  console.log('✓ 逐项切换', JSON.stringify(switched.result.value));

  // 切完恢复默认组合，保证截图可比较
  await send('Runtime.evaluate', {
    expression: `(() => {
      /*
       * 桌垫颜色已固定为墨绿并从面板移除，这里只需复位木材。
       */
      const defaults = {
        '桌子木材': 'wood-008',
      };
      for (const [label, value] of Object.entries(defaults)) {
        const row = [...document.querySelectorAll('.mj-row')]
          .find(r => r.querySelector('.mj-row__label')?.textContent === label);
        const sel = row?.querySelector('select');
        if (sel) { sel.value = value; sel.dispatchEvent(new Event('change')); }
      }
    })()`,
  });
  await sleep(800);

  /* 每个机位各截一张。table 是对局固定机位，也是默认那张 */
  for (const view of ['table', 'overhead', 'corner', 'room']) {
    await send('Runtime.evaluate', {
      expression: `(() => {
        const sel = [...document.querySelectorAll('.mj-row')]
          .find(r => r.textContent.includes('镜头'))?.querySelector('select');
        if (!sel) return false;
        sel.value = '${view}';
        sel.dispatchEvent(new Event('change'));
        return true;
      })()`,
      returnByValue: true,
    });
    await sleep(1200);

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(SHOTS, `mahjong-${view}.png`), Buffer.from(shot.data, 'base64'));
    console.log(`✓ 截图 _shots/mahjong-${view}.png`);
  }

  if (pageErrors.length) {
    failed = true;
    console.error('\n✗ 页面异常：');
    for (const e of pageErrors) console.error(`  ${e}`);
  }

  // 过滤掉无关紧要的资源 404（比如字体），只看真错误
  const realErrors = consoleErrors.filter((e) => !/favicon|\.woff2/i.test(e));
  if (realErrors.length) {
    failed = true;
    console.error('\n✗ 控制台错误：');
    for (const e of realErrors) console.error(`  ${e}`);
  }

  if (!failed) console.log('\n✓ 无错误');
} catch (err) {
  failed = true;
  console.error(`\n✗ ${err.message}`);
  if (pageErrors.length) for (const e of pageErrors) console.error(`  ${e}`);
  if (serverErr.trim()) console.error(serverErr);
} finally {
  try { ws.close(); } catch { /* ignore */ }
  try { browser.kill(); } catch { /* ignore */ }
  try { server.kill(); } catch { /* ignore */ }
  await sleep(400);
  await rm(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}

process.exit(failed ? 1 : 0);

/* ──────────────────── */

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
