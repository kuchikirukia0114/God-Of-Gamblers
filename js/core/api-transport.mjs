const proxyUrl = new URL('../../api/model-proxy', import.meta.url);

export async function fetchModelApi(endpoint, options = {}) {
  if (proxyUrl.origin !== globalThis.location?.origin) throw new Error('请从「进场.bat」打开游戏后使用本地代理。');
  let response;
  try {
    response = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Casino2d-Proxy': '1' },
      body: JSON.stringify({ url: String(endpoint), method: options.method ?? 'GET', headers: Object.fromEntries(new Headers(options.headers)), body: options.body }),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('无法连接 Casino2d 本地代理，请确认启动窗口仍开着。');
  }
  if (response.headers.get('x-casino2d-proxy') !== '1') {
    throw new Error('本地代理不可用，请关闭旧的「进场.bat」窗口后重新启动。');
  }
  if (response.headers.get('x-casino2d-proxy-error') === '1') {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message || '本地代理转发失败。');
  }
  return response;
}
