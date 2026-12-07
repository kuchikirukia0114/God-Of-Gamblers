import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const localhost = new Set(['127.0.0.1', 'localhost', '[::1]']);
const forwardedHeaders = ['accept', 'content-type', 'authorization', 'x-api-key', 'anthropic-version', 'anthropic-dangerous-direct-browser-access', 'x-goog-api-key'];
const redirectCodes = new Set([301, 302, 303, 307, 308]);

class ProxyError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function sameLocalOrigin(req) {
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)) return false;
  if (req.headers['x-casino2d-proxy'] !== '1' || !req.headers.origin || !req.headers.host) return false;
  try {
    const origin = new URL(req.headers.origin);
    return origin.protocol === 'http:' && localhost.has(origin.hostname) && origin.host === req.headers.host
      && origin.origin === req.headers.origin && Number(origin.port || 80) === req.socket.localPort;
  } catch { return false; }
}

function apiEndpoint(input, localPort) {
  let url;
  try { url = new URL(input); } catch { throw new ProxyError(400, '代理目标不是有效的 API URL。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new ProxyError(400, '只支持 HTTP(S) API，且网址不能包含账号密码。');
  if (localhost.has(url.hostname) && Number(url.port || (url.protocol === 'https:' ? 443 : 80)) === localPort) {
    throw new ProxyError(400, 'API 地址不能指向 Casino2d 启动服务本身。');
  }
  url.hash = '';
  return url;
}

export async function handleModelProxy(req, res, send = fetch) {
  if (!sameLocalOrigin(req)) {
    res.writeHead(403).end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' }).end();
    return;
  }
  const controller = new AbortController();
  const abort = () => { if (!res.writableFinished) controller.abort(); };
  res.once('close', abort);
  res.setHeader('x-casino2d-proxy', '1');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let request;
    try { request = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw new ProxyError(400, '本地代理请求格式无效。'); }
    const method = request?.method;
    if (!['GET', 'POST'].includes(method) || typeof request?.url !== 'string' || (method === 'POST' && typeof request.body !== 'string')) {
      throw new ProxyError(400, '本地代理只接受拉模型和生成请求。');
    }
    let url = apiEndpoint(request.url, req.socket.localPort);
    const headers = new Headers();
    for (const name of forwardedHeaders) if (typeof request.headers?.[name] === 'string') headers.set(name, request.headers[name]);
    let upstream;
    let currentMethod = method;
    for (let hops = 0; ; hops++) {
      upstream = await send(url, {
        method: currentMethod, headers, signal: controller.signal, redirect: 'manual',
        ...(currentMethod === 'POST' ? { body: request.body } : {}),
      });
      const location = upstream.headers.get('location');
      if (!redirectCodes.has(upstream.status) || !location) break;
      void upstream.body?.cancel().catch(() => {});
      if (hops >= 5) throw new ProxyError(502, 'API 重定向过多，请填写最终端点。');
      const next = apiEndpoint(new URL(location, url), req.socket.localPort);
      if (next.origin !== url.origin) throw new ProxyError(502, 'API 重定向到了另一站点。为避免转发密钥，请直接填写最终端点。');
      if (upstream.status === 303 || ([301, 302].includes(upstream.status) && currentMethod === 'POST')) currentMethod = 'GET';
      url = next;
    }
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res);
    else res.end();
  } catch (error) {
    if (controller.signal.aborted || res.destroyed) return;
    if (res.headersSent) { res.destroy(); return; }
    res.setHeader('x-casino2d-proxy-error', '1');
    res.writeHead(error.status || 502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: { message: error instanceof ProxyError ? error.message : '本地代理连不上 API，请检查地址、网络或证书。' } }));
  } finally {
    res.removeListener('close', abort);
  }
}
