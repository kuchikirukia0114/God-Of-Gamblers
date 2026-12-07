// 仅保存在当前页面；按玩法和角色隔离，不保存请求参数、密钥或请求头。
const latest = new Map();
const pending = new Map();
const emit = () => window.dispatchEvent(new Event('casino2d-model-output-changed'));
const keyFor = (game, agentId) => JSON.stringify([game, agentId]);

export function readModelOutput(game, agentId) {
  return latest.get(keyFor(game, agentId));
}

export function readPendingModelRequest(game, agentId) {
  return pending.get(keyFor(game, agentId))?.findLast((request) => !request.controller.signal.aborted);
}

export function trackModelRequest(game, agentId, controller, kind) {
  const key = keyFor(game, agentId);
  const requests = pending.get(key) ?? [];
  const request = { controller, kind, cancel: () => controller.abort() };
  requests.push(request);
  pending.set(key, requests);
  controller.signal.addEventListener('abort', emit, { once: true });
  emit();
  return () => {
    controller.signal.removeEventListener('abort', emit);
    const index = requests.indexOf(request);
    if (index < 0) return;
    requests.splice(index, 1);
    if (!requests.length) pending.delete(key);
    emit();
  };
}

export function beginModelOutput(game, agentId) {
  const key = keyFor(game, agentId);
  let current = { text: '', error: '', status: '等待模型回复' };
  latest.set(key, current);
  emit();
  return (patch) => {
    // 若新回合已经开始，旧请求不能覆盖最新输出。
    if (latest.get(key) !== current) return;
    current = { ...current, ...patch };
    latest.set(key, current);
    emit();
  };
}
