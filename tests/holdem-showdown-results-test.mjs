import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHoldemShowdownResults } from '../js/ui/hud/holdem-showdown-results/holdem-showdown-results.js';

function element(tagName = 'div') {
  const classes = new Set();
  const attributes = new Map();
  const styles = new Map();
  return {
    tagName: tagName.toUpperCase(), children: [], textContent: '', src: '', alt: '', offsetWidth: 500,
    get className() { return [...classes].join(' '); },
    set className(value) {
      classes.clear();
      String(value).split(/\s+/).filter(Boolean).forEach((name) => classes.add(name));
    },
    classList: {
      contains: (name) => classes.has(name),
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
    },
    style: { setProperty: (name, value) => styles.set(name, value), getPropertyValue: (name) => styles.get(name) },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name); },
    appendChild(child) { this.children.push(child); return child; },
    append(...children) { children.forEach((child) => this.appendChild(child)); },
    replaceChildren(...children) { this.children = []; this.append(...children); },
    querySelector(selector) {
      const name = selector.startsWith('.') ? selector.slice(1) : '';
      return walk(this).find((child) => child.classList?.contains(name)) ?? null;
    },
    remove() {},
  };
}

function walk(root) {
  return root.children.flatMap((child) => [child, ...walk(child)]);
}

function score(category, kickers) {
  return { category, kickers, best: [] };
}

test('摊牌面板按牌力降序排列、显示赢家奖金并保持到主动隐藏', async (t) => {
  const previous = {
    document: globalThis.document,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  globalThis.document = { createElement: element };
  globalThis.setTimeout = (callback) => { callback(); return 1; };
  globalThis.clearTimeout = () => {};
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => Object.assign(globalThis, previous));

  const host = element();
  const panel = createHoldemShowdownResults(host);
  await panel.show({
    board: ['S9', 'H9', 'S6', 'S4', 'C3'],
    players: [
      { id: 2, name: '罗恩', hole: ['H4', 'D4'], score: score(6, [9, 4]), amount: 0 },
      { id: 1, name: '赫敏', hole: ['D9', 'C9'], score: score(7, [9, 6]), amount: 1780 },
    ],
  });

  const rows = panel.root.children[1].children;
  assert.deepEqual(rows.map((row) => row.children[0].textContent), ['赫敏', '罗恩']);
  assert.equal(rows[0].children[3].textContent, '$0');
  assert.equal(rows[1].children[3].getAttribute('aria-hidden'), 'true');
  assert.equal(panel.root.getAttribute('aria-hidden'), 'false');

  panel.hide();
  assert.equal(panel.root.classList.contains('is-hidden'), true);
  assert.equal(panel.root.getAttribute('aria-hidden'), 'true');
});
