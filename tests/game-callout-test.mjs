import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGameCallout } from '../js/ui/hud/game-callout/game-callout.js';

function element() {
  const classes = new Set();
  const attributes = new Map();
  const properties = new Map();
  return {
    children: [], dataset: {}, textContent: '', parentElement: null, offsetWidth: 100,
    get className() { return [...classes].join(' '); },
    set className(value) {
      classes.clear();
      String(value).split(/\s+/).filter(Boolean).forEach((name) => classes.add(name));
    },
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    style: {
      setProperty: (name, value) => properties.set(name, value),
      removeProperty: (name) => properties.delete(name),
      getPropertyValue: (name) => properties.get(name) ?? '',
    },
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: (name) => attributes.get(name),
    appendChild(child) { this.children.push(child); child.parentElement = this; return child; },
    append(...children) { children.forEach((child) => this.appendChild(child)); },
    replaceChildren(...children) { this.children = []; this.textContent = ''; this.append(...children); },
    getBoundingClientRect: () => ({ left: 500, top: 300, width: 100, height: 50 }),
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    },
  };
}

function mount(t, options) {
  const previous = globalThis.document;
  globalThis.document = { createElement: element };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const played = [];
  const host = element();
  const callout = createGameCallout(host, { play: (id) => played.push(id) }, options);
  t.after(() => callout.destroy());
  return { host, callout, played };
}

test('关键提示HUD创建三个互斥显示层', (t) => {
  const { host, callout } = mount(t);
  assert.equal(host.children[0], callout.root);
  assert.equal(callout.root.children.length, 3);
  assert.deepEqual(callout.root.children.map((node) => node.getAttribute('aria-hidden')), ['true', 'true', 'true']);
});

test('普通行动提示写入姓名动作并计算头像目标', (t) => {
  const { callout } = mount(t);
  const action = callout.root.children[0];
  callout.showAction('赫敏', 'CALLED', { target: { left: 20, top: 30, width: 60, height: 60 } });
  assert.equal(action.children[0].textContent, '赫敏');
  assert.equal(action.children[1].textContent, 'CALLED');
  assert.equal(action.getAttribute('aria-hidden'), 'false');
  assert.equal(action.style.getPropertyValue('--game-callout-target-x'), '-500px');
  callout.hide();
});

test('ALL IN与BLACKJACK使用可集中替换的语义音效', (t) => {
  const { callout, played } = mount(t);
  callout.showAllIn('金妮');
  assert.deepEqual(played, ['game.allin']);
  assert.equal(callout.root.children[1].children[2].textContent, '金妮');

  callout.showBlackjack();
  assert.deepEqual(played, ['game.allin', 'game.blackjack']);
  const headlineWords = callout.root.children[2].children[0].children;
  assert.deepEqual(headlineWords.map((node) => node.textContent), ['BLACK', 'JACK']);
  assert.equal(callout.root.children[1].getAttribute('aria-hidden'), 'true');
  callout.hide();
});

test('连续ALL IN会让上一位快速退场后再播放最新一位', async (t) => {
  const { callout, played } = mount(t);
  const allIn = callout.root.children[1];
  const name = allIn.children[2];

  callout.showAllIn('赫敏');
  assert.equal(name.textContent, '赫敏');
  assert.equal(allIn.classList.contains('is-entering'), true);

  callout.showAllIn('罗恩');
  assert.equal(name.textContent, '赫敏');
  assert.equal(allIn.classList.contains('is-leaving'), true);

  // 旧提示的150ms快速退场完成后，新提示才从头入场并播放自己的音效。
  await new Promise((resolve) => setTimeout(resolve, 170));
  assert.equal(name.textContent, '罗恩');
  assert.equal(allIn.classList.contains('is-entering'), true);
  assert.deepEqual(played, ['game.allin', 'game.allin']);
  callout.hide();
});

test('提示音可按类型设置为null关闭', (t) => {
  const { callout, played } = mount(t, {
    sounds: { action: null, allIn: null, showdown: null, blackjack: null },
  });
  callout.showAllIn('您');
  callout.showBlackjack();
  assert.deepEqual(played, []);
  callout.hide();
});
