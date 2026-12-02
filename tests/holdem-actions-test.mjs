import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHoldemActions } from '../js/ui/hud/holdem-actions/holdem-actions.js';

function element(tagName = 'div') {
  const classes = new Set();
  const attributes = new Map();
  const listeners = new Map();
  return {
    tagName: tagName.toUpperCase(),
    children: [],
    dataset: {},
    disabled: false,
    textContent: '',
    className: '',
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
    },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: (name) => attributes.get(name),
    appendChild(child) { this.children.push(child); child.parentElement = this; },
    append(...children) { children.forEach((child) => this.appendChild(child)); },
    replaceChildren(...children) {
      this.children = [];
      this.append(...children);
    },
    addEventListener(type, listener) { listeners.set(type, listener); },
    click() { listeners.get('click')?.(); },
    remove() {
      const host = this.parentElement;
      host.children.splice(host.children.indexOf(this), 1);
    },
  };
}

function mount(t) {
  const previous = globalThis.document;
  globalThis.document = { createElement: element };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const host = element();
  return { host, actions: createHoldemActions(host, null) };
}

test('初始隐藏且只创建德州独立按钮容器', (t) => {
  const { host, actions } = mount(t);
  assert.deepEqual(host.children, [actions.root]);
  assert.equal(actions.root.className, 'poker-actions');
  assert.equal(actions.root.classList.contains('is-hidden'), true);
  assert.equal(actions.root.children[0].className, 'poker-actions__row');
});

test('渲染原型四按钮并保留动作 id 和禁用状态', (t) => {
  const { actions } = mount(t);
  actions.set([
    { id: 'fold', label: '弃牌', sub: 'FOLD' },
    { id: 'checkcall', label: '跟注 40', sub: 'CALL' },
    { id: 'raise', label: '加注', sub: 'RAISE 80+', disabled: true },
    { id: 'allin', label: '全下', sub: 'ALL IN 2260' },
  ], () => {});

  const buttons = actions.root.children[0].children;
  assert.deepEqual(buttons.map((button) => button.dataset.action), [
    'fold', 'checkcall', 'raise', 'allin',
  ]);
  assert.deepEqual(buttons.map((button) => button.children[0].textContent), [
    '弃牌', '跟注 40', '加注', '全下',
  ]);
  assert.equal(buttons[2].disabled, true);
  assert.equal(actions.root.classList.contains('is-hidden'), false);
});

test('保险按钮保留两行文案与独立银铁色调', (t) => {
  const { actions } = mount(t);
  actions.set([
    { id: 'insurance', label: '押保险注', sub: 'INSURANCE', tone: 'insurance' },
    { id: 'decline-insurance', label: '拒绝', sub: 'DECLINE', tone: 'decline' },
  ], () => {});

  const [insurance, decline] = actions.root.children[0].children;
  assert.match(insurance.className, /(?:^|\s)poker-action--insurance(?:\s|$)/);
  assert.equal(insurance.children[0].textContent, '押保险注');
  assert.equal(insurance.children[1].textContent, 'INSURANCE');
  assert.match(decline.className, /(?:^|\s)poker-action--decline(?:\s|$)/);
  assert.equal(decline.children[0].textContent, '拒绝');
  assert.equal(decline.children[1].textContent, 'DECLINE');
});

test('点击只回传动作 id，禁用按钮不触发', (t) => {
  const { actions } = mount(t);
  const received = [];
  actions.set([
    { id: 'fold', label: '弃牌', sub: 'FOLD' },
    { id: 'raise', label: '加注', sub: 'RAISE', disabled: true },
  ], (id) => received.push(id));

  const [fold, raise] = actions.root.children[0].children;
  fold.click();
  raise.click();
  assert.deepEqual(received, ['fold']);
});

test('隐藏动作只隐藏按钮内容并保留原布局槽位', (t) => {
  const { actions } = mount(t);
  actions.set([
    { id: 'hit', label: '要牌', sub: 'HIT' },
    { id: 'stand', label: '停牌', sub: 'STAND' },
    { id: 'double', label: '双倍下注', sub: 'DOUBLE' },
  ], () => {});

  const button = actions.buttonFor('double');
  actions.setSlotVisible('double', false);
  assert.equal(button.classList.contains('is-slot-hidden'), true);
  assert.equal(button.getAttribute('aria-hidden'), 'true');
  assert.equal(button.disabled, true);
  assert.equal(actions.root.children[0].children.length, 3);
});


test('加注按钮同步展开状态，重绘和清空时通知附属浮层收口', (t) => {
  const { actions } = mount(t);
  let resets = 0;
  actions.onReset(() => { resets += 1; });

  actions.set([{ id: 'raise', label: '加注', sub: 'RAISE 80+' }], () => {});
  const raise = actions.buttonFor('raise');
  assert.equal(raise.getAttribute('aria-expanded'), 'false');

  actions.setExpanded('raise', true);
  assert.equal(raise.classList.contains('is-open'), true);
  assert.equal(raise.getAttribute('aria-expanded'), 'true');

  actions.clear();
  assert.equal(resets, 2);
  assert.equal(actions.buttonFor('raise'), null);
});

test('只有下一手操作集提升到结算暗幕上方', (t) => {
  const { actions } = mount(t);
  actions.set([{ id: 'next', label: '下一手', sub: 'NEXT HAND' }], () => {});
  assert.equal(actions.root.classList.contains('has-next-hand'), true);

  actions.set([{ id: 'fold', label: '弃牌', sub: 'FOLD' }], () => {});
  assert.equal(actions.root.classList.contains('has-next-hand'), false);

  actions.set([{ id: 'next', label: '下一手', sub: 'NEXT HAND' }], () => {});
  actions.clear();
  assert.equal(actions.root.classList.contains('has-next-hand'), false);
});


test('clear 清空并隐藏，destroy 移除组件', (t) => {
  const { host, actions } = mount(t);
  actions.set([{ id: 'start', label: '开始游戏', sub: 'START' }], () => {});
  actions.clear();
  assert.equal(actions.root.children[0].children.length, 0);
  assert.equal(actions.root.classList.contains('is-hidden'), true);
  actions.destroy();
  assert.equal(host.children.length, 0);
});
