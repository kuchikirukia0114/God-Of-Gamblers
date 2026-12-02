import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8890;
const BASE = `http://127.0.0.1:${PORT}`;

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const browser = candidates.find(existsSync);
if (!browser) throw new Error('未找到 Chrome / Edge');

const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, stdio: 'ignore' });
const profile = path.join(os.tmpdir(), `casino2d-probe-${Date.now()}`);
let chrome;

const SIZES = [[1920, 1080], [1600, 900], [1440, 900], [1280, 800], [1024, 768], [800, 600], [390, 844]];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(url) {
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* retry */ }
    await sleep(100);
  }
  throw new Error(`服务启动超时：${url}`);
}

async function waitForJson(url) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return r.json(); } catch { /* retry */ }
    await sleep(100);
  }
  throw new Error(`调试端口超时：${url}`);
}

function connectCdp(url) {
  const socket = new WebSocket(url);
  let sequence = 0;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiter?.reject(new Error(message.error.message));
      else waiter?.resolve(message.result);
    }
  });
  return {
    async send(method, params = {}) {
      await ready;
      const id = ++sequence;
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      socket.send(JSON.stringify({ id, method, params }));
      return result;
    },
    close() { socket.close(); },
  };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

const failures = [];
function assert(label, ok, detail) {
  if (ok) return;
  const rects = detail?._rects ? ` rects=${JSON.stringify(detail._rects)}` : '';
  failures.push(`${label}${rects}`);
}

