import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const exe = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(existsSync);
assert(exe, 'Chrome/Edge required');

const userDataDir = resolve(tmpdir(), 'uno-photo-' + Date.now());
const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, CASINO_PORT: '8918', CASINO_NO_OPEN: '1' }, stdio: 'ignore' });
const browser = spawn(exe, ['--headless=new', '--remote-debugging-port=9358', `--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disk-cache-size=1', '--enable-unsafe-swiftshader', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });

let ws;
try {
  let targets;
  for (let i = 0; i < 70; i++) {
    try { targets = await (await fetch('http://127.0.0.1:9358/json')).json(); break; } catch {}
    await sleep(150);
  }
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map(), errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m.result); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
  });
  const call = (method, params = {}) => new Promise(r => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await call('Page.enable');
  await call('Runtime.enable');

  let serving = false;
  for (let i = 0; i < 100; i++) {
    try { serving = (await fetch('http://127.0.0.1:8918/uno.html')).ok; } catch {}
    if (serving) break;
    await sleep(150);
  }
  assert(serving, 'Test server ready');

  async function verifyScene(sceneName, faceDownFile, revealedFile) {
    await call('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('Casino2d.uno.display', JSON.stringify({ scene: '${sceneName}' }));`,
    });
    await call('Page.navigate', { url: 'http://127.0.0.1:8918/uno.html' });
    let ready = false;
    for (let i = 0; i < 180; i++) {
      ready = await ev('window.__unoReady===true');
      const bootError = await ev('window.__unoError');
      assert(!bootError, `UNO boot error: ${bootError}`);
      if (ready) break;
      await sleep(250);
    }
    assert(ready, `UNO ready (${sceneName})`);
    assert.equal(await ev('window.__unoRoom.sceneId'), sceneName);

    // 先等待四张照片牌全部落下但尚未翻面（处于 flipPause 阶段）截取 UNO 牌背图
    for (let i = 0; i < 60; i++) {
      const allDown = await ev(`(() => {
        const root = window.__unoRoom.scene.getObjectByName('uno-cards-on-original-table');
        const cards = root.children.filter(x => x.name.startsWith('uno-avatar-seat-'));
        return cards.length === 4 && cards.every(x => x.visible && Math.abs(x.position.y - 0.4514) < 0.002 && x.userData.flipAngle > 2.5);
      })()`);
      if (allDown) {
        const backShot = await call('Page.captureScreenshot', { format: 'png' });
        await writeFile(resolve(root, faceDownFile), Buffer.from(backShot.data, 'base64'));
        break;
      }
      await sleep(50);
    }

    // 再等待四张桌面照片牌完成翻面
    let settled = false;
    for (let i = 0; i < 80; i++) {
      settled = await ev('window.__uno.table().portraits.every(p => p.revealed && !p.animating && p.flip === 0)');
      if (settled) break;
      await sleep(150);
    }
    assert(settled, `Four photo cards settled in ${sceneName}`);

    const check = () => ev(`(() => {
      const root = window.__unoRoom.scene.getObjectByName('uno-cards-on-original-table');
      return root.children.filter(x => x.name.startsWith('uno-avatar-seat-')).map(x => ({
        seat: x.userData.seat,
        visible: x.visible,
        revealed: x.userData.revealed,
        animating: x.userData.animating,
        flip: x.userData.flipAngle,
        position: x.position.toArray(),
        rotation: [x.rotation.x, x.rotation.y, x.rotation.z],
        width: x.userData.width,
        height: x.userData.height,
        children: x.children.length,
      }));
    })()`);

    const before = await check();
    assert.equal(before.length, 4, 'Four seats have tabletop photo cards');
    assert(before.every(p => p.visible && p.revealed && !p.animating && p.flip === 0 && p.children === 2), JSON.stringify(before));
    assert(before.every(p => Math.abs(p.position[1] - 0.4514) < 0.001), 'Photo cards lie flat on tabletop');
    assert.equal(await ev(`document.querySelectorAll('.uno-seat-avatar,.uno-seat-avatars').length`), 0, 'No 2D avatar overlay');

    await sleep(200);
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(root, revealedFile), Buffer.from(shot.data, 'base64'));

    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 850, y: 420, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 940, y: 450, button: 'left', buttons: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 940, y: 450, button: 'left', clickCount: 1 });
    assert.deepEqual(await check(), before, '3D photo cards keep their tabletop pose during head turn');
    await ev(`document.querySelector('[data-view="seat"]').click()`);
    assert.deepEqual(await check(), before, '3D photo card pose stable after reset');
  }

  await verifyScene('stranger-props', '_shots/uno-portraits-back.png', '_shots/uno-portraits.png');
  await verifyScene('private', '_shots/uno-private-portraits-back.png', '_shots/uno-private-portraits.png');

  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log('PASS four tabletop photo cards (drop + flip) in both stranger-props and private scenes; screenshots saved.');
} finally {
  ws?.close();
  browser.kill();
  server.kill();
  await sleep(200);
  await rm(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}
