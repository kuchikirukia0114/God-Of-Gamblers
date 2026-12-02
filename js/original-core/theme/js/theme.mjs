/**
 * 主题服务实现。
 *
 * 一份主题同时服务三个消费方：
 *   1. CSS   → 写入 :root 的 --cs-color-* 变量
 *   2. JS    → theme.get().color.felt（three.js 材质 / Canvas 绘制）
 *   3. 事件  → theme:changed
 */

import { applyCssVariables } from './css-bridge.mjs';

export function createThemeService({ log, bus, themes, initial }) {
  const registry = new Map(themes.map((t) => [t.id, t]));
  const listeners = new Set();

  let current = null;

  function use(id) {
    const next = registry.get(id);
    if (!next) {
      throw new Error(
        `[theme] 未知主题 "${id}"，已注册：${[...registry.keys()].join(', ')}`,
      );
    }
    if (current?.id === id) return current;

    const prev = current;
    current = next;
    applyCssVariables(next);

    log.info(`主题 → ${next.name}（${next.id}）`);
    bus.emit('theme:changed', { theme: next, previous: prev });
    for (const fn of listeners) {
      try {
        fn(next, prev);
      } catch (err) {
        log.error('onChange 回调异常', err);
      }
    }
    return current;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function register(theme) {
    if (registry.has(theme.id)) {
      throw new Error(`[theme] 主题 "${theme.id}" 重复注册`);
    }
    registry.set(theme.id, theme);
  }

  use(initial);

  return {
    get: () => current,
    use,
    onChange,
    register,
    list: () => [...registry.values()].map((t) => ({ id: t.id, name: t.name })),
  };
}