try {
  await waitFor(`${BASE}/`);
  chrome = spawn(browser, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=9340', '--window-size=1920,1080', '--hide-scrollbars',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });

  const info = await waitForJson('http://127.0.0.1:9340/json/version');
  // Page.* 域只在 page target 上可用，连 browser target 会报 "wasn't found"
  const list = await waitForJson('http://127.0.0.1:9340/json/list');
  const page = list.find((t) => t.type === 'page') ?? list[0];
  if (!page?.webSocketDebuggerUrl) throw new Error('未找到可调试的页面 target');
  const cdp = connectCdp(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  for (const game of ['blackjack', 'holdem']) {
    await cdp.send('Page.navigate', { url: `${BASE}/?game=${game}` });
    await sleep(4200);

    for (const [w, h] of SIZES) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: w, height: h, deviceScaleFactor: 1, mobile: false,
      });
      await sleep(320);

      const probe = await evaluate(cdp, `(() => {
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
        };
        // 窄屏下消息流是 display:none，getBoundingClientRect 全 0，不能当真实矩形用
        const visible = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          return getComputedStyle(el).display !== 'none';
        };
        const hits = (a, b) => a && b && a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;

        const nav = r('.game-nav');
        const chat = visible('.table-chat') ? r('.table-chat') : null;
        const stream = visible('.table-chat__stream') ? r('.table-chat__stream') : null;
        const composer = r('.table-chat__composer');
        const status = r('.top-status');
        const actions = r('.poker-actions') || r('.blackjack-bet');
        const summary = r('.holdem-overview__summary') || r('.blackjack-overview__dealer');
        const players = r('.holdem-overview__players') || r('.blackjack-overview__players');

        // 中心偏右下的空白桌面区：那里必须是 canvas，不能被透明层吞掉
        const probePoints = [
          [innerWidth * 0.62, innerHeight * 0.62],
          [innerWidth * 0.70, innerHeight * 0.40],
          [innerWidth * 0.58, innerHeight * 0.80],
        ].map(([x, y]) => {
          const el = document.elementFromPoint(x, y);
          return { x: Math.round(x), y: Math.round(y), tag: el?.tagName, cls: el?.className ?? '' };
        });

        const canvas = document.querySelector('.cs-stage__canvas');
        const canvasBox = r('.cs-stage__canvas');
        // 贴底布局下窄窗口会与中央操作栏视觉相交。此时正确的判据不是
        // "不重叠"，而是"按钮必须在上层且可点"——聊天区 z-index 15，
        // 操作栏 20。用 elementFromPoint 命中按钮中心来验证。
        const actionBtn = document.querySelector('.poker-actions .poker-action:not(.is-slot-hidden)')
          || document.querySelector('.blackjack-bet__trigger');
        const actionClickable = (() => {
          if (!actionBtn) return null;
          const b = actionBtn.getBoundingClientRect();
          if (b.width === 0 || b.height === 0) return null;
          const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return el === actionBtn || actionBtn.contains(el);
        })();
        const inputHit = (() => {
          const input = document.querySelector('.table-chat__input');
          if (!input) return null;
          const b = input.getBoundingClientRect();
          const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return el === input || input.contains(el);
        })();

        return {
          hasNav: Boolean(nav), hasChat: Boolean(chat), hasCanvas: Boolean(canvas),
          chatOutside: chat ? chat.l >= 0 && chat.r <= innerWidth && chat.t >= 0 && chat.b <= innerHeight : false,
          // 窄屏（≤560px）按设计不显示消息流，只保留输入行，这里只要求不溢出
          streamOk: stream ? stream.h >= 90 : true,
          navVsStatus: hits(nav, status),
          navVsChat: hits(nav, chat),
          chatVsActions: hits(chat, actions),
          chatVsSummary: hits(chat, summary),
          chatVsPlayers: hits(chat, players),
          chatVsCanvas: hits(canvasBox, chat),
          composerInside: composer && chat ? composer.b <= chat.b + 0.5 : false,
          probePoints, inputHit, actionClickable,
          navInView: nav ? nav.l >= 0 && nav.r <= innerWidth : false,
          _rects: {
            viewport: { w: innerWidth, h: innerHeight },
            nav, chat, stream, composer, status, actions, summary, players,
          },
        };
      })()`);

      const tag = `${game} ${w}x${h}`;
      assert(`${tag} 应有 nav`, probe.hasNav, probe);
      // ≤720px 按设计隐藏聊天区（几何上放不下），宽屏必须有
      const expectChat = w > 720;
      assert(`${tag} 聊天区显示状态应符合设计`, probe.hasChat === expectChat, probe);
      if (expectChat) {
        assert(`${tag} 聊天区应在视口内`, probe.chatOutside, probe);
        assert(`${tag} 消息流高度应 > 90`, probe.streamOk, probe);
        assert(`${tag} 聊天区不应压右上牌区`, !probe.chatVsSummary, probe);
        assert(`${tag} 聊天区不应压左下玩家列表`, !probe.chatVsPlayers, probe);
        assert(`${tag} 输入框应可点击`, probe.inputHit === true, probe);
      }
      assert(`${tag} nav 不应压顶部状态`, !probe.navVsStatus, probe);
      assert(`${tag} nav 不应压聊天区`, !probe.navVsChat, probe);
      // 贴底布局：宽窗口必须完全不重叠；窄窗口允许视觉相交，但按钮必须可点。
      // 1600 以上留足空间，这里严格要求不重叠。
      if (w >= 1600) {
        assert(`${tag} 宽屏聊天区不应压操作栏`, !probe.chatVsActions, probe);
      }
      assert(`${tag} 操作按钮必须在上层可点`, probe.actionClickable !== false, probe);

      assert(`${tag} nav 应在视口内`, probe.navInView, probe);

      // 桌面空位必须被 canvas 接到（透明聊天层不得吞事件）
      const swallowed = probe.probePoints.filter((p) => p.tag !== 'CANVAS' && p.tag !== 'BODY');
      assert(`${tag} 桌面空位不应被 UI 层遮住`, swallowed.length === 0, swallowed);
    }
  }

  // 发送流程：打字 → 回车 → 出现自己的墨块
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `${BASE}/?game=blackjack` });
  await sleep(4000);
  const send = await evaluate(cdp, `(() => {
    const input = document.querySelector('.table-chat__input');
    const before = document.querySelectorAll('.chat-item').length;
    input.value = '测试发送';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const after = document.querySelectorAll('.chat-item').length;
    const last = document.querySelector('.chat-item:last-child');
    return {
      before, after,
      self: last?.classList.contains('is-self') ?? false,
      text: last?.querySelector('.chat-item__bubble')?.textContent ?? '',
      inputCleared: input.value === '',
      height: input.getBoundingClientRect().height,
    };
  })()`);
  assert('回车发送应新增一条', send.after === send.before + 1, send);
  assert('自己发言应靠右', send.self, send);
  assert('发言内容应为输入文本', send.text === '测试发送', send);
  assert('发送后输入框应清空', send.inputCleared, send);
  assert('输入框默认高度应为 38', Math.round(send.height) === 38, send);

  // 静音按钮：图标与状态同步
  const mute = await evaluate(cdp, `(() => {
    const btn = document.querySelector('.game-nav__sound');
    const first = btn.innerHTML;
    btn.click();
    const muted = btn.classList.contains('is-off');
    const pressed = btn.getAttribute('aria-pressed');
    btn.click();
    const restored = !btn.classList.contains('is-off');
    return { changed: first !== btn.innerHTML || muted, muted, pressed, restored };
  })()`);
  assert('静音按钮应能切换', mute.muted === true, mute);
  assert('静音按钮 aria-pressed 应同步', mute.pressed === 'true', mute);
  assert('再点应恢复', mute.restored, mute);

  cdp.close();
} finally {
  chrome?.kill();
  server.kill();
  await sleep(200);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}

if (failures.length) {
  console.error('✗ 布局探针失败：\n' + failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`✓ 布局探针全部通过（${SIZES.length} 种窗口 × 2 个玩法）`);
}
