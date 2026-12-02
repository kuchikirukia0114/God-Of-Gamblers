import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createHoldemPlayerOverview, formatHoldemMoney,
} from '../js/ui/hud/holdem-player-overview/holdem-player-overview.js';

function element(tagName = 'div') {
  const classes = new Set();
  const attributes = new Map();
  return {
    tagName: tagName.toUpperCase(), children: [], dataset: {}, textContent: '', src: '', alt: '', parentElement: null,
    get className() { return [...classes].join(' '); },
    set className(value) {
      classes.clear();
      String(value).split(/\s+/).filter(Boolean).forEach((name) => classes.add(name));
    },
    classList: {
      contains: (name) => classes.has(name),
      toggle(name, on) {
        const next = on === undefined ? !classes.has(name) : on;
        if (next) classes.add(name); else classes.delete(name);
        return next;
      },
    },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name); },
    appendChild(child) { this.children.push(child); child.parentElement = this; return child; },
    append(...children) { children.forEach((child) => this.appendChild(child)); },
    replaceChildren(...children) { this.children = []; this.textContent = ''; this.append(...children); },
    querySelector(selector) {
      const className = selector.startsWith('.') ? selector.slice(1) : null;
      return walk(this).find((child) => className && child.classList?.contains(className)) ?? null;
    },
    remove() {},
  };
}

function textNode(text) {
  return { nodeType: 3, textContent: String(text), children: [], parentElement: null };
}

function walk(root) {
  return root.children.flatMap((child) => [child, ...walk(child)]);
}

function visibleText(node) {
  return `${node.textContent}${node.children.map(visibleText).join('')}`;
}

function mount(t) {
  const previous = globalThis.document;
  globalThis.document = { createElement: element, createTextNode: textNode };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const host = element();
  const overview = createHoldemPlayerOverview(host, {
    players: [
      { id: 1, name: '赫敏', balance: 2000, portrait: 'hermione.png' },
      { id: 0, name: '您', balance: 2000, portrait: 'self.png' },
    ],
  });
  return overview;
}

function row(overview, index) {
  return overview.root.children[0].children[index];
}

function cardNames(container) {
  return container.children.map((image) => image.alt);
}

test('德州金额不显示小数且保持输入玩家顺序', (t) => {
  const overview = mount(t);
  assert.equal(formatHoldemMoney(20), '$20');
  assert.equal(formatHoldemMoney(2000), '$2,000');
  assert.deepEqual(overview.root.children[0].children.map((item) => item.dataset.playerId), ['1', '0']);
});

test('盲注、回合和行动使用当前街累计金额', (t) => {
  const overview = mount(t);
  const hermione = row(overview, 0);
  const detail = hermione.querySelector('.holdem-overview__detail');
  overview.setBlind(1, 2, '小盲注');
  assert.equal(visibleText(detail), '$2，小盲注');
  overview.beginDealing();
  overview.setTurn(1, 2);
  assert.equal(visibleText(detail), '$2，轮到赫敏了……');
  overview.setAction(1, { action: 'call', amount: 4 });
  assert.equal(visibleText(detail), '$4，已跟注');
  overview.setAction(1, { action: 'raise', amount: 20 });
  assert.equal(visibleText(detail), '$20，已加注');
});

test('弃牌和全押进入下一街后不再显示金额', (t) => {
  const overview = mount(t);
  const folded = row(overview, 0).querySelector('.holdem-overview__detail');
  const allIn = row(overview, 1).querySelector('.holdem-overview__detail');
  overview.setAction(1, { action: 'fold', amount: 25 });
  overview.setAction(0, { action: 'raise', amount: 10, allIn: true });
  assert.equal(visibleText(folded), '$25，已弃牌');
  assert.equal(visibleText(allIn), '$10，已全押');
  overview.beginStreet();
  assert.equal(visibleText(folded), '已弃牌');
  assert.equal(visibleText(allIn), '已全押');
});

test('摊牌逐位更新牌型并在结算时追加合计奖金', (t) => {
  const overview = mount(t);
  const detail = row(overview, 0).querySelector('.holdem-overview__detail');
  overview.beginDealing();
  overview.setShowdownWaiting();
  assert.equal(visibleText(detail), '正在等待亮牌……');
  overview.revealHand(1, ['SA', 'S10'], '高牌为 A 的黑桃同花');
  assert.equal(visibleText(detail), '高牌为 A 的黑桃同花');
  overview.setShowdownResult(1, '高牌为 A 的黑桃同花', 100);
  assert.equal(visibleText(detail), '高牌为 A 的黑桃同花，赢得 $100');
  overview.setUncontestedResult(1, 80);
  assert.equal(visibleText(detail), '赢得 $80');
});

test('右上公共牌区保持五个槽并随发牌逐张更新，Pot可独立刷新', (t) => {
  const overview = mount(t);
  const summary = overview.root.children[1];
  const community = summary.querySelector('.holdem-overview__community-cards');
  const pot = summary.querySelector('.holdem-overview__pot-amount');

  assert.deepEqual(cardNames(community), [
    '公共牌背面', '公共牌背面', '公共牌背面', '公共牌背面', '公共牌背面',
  ]);
  assert.equal(pot.textContent, '$0');

  overview.setPot(60);
  overview.dealCommunityCard('H9');
  overview.dealCommunityCard('SA');
  assert.equal(pot.textContent, '$60');
  assert.deepEqual(cardNames(community), ['红桃9', '黑桃A', '公共牌背面', '公共牌背面', '公共牌背面']);

  overview.resetForHand({ 0: 2000, 1: 2000 }, 1);
  assert.equal(pot.textContent, '$0');
  assert.deepEqual(cardNames(community), [
    '公共牌背面', '公共牌背面', '公共牌背面', '公共牌背面', '公共牌背面',
  ]);
});
