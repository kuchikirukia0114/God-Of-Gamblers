import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBlackjackPlayerOverview, formatBlackjackMoney,
} from '../js/ui/hud/blackjack-player-overview/blackjack-player-overview.js';

function element(tagName = 'div') {
  const classes = new Set();
  const attributes = new Map();
  const node = {
    tagName: tagName.toUpperCase(),
    children: [],
    dataset: {},
    textContent: '',
    src: '',
    alt: '',
    parentElement: null,
    get className() { return [...classes].join(' '); },
    set className(value) {
      classes.clear();
      String(value).split(/\s+/).filter(Boolean).forEach((name) => classes.add(name));
    },
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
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
    replaceChildren(...children) { this.children = []; this.append(...children); },
    querySelector(selector) {
      const className = selector.startsWith('.') ? selector.slice(1) : null;
      return walk(this).find((child) => className && child.classList.contains(className)) ?? null;
    },
    getBoundingClientRect() { return { left: 1, top: 2, width: 60, height: 60 }; },
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    },
  };

  Object.defineProperty(node, 'innerHTML', {
    set(html) {
      if (!html.includes('blackjack-overview__portrait')) return;
      const portrait = element('div'); portrait.className = 'blackjack-overview__portrait';
      const image = element('img');
      image.src = html.match(/<img src="([^"]+)"/)?.[1] ?? '';
      image.alt = html.match(/alt="([^"]+)"/)?.[1] ?? '';
      portrait.appendChild(image);
      const copy = element('div'); copy.className = 'blackjack-overview__copy';
      const balance = element('div'); balance.className = 'blackjack-overview__balance';
      const cards = element('div'); cards.className = 'blackjack-overview__cards';
      const detail = element('div'); detail.className = 'blackjack-overview__detail';
      copy.append(balance, cards, detail);
      this.replaceChildren(portrait, copy);
    },
  });
  return node;
}

function walk(root) {
  return root.children.flatMap((child) => [child, ...walk(child)]);
}

function mount(t) {
  const previous = globalThis.document;
  globalThis.document = { createElement: element };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const host = element();
  const overview = createBlackjackPlayerOverview(host, {
    players: [
      { id: 0, name: '赫敏', balance: 2000, portrait: 'hermione.png' },
      { id: 'self', name: '您', balance: 2000, portrait: 'self.png' },
    ],
  });
  return { host, overview };
}

function playerRow(overview, index) {
  return overview.root.children[0].children[index];
}

function cardNames(container) {
  return container.children.map((image) => image.alt);
}

test('金额按筹码原值显示为美元且玩家顺序保持输入顺序', (t) => {
  const { overview } = mount(t);
  assert.equal(formatBlackjackMoney(20), '$20');
  assert.equal(formatBlackjackMoney(2000), '$2,000');
  assert.deepEqual(
    overview.root.children[0].children.map((row) => row.dataset.playerId),
    ['0', 'self'],
  );
  assert.equal(playerRow(overview, 0).querySelector('.blackjack-overview__balance').textContent, '$2,000');
});

test('下注、思考和动作动画只通过公开接口切换文案与色调', (t) => {
  const { overview } = mount(t);
  const row = playerRow(overview, 1);
  const detail = row.querySelector('.blackjack-overview__detail');

  overview.setBet('self', { balance: 1980, amount: 20, animating: true });
  assert.equal(detail.textContent, '下注 $20');
  assert.equal(row.classList.contains('is-acted'), true);

  overview.setTurn('self', 13, '您');
  assert.equal(detail.textContent, '13 点。轮到您了……');
  assert.equal(row.classList.contains('is-turn'), true);

  overview.setResult('self', { result: 'lose', stake: 20, animating: true });
  assert.equal(detail.textContent, '输掉 $20');
  assert.equal(row.classList.contains('is-acted'), true);
});

test('玩家牌向右追加，荷官补牌向左扩展且底牌可单独翻开', (t) => {
  const { overview } = mount(t);
  overview.beginDealing();

  const playerCards = playerRow(overview, 0).querySelector('.blackjack-overview__cards');
  assert.deepEqual(cardNames(playerCards), ['牌背', '牌背']);
  overview.dealPlayerCard(0, 'H8');
  overview.dealPlayerCard(0, 'C5');
  overview.dealPlayerCard(0, 'SA');
  assert.deepEqual(cardNames(playerCards), ['红桃8', '梅花5', '黑桃A']);
  overview.setBusted(0, 24);
  overview.clearPlayerCards(0);
  assert.deepEqual(cardNames(playerCards), []);
  assert.equal(playerRow(overview, 0).querySelector('.blackjack-overview__detail').textContent, '在 24 点爆牌');

  const dealer = overview.root.children[1];
  overview.dealDealerCard('D10');
  overview.dealDealerCard('H6', { hidden: true });
  assert.deepEqual(cardNames(dealer), ['方块10', '牌背']);
  overview.revealDealerHole('H6');
  overview.dealDealerCard('C2');
  overview.dealDealerCard('S3');
  assert.deepEqual(cardNames(dealer), ['黑桃3', '梅花2', '方块10', '红桃6']);
});
