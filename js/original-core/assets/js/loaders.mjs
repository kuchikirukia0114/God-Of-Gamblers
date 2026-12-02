/**
 * 具体资源类型的加载实现。
 *
 * 统一约定：失败一律抛异常，由上层决定是兜底还是报错。
 * 本文件不做任何兜底决策。
 */

/** 超时包装：网络卡住时不能让整个启动流程无限等下去 */
function withTimeout(promise, ms, label) {
  if (!ms) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`加载超时（${ms}ms）：${label}`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** 图片。用 Image 而不是 fetch，因为它能直接给 three.js 做纹理 */
export function loadImage(url, { timeout = 20000 } = {}) {
  return withTimeout(
    new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`图片加载失败：${url}`));
      img.src = url;
    }),
    timeout,
    url,
  );
}

/** 位图。能在 worker 线程解码，不阻主线程；不支持则退回 Image */
export async function loadBitmap(url, opts) {
  if (typeof createImageBitmap !== 'function') return loadImage(url, opts);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}：${url}`);
  return createImageBitmap(await res.blob());
}

/** JSON */
export async function loadJson(url, { timeout = 20000 } = {}) {
  const res = await withTimeout(fetch(url), timeout, url);
  if (!res.ok) throw new Error(`HTTP ${res.status}：${url}`);
  return res.json();
}

/** 文本 */
export async function loadText(url, { timeout = 20000 } = {}) {
  const res = await withTimeout(fetch(url), timeout, url);
  if (!res.ok) throw new Error(`HTTP ${res.status}：${url}`);
  return res.text();
}

/** ArrayBuffer（音频解码前的原始数据） */
export async function loadBuffer(url, { timeout = 30000 } = {}) {
  const res = await withTimeout(fetch(url), timeout, url);
  if (!res.ok) throw new Error(`HTTP ${res.status}：${url}`);
  return res.arrayBuffer();
}
