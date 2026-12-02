import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createTopStatus } from '../js/ui/hud/top-status/top-status.js';

function element() {
  const classes = new Set();
  const attributes = new Map();
  return {
    textContent: '',
    children: [],
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
    },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: (name) => attributes.get(name),
    appendChild(child) { this.children.push(child); child.parentElement = this; },
    remove() {
      const host = this.parentElement;
      host.children.splice(host.children.indexOf(this), 1);
      this.parentElement = null;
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
  return { host, status: createTopStatus(host) };
}

test('顶部 HUD 初始隐藏且只创建一个文本节点容器', (t) => {
  const { host, status } = mount(t);
  assert.deepEqual(host.children, [status.el]);
  assert.equal(status.el.textContent, '');
  assert.equal(status.el.classList.contains('is-hidden'), true);
  assert.equal(status.el.getAttribute('aria-hidden'), 'true');
  assert.equal(status.el.getAttribute('role'), 'status');
});

test('show 只显示调用方传入的文字', (t) => {
  const { status } = mount(t);
  status.show('BET', { english: true });
  assert.equal(status.el.textContent, 'BET');
  assert.equal(status.el.lang, 'en');
  assert.equal(status.el.classList.contains('is-english'), true);
  assert.equal(status.el.classList.contains('is-hidden'), false);
  assert.equal(status.el.getAttribute('aria-hidden'), 'false');
});

test('中文和错误样式不会继承上一次英文状态', (t) => {
  const { status } = mount(t);
  status.show('BET', { english: true });
  status.show('牌局异常 · 请重新载入', { error: true });
  assert.equal(status.el.lang, 'zh-CN');
  assert.equal(status.el.classList.contains('is-english'), false);
  assert.equal(status.el.classList.contains('is-error'), true);
});

test('文字通过 textContent 写入', (t) => {
  const { status } = mount(t);
  status.show('<img src=x onerror=alert(1)>');
  assert.equal(status.el.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(status.el.children.length, 0);
});

test('hide 和 destroy 只负责隐藏与移除', (t) => {
  const { host, status } = mount(t);
  status.show('BET');
  status.hide();
  assert.equal(status.el.classList.contains('is-hidden'), true);
  assert.equal(status.el.getAttribute('aria-hidden'), 'true');
  status.destroy();
  assert.equal(host.children.length, 0);
});

test('正式玩法使用独立顶部组件，Blackjack 覆盖下注、玩家回合与异常状态', async () => {
  const holdem = await readFile(new URL('../js/games/holdem/index.js', import.meta.url), 'utf8');
  const blackjack = await readFile(new URL('../js/games/blackjack/index.js', import.meta.url), 'utf8');

  assert.match(holdem, /createTopStatus\(table\.root\)/);
  assert.match(blackjack, /createTopStatus\(table\.root\)/);
  assert.match(blackjack, /topStatus\.show\('BET', \{ english: true \}\)/);
  assert.match(blackjack, /topStatus\.show\('您的回合'\)/);
  assert.match(blackjack, /topStatus\.show\('牌局异常 · 请重新载入'/);
  assert.match(blackjack, /runInsuranceRound\(\)/);
  assert.match(blackjack, /label: '押保险注', sub: 'INSURANCE'/);
  assert.match(blackjack, /label: '等额赔付', sub: 'EVEN MONEY'/);
  assert.match(blackjack, /label: '拒绝', sub: 'DECLINE', tone: 'decline'/);
  assert.match(blackjack, /id: 'double', label: '双倍下注', sub: 'DOUBLE'/);
  assert.match(blackjack, /await toBetting\(\{ betweenRounds: true \}\)/);
  assert.match(blackjack, /roundSettled = betweenRounds/);
  assert.doesNotMatch(blackjack, /id: 'next'/);
  assert.match(blackjack, /showPlayerActions\(\);/);
  assert.match(blackjack, /await toDealerTurn\(\);/);
  assert.match(blackjack, /for \(let seatIndex = 0; seatIndex < 5; seatIndex \+= 1\)/);
  assert.match(blackjack, /if \(seatIndex === 2\)[\s\S]*await playSelfHand\(\)/);
  assert.match(blackjack, /await playNpcHand\(npc\)/);
  assert.doesNotMatch(blackjack, /playNpcHands\(/);
  assert.match(blackjack, /await settleBustImmediately\(selfBankroll, playerCards, playerIds\)/);
  assert.match(blackjack, /await settleBustImmediately\(npc, npc\.cards, npc\.ids\)/);
  assert.match(blackjack, /!owner\.bustSettled && result\.payout === 0/);
  assert.match(blackjack, /dealToPlayer\(\{ doubled: true \}\)/);
  assert.match(blackjack, /dealToNpc\(npc, \{ doubled: true \}\)/);
  assert.match(blackjack, /function doubledCardWorld\(seat\)/);
  assert.match(blackjack, /const secondX = seat\.card\[0\] \+ seat\.cardStep\[0\]/);
  assert.match(blackjack, /const outward = CARD\.height \/ 2/);
  assert.match(blackjack, /return -seat\.yaw \* 180 \/ Math\.PI \+ 90/);
});
