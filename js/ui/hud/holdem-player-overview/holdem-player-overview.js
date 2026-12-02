const CARD_ROOT = './assets/cards/showdown-gif';
const DEFAULT_BACK = `${CARD_ROOT}/back01.gif`;
const SUIT_NAMES = { S: '黑桃', H: '红桃', D: '方块', C: '梅花' };

/**
 * 德州扑克左下玩家状态 HUD。
 *
 * 玩法层只传入余额、当前街下注、行动和摊牌结果；本模块独占内部 DOM 与样式类。
 */
export function createHoldemPlayerOverview(host, { players } = {}) {
  if (!host) throw new Error('德州玩家概览缺少挂载节点');
  if (!Array.isArray(players) || players.length === 0) throw new Error('德州玩家概览缺少玩家');

  const root = document.createElement('section');
  root.className = 'holdem-overview';
  root.setAttribute('aria-label', '牌桌玩家状态');

  const list = document.createElement('div');
  list.className = 'holdem-overview__players';

  const summary = document.createElement('aside');
  summary.className = 'holdem-overview__summary';
  summary.setAttribute('aria-label', '公共牌与公池');
  const communityCards = document.createElement('div');
  communityCards.className = 'holdem-overview__community-cards';
  communityCards.setAttribute('aria-label', '五张公共牌槽');
  const pot = document.createElement('div');
  pot.className = 'holdem-overview__pot';
  const potLabel = document.createElement('span');
  potLabel.className = 'holdem-overview__pot-label';
  potLabel.textContent = 'Pot';
  const potAmount = document.createElement('span');
  potAmount.className = 'holdem-overview__pot-amount';
  pot.append(potLabel, potAmount);
  summary.append(communityCards, pot);

  root.append(list, summary);
  host.appendChild(root);

  const rows = new Map();
  const states = new Map();
  let boardCards = [];
  let potValue = 0;

  for (const player of players) {
    const id = String(player.id);
    const row = document.createElement('article');
    row.className = 'holdem-overview__player';
    row.dataset.playerId = id;

    const portrait = document.createElement('div');
    portrait.className = 'holdem-overview__portrait';
    const image = document.createElement('img');
    image.src = player.portrait;
    image.alt = player.name;
    portrait.appendChild(image);

    const dealer = document.createElement('span');
    dealer.className = 'holdem-overview__dealer-token';
    const dealerLetter = document.createElement('span');
    dealerLetter.className = 'holdem-overview__dealer-token-letter';
    dealerLetter.textContent = 'D';
    dealer.appendChild(dealerLetter);
    portrait.appendChild(dealer);

    const copy = document.createElement('div');
    copy.className = 'holdem-overview__copy';
    const balance = document.createElement('div');
    balance.className = 'holdem-overview__balance';
    const cards = document.createElement('div');
    cards.className = 'holdem-overview__cards';
    cards.setAttribute('aria-hidden', 'true');
    const detail = document.createElement('div');
    detail.className = 'holdem-overview__detail';
    copy.append(balance, cards, detail);
    row.append(portrait, copy);
    list.appendChild(row);

    rows.set(id, row);
    states.set(id, {
      id,
      name: player.name,
      balance: Number(player.balance) || 0,
      cards: [],
      cardMode: false,
      dealer: false,
      folded: false,
      allIn: false,
      amount: 0,
      text: player.name,
      tone: 'normal',
    });
    renderPlayer(id);
  }
  renderSummary();

  function requireState(id) {
    const key = String(id);
    const state = states.get(key);
    if (!state) throw new Error(`德州玩家概览找不到玩家：${key}`);
    return state;
  }

  function renderPlayer(id) {
    const state = requireState(id);
    const row = rows.get(state.id);
    const balance = row.querySelector('.holdem-overview__balance');
    const cards = row.querySelector('.holdem-overview__cards');
    const detail = row.querySelector('.holdem-overview__detail');

    row.classList.toggle('is-card-mode', state.cardMode);
    row.classList.toggle('is-turn', state.tone === 'turn');
    row.classList.toggle('is-acted', state.tone === 'acted');
    row.classList.toggle('is-folded', state.folded);
    row.classList.toggle('is-all-in', state.allIn);
    row.classList.toggle('is-dealer', state.dealer);

    balance.textContent = formatHoldemMoney(state.balance);
    cards.replaceChildren(...state.cards.map(createCardImage));
    cards.setAttribute('aria-hidden', String(!state.cardMode));
    renderDetail(detail, state.amount, state.text);
  }

  function renderSummary() {
    const slots = [...boardCards];
    while (slots.length < 5) slots.push(null);
    communityCards.replaceChildren(...slots.slice(0, 5).map((cardId) => {
      const image = createCardImage(cardId, 'holdem-overview__community-card');
      if (!cardId) image.alt = '公共牌背面';
      return image;
    }));
    potAmount.textContent = formatHoldemMoney(potValue);
  }

  function resetForHand(balances = {}, dealerId = null) {
    for (const state of states.values()) {
      if (Object.hasOwn(balances, state.id)) state.balance = Number(balances[state.id]) || 0;
      state.cards = [];
      state.cardMode = false;
      state.dealer = dealerId !== null && state.id === String(dealerId);
      state.folded = false;
      state.allIn = false;
      state.amount = 0;
      state.text = state.name;
      state.tone = 'normal';
      renderPlayer(state.id);
    }
    boardCards = [];
    potValue = 0;
    renderSummary();
  }

  function setDealer(id) {
    for (const state of states.values()) {
      state.dealer = id !== null && state.id === String(id);
      renderPlayer(state.id);
    }
  }

  function setBlind(id, amount, label) {
    const state = requireState(id);
    state.amount = Number(amount) || 0;
    state.text = label;
    state.allIn = state.balance <= 0;
    renderPlayer(state.id);
  }

  function dealCommunityCard(cardId) {
    if (boardCards.length >= 5) return;
    boardCards.push(cardId);
    renderSummary();
  }

  function setPot(value) {
    potValue = Number(value) || 0;
    renderSummary();
  }

  function beginDealing() {
    for (const state of states.values()) {
      if (state.folded) continue;
      state.cardMode = false;
      state.cards = [];
      state.tone = 'normal';
      renderPlayer(state.id);
    }
  }

  function dealCard(id, cardId, { hidden = false } = {}) {
    const state = requireState(id);
    state.cards.push(hidden ? null : cardId);
    renderPlayer(state.id);
  }

  function beginStreet() {
    for (const state of states.values()) {
      state.amount = null;
      state.tone = 'normal';
      if (state.folded) state.text = '已弃牌';
      else if (state.allIn) state.text = '已全押';
      else {
        state.amount = 0;
        state.text = state.name;
      }
      renderPlayer(state.id);
    }
  }

  function setTurn(id, amount) {
    const state = requireState(id);
    state.amount = Number(amount) || 0;
    state.text = state.name === '您' ? '轮到您了……' : `轮到${state.name}了……`;
    state.tone = state.name === '您' ? 'turn' : 'acted';
    renderPlayer(state.id);
  }

  function setAction(id, { action, amount = 0, allIn = false, animating = false }) {
    const state = requireState(id);
    state.amount = Number(amount) || 0;
    state.folded = action === 'fold' || state.folded;
    state.allIn = allIn || state.allIn;
    state.text = state.allIn && action !== 'fold' ? '已全押' : ({
      fold: '已弃牌', check: '已过牌', call: '已跟注', bet: '已下注', raise: '已加注',
    }[action] ?? state.text);
    state.tone = animating ? 'acted' : 'normal';
    renderPlayer(state.id);
  }

  function setActionAnimating(id, animating) {
    const state = requireState(id);
    state.tone = animating ? 'acted' : 'normal';
    renderPlayer(state.id);
  }

  function setShowdownWaiting() {
    for (const state of states.values()) {
      state.amount = null;
      state.tone = 'normal';
      if (!state.folded) state.text = '正在等待亮牌……';
      renderPlayer(state.id);
    }
  }

  function revealHand(id, cardIds, handText) {
    const state = requireState(id);
    state.cardMode = true;
    state.cards = [...cardIds];
    state.amount = null;
    state.text = handText;
    state.tone = 'normal';
    renderPlayer(state.id);
  }

  function setShowdownResult(id, handText, amount = 0) {
    const state = requireState(id);
    state.amount = null;
    state.text = amount > 0 ? `${handText}，赢得 ${formatHoldemMoney(amount)}` : handText;
    state.tone = 'normal';
    renderPlayer(state.id);
  }

  function setUncontestedResult(id, amount) {
    const state = requireState(id);
    state.amount = null;
    state.text = `赢得 ${formatHoldemMoney(amount)}`;
    state.tone = 'normal';
    renderPlayer(state.id);
  }

  function setBalance(id, value) {
    const state = requireState(id);
    state.balance = Number(value) || 0;
    renderPlayer(state.id);
  }

  function getPortraitRect(id) {
    return rows.get(String(id))?.querySelector('.holdem-overview__portrait')?.getBoundingClientRect() ?? null;
  }

  function destroy() {
    rows.clear();
    states.clear();
    root.remove();
  }

  return {
    root,
    resetForHand,
    setDealer,
    setBlind,
    beginDealing,
    dealCard,
    dealCommunityCard,
    setPot,
    beginStreet,
    setTurn,
    setAction,
    setActionAnimating,
    setShowdownWaiting,
    revealHand,
    setShowdownResult,
    setUncontestedResult,
    setBalance,
    getPortraitRect,
    destroy,
  };
}

