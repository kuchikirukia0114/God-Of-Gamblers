import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTTP_PORT = 8890;
const DEBUG_PORT = 9331;
const profile = path.join(os.tmpdir(), `casino2d-flow-${Date.now()}`);
const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find(existsSync);
if (!browser) throw new Error('未找到 Chrome / Edge');

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
});
const chrome = spawn(browser, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore', windowsHide: true });

try {
  await waitFor(`http://127.0.0.1:${HTTP_PORT}/`);
  const targets = await waitForJson(`http://127.0.0.1:${DEBUG_PORT}/json`);
  const target = targets.find((item) => item.type === 'page');
  if (!target) throw new Error('未找到浏览器页面目标');
  const cdp = connectCdp(target.webSocketDebuggerUrl);
  const errors = [];
  cdp.onEvent = (message) => {
    if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.text + ': ' + (message.params.exceptionDetails.exception?.description ?? ''));
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
  };
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/?game=holdem` });

  await waitUntil(async () => (await evaluate(cdp, "Boolean(document.querySelector('[data-action=start]'))")), 30000, '开始按钮未出现');
  await checkTopStatus(cdp);
  const profiles = await evaluate(cdp, `(() => { const c = document.querySelector('.cs-stage__canvas'); return { count: Number(c.dataset.profileCount), loaded: Number(c.dataset.profileImagesLoaded), domCards: document.querySelectorAll('.profile-card').length }; })()`);
  if (profiles.count !== 7) throw new Error(`3D资料卡数量错误：${profiles.count}/7`);
  if (profiles.domCards !== 0) throw new Error(`仍存在HTML投影资料卡：${profiles.domCards}`);
  await evaluate(cdp, "document.querySelector('[data-action=start]').click()");

  let actions = 0;
  let forcedAllIn = false;
  let completed = false;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline && !completed && !errors.length) {
    const state = await evaluate(cdp, `(() => {
      const buttons = [...document.querySelectorAll('.poker-actions .poker-action:not(:disabled)')];
      const status = document.querySelector('.top-status');
      return {
        ids: buttons.map((button) => button.dataset.action),
        status: status?.textContent,
        logs: document.querySelector('.table-chat')?.textContent ?? '',
      };
    })()`);
    if (state.ids.includes('checkcall') && state.status !== '您的回合') {
      throw new Error(`玩家可操作时顶部状态不正确：${state.status}`);
    }
    if (state.ids.includes('next')) {
      completed = true;
      break;
    }
    const id = process.env.FORCE_ALLIN && !forcedAllIn && state.ids.includes('allin') ? 'allin'
      : state.ids.includes('checkcall') ? 'checkcall'
      : state.ids.includes('fold') ? 'fold' : null;
    if (id) {
      if (id === 'allin') forcedAllIn = true;
      await evaluate(cdp, `document.querySelector('[data-action=${id}]').click()`);
      actions += 1;
      await sleep(300);
    } else {
      await sleep(150);
    }
  }

  let persistent = true;
  if (completed && process.env.CHECK_NEXT_HAND) {
    const before = await evaluate(cdp, "document.querySelectorAll('.poker-actions .poker-action').length + ':' + document.querySelectorAll('canvas').length");
    await evaluate(cdp, "document.querySelector('[data-action=next]').click()");
    await waitUntil(async () => {
      const state = await evaluate(cdp, "({ ids: [...document.querySelectorAll('.poker-actions .poker-action:not(:disabled)')].map(b => b.dataset.action), hand: document.body.textContent, profiles: Number(document.querySelector('.cs-stage__canvas').dataset.profileCount) })");
      if (state.profiles !== 7) throw new Error(`下一手3D资料卡数量变化：${state.profiles}/7`);
      // 第二手可能在轮到玩家前由 NPC 互相弃牌而自然结束；两种结果都代表流程稳定。
      return state.ids.includes('checkcall') || state.ids.includes('fold') || state.ids.includes('next')
        || state.hand.includes('DEALING…') || state.hand.includes('的回合');
    }, 30000, '下一手未成功启动');
    const after = await evaluate(cdp, "document.querySelectorAll('.poker-actions .poker-action').length + ':' + document.querySelectorAll('canvas').length");
    persistent = before.split(':')[1] === after.split(':')[1];
  }

  cdp.close();
  if (errors.length) throw new Error(`浏览器运行异常：\n${errors.join('\n')}`);
  if (!completed) throw new Error(`90秒内牌局未完成，已执行玩家操作 ${actions} 次`);
  if (!persistent) throw new Error('下一手开始时舞台资产未保持稳定');
  console.log(`✓ 德州${forcedAllIn ? ' All in' : ''}完整一手牌流程通过，玩家操作 ${actions} 次，已出现“下一手”按钮`);
} finally {
  server.kill();
  chrome.kill();
  await sleep(200);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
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
    } else cdp.onEvent?.(message);
  });
  const cdp = {
    onEvent: null,
    async send(method, params = {}) {
      await ready;
      const id = ++sequence;
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      socket.send(JSON.stringify({ id, method, params }));
      return result;
    },
    close() { socket.close(); },
  };
  return cdp;
}

async function checkTopStatus(cdp) {
  const fonts = await evaluate(cdp, `(async () => {
    const chinese = await document.fonts.load('22px "FZFW Zhu"', '您的回合牌局异常请重新载入');
    const english = await document.fonts.load('24px "Octin Sports"', 'DEALING SHOWDOWN PAYOUT');
    return { chinese: chinese.length, english: english.length };
  })()`);
  if (!fonts.chinese || !fonts.english) throw new Error('顶部状态字体未正确加载');

  for (const [width, height] of [[1600, 900], [1047, 869], [2560, 1080], [720, 900]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    const state = await evaluate(cdp, `(() => {
      const el = document.querySelector('.top-status');
      const rect = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      const nav = document.querySelector('.game-nav').getBoundingClientRect();
      return {
        count: document.querySelectorAll('.top-status').length,
        outsideTable: !el.closest('.table'), hidden: el.classList.contains('is-hidden'),
        centered: Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1,
        inside: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
        navClear: rect.top >= nav.bottom || rect.left >= nav.right || rect.right <= nav.left,
        size: css.fontSize, background: css.backgroundColor, shadow: css.filter,
        pointerEvents: css.pointerEvents,
      };
    })()`);
    if (state.count !== 1 || !state.outsideTable || !state.centered || !state.inside
      || !state.navClear || !state.hidden || state.size !== '22px'
      || state.background !== 'rgba(0, 0, 0, 0)' || !state.shadow.includes('drop-shadow')
      || state.pointerEvents !== 'none') {
      throw new Error(`顶部状态布局异常 ${width}×${height}：${JSON.stringify(state)}`);
    }
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  console.log('✓ 顶部状态字体与四种窗口布局检查通过');
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function waitUntil(test, timeout, message) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return;
    await sleep(100);
  }
  throw new Error(message);
}

async function waitFor(url) {
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    try { const response = await fetch(url); if (response.ok) return; } catch { /* retry */ }
    await sleep(100);
  }
  throw new Error(`服务启动超时：${url}`);
}

async function waitForJson(url) {
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    try { const response = await fetch(url); if (response.ok) return response.json(); } catch { /* retry */ }
    await sleep(100);
  }
  throw new Error(`调试端口启动超时：${url}`);
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
