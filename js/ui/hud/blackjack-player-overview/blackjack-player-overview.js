const CARD_ROOT = './assets/cards/showdown-gif';
const DEFAULT_BACK = `${CARD_ROOT}/back01.gif`;

/**
 * 21 点全桌状态 HUD。
 *
 * 本模块独占左下玩家列表和右上荷官牌区的 DOM。玩法层只传入语义状态，
 * 不应查询或修改组件内部节点与 CSS 类。
 */
export function createBlackjackPlayerOverview(host, { players } = {}) {
  if (!host) throw new Error('21点玩家概览缺少挂载节点');
  if (!Array.isArray(players) || players.length === 0) throw new Error('21点玩家概览缺少玩家');

  const root = document.createElement('section');
  root.className = 'blackjack-overview';
  root.setAttribute('aria-label', '21点玩家状态');

  const list = document.createElement('div');
  list.className = 'blackjack-overview__players';

  const dealer = document.createElement('aside');
  dealer.className = 'blackjack-overview__dealer is-hidden';
  dealer.setAttribute('aria-label', '荷官手牌');

  root.append(list, dealer);
  host.appendChild(root);

  const rows = new Map();
  const states = new Map();

  for (const player of players) {
    const row = document.createElement('article');
    row.className = 'blackjack-overview__player';
    row.dataset.playerId = String(player.id);
    row.innerHTML = `
      <div class="blackjack-overview__portrait">
        <img src="${player.portrait}" alt="${player.name}">
      </div>
      <div class="blackjack-overview__copy">
        <div class="blackjack-overview__balance"></div>
        <div class="blackjack-overview__cards" aria-hidden="true"></div>
        <div class="blackjack-overview__detail"></div>
      </div>
    `;
    list.appendChild(row);
    rows.set(String(player.id), row);
    states.set(String(player.id), {
      id: String(player.id),
      name: player.name,
      balance: Number(player.balance) || 0,
      cards: [],
      cardMode: false,
      handCleared: false,
      detail: '等待下注……',
      tone: 'normal',
    });
    renderPlayer(String(player.id));
  }

  let dealerCards = [];
  let dealerVisible = false;

  function requireState(id) {
    const key = String(id);
    const state = states.get(key);
    if (!state) throw new Error(`21点玩家概览找不到玩家：${key}`);
    return state;
  }

  function renderPlayer(id) {
    const state = requireState(id);
    const row = rows.get(String(id));
    const balance = row.querySelector('.blackjack-overview__balance');
    const cards = row.querySelector('.blackjack-overview__cards');
    const detail = row.querySelector('.blackjack-overview__detail');

    row.classList.toggle('is-card-mode', state.cardMode);
    row.classList.toggle('is-turn', state.tone === 'turn');
    row.classList.toggle('is-acted', state.tone === 'acted');
    balance.textContent = formatMoney(state.balance);
    detail.textContent = state.detail;
    cards.setAttribute('aria-hidden', String(!state.cardMode));
    cards.replaceChildren(...renderCardSlots(state.cards, state.handCleared ? 0 : 2));
  }

  function renderDealer() {
    dealer.classList.toggle('is-hidden', !dealerVisible);
    dealer.replaceChildren(...dealerDisplayOrder(dealerCards).map(createCardImage));
  }

  /** 新一轮下注：显示余额并清除上一轮牌面和行动高亮。 */
  function resetForBetting(balances = {}) {
    for (const state of states.values()) {
      if (Object.hasOwn(balances, state.id)) state.balance = Number(balances[state.id]) || 0;
      state.cards = [];
      state.cardMode = false;
      state.handCleared = false;
      state.detail = '等待下注……';
      state.tone = 'normal';
      renderPlayer(state.id);
    }
    dealerCards = [];
    dealerVisible = false;
    renderDealer();
  }

  /** 等待保险下注的预留状态；规则接入后无需触碰组件内部 DOM。 */
  function setInsurancePending() {
    for (const state of states.values()) {
      state.detail = '等待押保险注……';
      state.tone = 'normal';
      renderPlayer(state.id);
    }
  }

  /** 玩家下注及推筹码动画状态。 */
  function setBet(id, { balance, amount, animating = false }) {
    const state = requireState(id);
    state.balance = Number(balance) || 0;
    state.detail = `下注 ${formatMoney(amount)}`;
    state.tone = animating ? 'acted' : 'normal';
    renderPlayer(state.id);
  }

  /** 初始发牌开始：余额区变为两个牌背槽。 */
  function beginDealing() {
    for (const state of states.values()) {
      state.cardMode = true;
      state.cards = [null, null];
      state.handCleared = false;
      state.tone = 'normal';
      renderPlayer(state.id);
    }
    dealerVisible = true;
    dealerCards = [null, null];
    renderDealer();
  }

  /** 玩家收到一张牌；补牌按正常阅读方向向右追加。 */
  function dealPlayerCard(id, cardId) {
    const state = requireState(id);
    state.cardMode = true;
    state.handCleared = false;
    const empty = state.cards.indexOf(null);
    if (empty >= 0) state.cards[empty] = cardId;
    else state.cards.push(cardId);
    renderPlayer(state.id);
  }

  /** 爆牌后荷官即时收走该席手牌；保留点数/爆牌文案，只清空牌面。 */
  function clearPlayerCards(id) {
    const state = requireState(id);
    state.cards = [];
    state.cardMode = true;
    state.handCleared = true;
    renderPlayer(state.id);
  }

  /** 荷官收到一张牌。第二张可保持背面；第三张起在 HUD 左侧扩展。 */
  function dealDealerCard(cardId, { hidden = false } = {}) {
    const value = hidden ? null : cardId;
    const empty = dealerCards.indexOf(null);
    if (empty >= 0) dealerCards[empty] = value;
    else dealerCards.push(value);
    dealerVisible = true;
    renderDealer();
  }

  function revealDealerHole(cardId) {
    if (dealerCards.length < 2) dealerCards = [dealerCards[0] ?? null, cardId];
    else dealerCards[1] = cardId;
    dealerVisible = true;
    renderDealer();
  }

  function setWaiting(id, total) {
    setDetail(id, `${total} 点。等待中……`, 'normal');
  }

  function setTurn(id, total, displayName) {
    const state = requireState(id);
    const subject = displayName ?? state.name;
    const text = subject === '您'
      ? `${total} 点。轮到您了……`
      : `${total} 点。轮到${subject}了……`;
    setDetail(id, text, 'turn');
  }

  /** 动作已确定但相应筹码、发牌或收牌动画仍在进行。 */
  function setActionAnimating(id, text) {
    setDetail(id, text, 'acted');
  }

  /** 保留现有文案，只切换相关动作动画仍在执行的白灰布条。 */
  function setAnimating(id, animating) {
    const state = requireState(id);
    state.tone = animating ? 'acted' : 'normal';
    renderPlayer(state.id);
  }

  function setStopped(id, total) {
    setDetail(id, `在 ${total} 点停牌`, 'normal');
  }

  function setBusted(id, total) {
    setDetail(id, `在 ${total} 点爆牌`, 'normal');
  }

  /** 双倍下注动画完成后的稳定状态。 */
  function setDoubled(id, total) {
    setDetail(id, `在 ${total} 点双倍下注`, 'normal');
  }

  function setResult(id, { result, stake, profit = 0, animating = false }) {
    const text = result === 'push'
      ? '平局'
      : result === 'win' || result === 'blackjack'
        ? `赢得 ${formatMoney(profit)}`
        : `输掉 ${formatMoney(stake)}`;
    setDetail(id, text, animating ? 'acted' : 'normal');
  }

  function setDetail(id, text, tone = 'normal') {
    const state = requireState(id);
    state.detail = text;
    state.tone = tone;
    renderPlayer(state.id);
  }

  function setBalance(id, balance) {
    const state = requireState(id);
    state.balance = Number(balance) || 0;
    renderPlayer(state.id);
  }

  /** 收完牌后恢复余额；通常下一次 resetForBetting 会统一调用。 */
  function showBalances(balances = {}) {
    for (const state of states.values()) {
      if (Object.hasOwn(balances, state.id)) state.balance = Number(balances[state.id]) || 0;
      state.cardMode = false;
      state.cards = [];
      state.handCleared = false;
      renderPlayer(state.id);
    }
    dealerCards = [];
    dealerVisible = false;
    renderDealer();
  }

  function getPortraitRect(id) {
    return rows.get(String(id))?.querySelector('.blackjack-overview__portrait')?.getBoundingClientRect() ?? null;
  }

  function destroy() {
    rows.clear();
    states.clear();
    root.remove();
  }

  return {
    root,
    resetForBetting,
    setInsurancePending,
    setBet,
    beginDealing,
    dealPlayerCard,
    clearPlayerCards,
    dealDealerCard,
    revealDealerHole,
    setWaiting,
    setTurn,
    setActionAnimating,
    setAnimating,
    setStopped,
    setBusted,
    setDoubled,
    setResult,
    setBalance,
    showBalances,
    getPortraitRect,
    destroy,
  };
}

export function formatBlackjackMoney(value) {
  return formatMoney(value);
}

function formatMoney(value) {
  const amount = Number(value) || 0;
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function renderCardSlots(cards, minimum) {
  const slots = [...cards];
  while (slots.length < minimum) slots.push(null);
  return slots.map(createCardImage);
}

function dealerDisplayOrder(cards) {
  if (cards.length <= 2) return cards;
  return [...cards.slice(2).reverse(), cards[0], cards[1]];
}

function createCardImage(cardId) {
  const image = document.createElement('img');
  image.className = 'blackjack-overview__card';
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
  const suits = { S: '黑桃', H: '红桃', D: '方块', C: '梅花' };
  return `${suits[id[0]] ?? ''}${id.slice(1)}`;
}