export function formatHoldemMoney(value) {
  return `$${(Number(value) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/** 按已确认的中文口径描述一副最佳五张牌。 */
export function formatHoldemHand(score, { peers = [] } = {}) {
  const ranks = score.kickers.map(rankLabel);
  const sameCore = peers.filter((peer) => peer !== score && peer.category === score.category
    && coreKey(peer) === coreKey(score));
  const extraCount = distinguishingKickerCount(score, sameCore);
  const high = ranks.slice(coreLength(score.category), coreLength(score.category) + extraCount).join('、');
  const highPrefix = high ? `高牌为 ${high} 的` : '';

  switch (score.category) {
    case 8: {
      if (score.kickers[0] === 14) return '皇家同花顺';
      return `高牌为 ${ranks[0]} 的${scoreSuit(score)}同花顺`;
    }
    case 7: return `${highPrefix}四条 ${ranks[0]}`;
    case 6: return `三条 ${ranks[0]} 带一对 ${ranks[1]} 的葫芦`;
    case 5: {
      const count = Math.max(1, distinguishingKickerCount(score, sameCore, 0));
      return `高牌为 ${ranks.slice(0, count).join('、')} 的${scoreSuit(score)}同花`;
    }
    case 4: return `高牌为 ${ranks[0]} 的顺子`;
    case 3: return `${highPrefix}三条 ${ranks[0]}`;
    case 2: return `${highPrefix}两对 ${ranks[0]} 和 ${ranks[1]}`;
    case 1: return `${highPrefix}一对 ${ranks[0]}`;
    default: {
      const count = Math.max(1, distinguishingKickerCount(score, sameCore, 0));
      return `牌面为 ${ranks.slice(0, count).join('、')} 的高牌`;
    }
  }
}

function distinguishingKickerCount(score, peers, start = coreLength(score.category)) {
  if (!peers.length) return start === 0 ? 1 : 0;
  const available = score.kickers.length - start;
  for (let count = 1; count <= available; count += 1) {
    const prefix = score.kickers.slice(start, start + count).join(',');
    if (peers.every((peer) => peer.kickers.slice(start, start + count).join(',') !== prefix)) return count;
  }
  return available;
}

function coreLength(category) {
  if (category === 1 || category === 3 || category === 7) return 1;
  if (category === 2 || category === 6) return 2;
  return 0;
}

function coreKey(score) {
  return score.kickers.slice(0, coreLength(score.category)).join(',');
}

function scoreSuit(score) {
  return SUIT_NAMES[score.best[0]?.[0]] ?? '';
}

function rankLabel(rank) {
  return ({ 14: 'A', 13: 'K', 12: 'Q', 11: 'J' })[rank] ?? String(rank);
}

function renderDetail(detail, amount, text) {
  detail.replaceChildren();
  if (amount !== null) {
    const bet = document.createElement('span');
    bet.className = 'holdem-overview__detail-bet';
    bet.textContent = formatHoldemMoney(amount);
    const separator = document.createElement('span');
    separator.className = 'holdem-overview__detail-separator';
    separator.textContent = '，';
    detail.append(bet, separator);
  }
  detail.append(document.createTextNode(text));
}

function createCardImage(cardId, className = 'holdem-overview__card') {
  const image = document.createElement('img');
  image.className = className;
  image.src = cardId ? cardUrl(cardId) : DEFAULT_BACK;
  image.alt = cardId ? cardLabel(cardId) : '牌背';
  return image;
}

function cardUrl(id) {
  const suit = id[0].toLowerCase();
  const rank = id.slice(1);
  const number = { A: '01', J: '11', Q: '12', K: '13' }[rank] ?? rank.padStart(2, '0');
  return `${CARD_ROOT}/${number}${suit}.gif`;
}

function cardLabel(id) {
  return `${SUIT_NAMES[id[0]] ?? ''}${id.slice(1)}`;
}
