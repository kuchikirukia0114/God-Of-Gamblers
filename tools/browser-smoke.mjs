import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8890;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, '_shots');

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

await mkdir(SHOTS, { recursive: true });

const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, stdio: 'ignore' });
try {
  await waitFor(`${BASE}/`);

  for (const game of ['blackjack', 'holdem']) {
    const profile = path.join(os.tmpdir(), `casino2d-${game}-${Date.now()}`);
    const shot = path.join(SHOTS, `${game}.png`);
    const domFile = path.join(SHOTS, `${game}.html`);

    const result = await run(browser, [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1600,900',
      '--hide-scrollbars',
      '--virtual-time-budget=7000',
      `--user-data-dir=${profile}`,
      `--screenshot=${shot}`,
      '--dump-dom',
      `${BASE}/?game=${game}`,
    ]);

    await BunOrNodeWrite(domFile, result.stdout);
    const dom = result.stdout;
    const checks = {
      table: dom.includes('class="table"'),
      chat: dom.includes('class="table-chat"'),
      chatComposer: dom.includes('class="table-chat__composer"'),
      seats: (dom.match(/class="seat"/g) ?? []).length,
      profiles: Number(dom.match(/data-profile-count="(\d+)"/)?.[1] ?? 0),
      profileImages: Number(dom.match(/data-profile-images-loaded="(\d+)"/)?.[1] ?? 0),
      profileImagesLoaded: !dom.includes('data-profile-image-error="true"'),
      bottomActions: game !== 'holdem' || dom.includes('class="poker-actions'),
      noFatal: !dom.includes('牌桌启动失败'),
      webgl: dom.includes('class="cs-stage__canvas"'),
      nav: dom.includes('class="game-nav__group"'),
      navSound: dom.includes('class="game-nav__sound"'),
      navSettings: dom.includes('class="game-nav__settings"'),
      navNoGold: !dom.includes('game-nav__brand'),
      holdemStart: game !== 'holdem' || dom.includes('data-action="start"') && dom.includes('开始游戏'),
    };

    console.log(`${game}:`, checks, `screenshot=${path.relative(ROOT, shot)}`);
    if (!checks.table || !checks.chat || !checks.chatComposer || !checks.bottomActions || !checks.noFatal ||
        !checks.webgl || !checks.nav || !checks.navSound || !checks.navSettings ||
        !checks.navNoGold || !checks.holdemStart ||
        (game === 'holdem' && (checks.profiles !== 7 || checks.profileImages < 7 ||
          !checks.profileImagesLoaded))) {
      console.error(result.stderr);
      process.exitCode = 1;
    }

    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
  }
} finally {
  server.kill();
}

function run(exe, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

async function waitFor(url) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* 继续等 */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('服务器启动超时');
}

async function BunOrNodeWrite(file, content) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(file, content, 'utf8');
}
