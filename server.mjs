/**
 * 极简静态服务器，零依赖。
 *
 * ES Module 和 fetch 不能从 file:// 正常运行，所以提供这个启动器。
 * 只服务 casino2d/ 自己，不再挂载任何外部目录。不会碰旧 casino/。
 */

import http from 'node:http';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { startPathOf } from './js/games/registry.mjs';
import { handleModelProxy } from './tools/model-proxy.mjs';

// fileURLToPath(new URL('.', ...)) 在 Windows 下带末尾反斜杠。
// 后面的安全校验会自己拼 path.sep；先 resolve 去掉尾斜杠，
// 否则会拿 `casino2d\\` 去匹配 `casino2d\index.html`，把正常请求误判成越界。
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PORT = Number(process.env.CASINO_PORT ?? 8890);

/**
 * 自动化脚本（截图、自检）需要一个不抢焦点的服务器，
 * 所以允许用 CASINO_NO_OPEN=1 关掉「启动后自动打开浏览器」。
 */
const NO_OPEN = process.env.CASINO_NO_OPEN === '1';

/**
 * 外部只读挂载点：已全部取消。
 *
 * 麻将素材一度放在 casino2d/ 外面，通过 /baked 与 /raw 读取。
 * 但外部目录会被随手清理，正式依赖挂在那里太脆。
 * 现在模型、贴图、HDR 全部固化在 assets/mahjong/ 内，用相对路径直接取。
 *
 * 保留这张空表和下面的查找逻辑，是为了将来临时挂调试目录时改一行就行。
 */
const MOUNTS = {
  '/raw-audio/': resolve(ROOT, '../素材/Audio'),
};

// 玩法注册表见 js/games/registry.mjs：UNO 指向独立的 uno.html，其余走 ?game=
const requestedGame = process.argv.find(arg => arg.startsWith('--game='))?.slice(7);
const START_PATH = startPathOf(requestedGame);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.hdr': 'image/vnd.radiance',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.jpeg': 'image/jpeg',
  // 和室、麻将牌等外部模型
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/api/model-proxy') return await handleModelProxy(req, res);

    // 供「大镖客UI音效试听.html」直接读写配装方案到 casino2d/html示例/音效配装选择.json
    if (pathname === '/api/sound-picks') {
      const picksFile = resolve(ROOT, 'html示例/音效配装选择.json');
      const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      };
      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders).end();
        return;
      }
      if (req.method === 'GET') {
        try {
          const data = await readFile(picksFile, 'utf-8');
          res.writeHead(200, { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' }).end(data);
        } catch {
          res.writeHead(404, { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' }).end('{}');
        }
        return;
      }
      if (req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const raw = Buffer.concat(chunks).toString('utf-8');
        const parsed = JSON.parse(raw);
        await writeFile(picksFile, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
        res.writeHead(200, { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' }).end('{"ok":true}');
        return;
      }
    }

    // 先看是不是外部挂载点；不是才当成 casino2d/ 内的文件
    const mount = Object.entries(MOUNTS).find(([prefix]) => pathname.startsWith(prefix));
    const base = mount ? mount[1] : ROOT;
    const rel = mount
      ? pathname.slice(mount[0].length)
      : pathname.replace(/^\/+/, '') || 'index.html';

    let file = resolve(base, rel.replace(/^[/\\]+/, ''));

    // 阻止 ../ 逃出各自的根目录
    if (file !== base && !file.startsWith(base + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    const info = await stat(file);
    if (info.isDirectory()) file = join(file, 'index.html');

    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});

// 重复双击启动脚本时，第二个进程会遇到端口已占用。
// 这不是故障：说明牌桌已经在运行。直接打开现有页面并正常退出即可。
server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    const url = `http://127.0.0.1:${PORT}${START_PATH}`;
    console.log(`Casino 2D is already running: ${url}`);
    exec(`start "" "${url}"`, () => process.exit(0));
    return;
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}${START_PATH}`;
  console.log(`赌博达人 2D 已启动：${url}`);
  if (!NO_OPEN) exec(`start "" "${url}"`);
});
