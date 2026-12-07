import { formatHoldemInfo, holdemOptions, holdemSeatAgent, requestHoldemAction, requestHoldemChat, setHoldemInfoReader, validateHoldemAction } from './model-actions.js';
import { createModelChat, publishModelMessages } from '../../core/model-turn.js';
import { recordTableEvent } from '../../core/table-log.mjs';
/**
 * 七人德州扑克
 *
 * 已实现：
 *   · 按钮位轮转、小盲/大盲
 *   · 翻牌前 / 翻牌 / 转牌 / 河牌四轮下注
 *   · 过牌、跟注、加注、弃牌、All-in
 *   · NPC 基础策略（牌力 + 人设激进/诈唬参数）
 *   · 摊牌、完整 7 选 5 牌型、平分底池、边池
 *   · 筹码、头像、状态、战报、资料卡发言
 */

import { deck52 } from '../../core/atlas.js';
import { createCardLayer } from '../../pieces/card.js';
import { createChipLayer } from '../../pieces/chip.js';
import { createTopStatus } from '../../ui/hud/top-status/top-status.js';
import { createHoldemActions } from '../../ui/hud/holdem-actions/holdem-actions.js';
import { createHoldemRaise } from '../../ui/hud/holdem-raise/holdem-raise.js';
import {
  createHoldemPlayerOverview, formatHoldemHand,
} from '../../ui/hud/holdem-player-overview/holdem-player-overview.js';
import { createHoldemShowdownResults } from '../../ui/hud/holdem-showdown-results/holdem-showdown-results.js';
import { createGameCallout } from '../../ui/hud/game-callout/game-callout.js';
import { HOLDEM as L, NPCS, slotAt } from '../../table/layout.js';
import { CARD, CHIP } from '../../original-stage/layout.mjs';
import {
  HOLDEM_PHYSICAL, holdemBankrollPileAt,
} from '../../original-stage/holdem-layout.mjs';
import {
  buildPots, evaluate, findWinners, estimateStrength,
} from './rules.js';
import { shuffle } from '../blackjack/rules.js';
import { getBalance, checkpointWalletTable, readWalletTableSave } from '../../core/wallet.js';

const START_CHIPS = 2000;
const SMALL_BLIND = 10;
const BIG_BLIND = 20;
const THINK_MIN = 1000;
const THINK_MAX = 3000;
const CHIP_VALUES = [1000, 500, 100, 25, 5, 1];
const STACK_MAX = 20;
const INITIAL_CHIPS = [
  { value: 500, count: 1 },
  { value: 100, count: 9 },
  { value: 25, count: 20 },
  { value: 5, count: 20 },
];

// 德州在荷官右手侧常驻一副纯视觉牌堆；真实牌序仍由每手独立 shuffle(deck52()) 决定。
// 位置直接依据荷官丝印区域计算：该区域向桌心收窄到 dealerJoinHalfWidth，
// 再向左预留 4cm，保证纵向整张牌（不只是中心点）都落在白色轮廓线以内。
const DEALER_DECK_POS = { x: 600, y: 142 };
const DEALER_DECK_WORLD = {
  x: HOLDEM_PHYSICAL.core.dealerJoinHalfWidth - .04,
  z: -HOLDEM_PHYSICAL.core.halfDepth - .18,
};
// 洗牌时才移到荷官正前方，并临时从纵向旋转为横向。
const DEALER_DECK_SHUFFLE_WORLD = { x: 0, z: -.20 };
const DEALER_DECK_HOVER = .055;
// 纵向牌堆禁入区：牌面半尺寸 + 筹码半径 + 12mm 视觉净空。
// 任何筹码中心都不能进入该矩形，否则筹码边缘会穿进牌堆。
const DEALER_DECK_CHIP_CLEARANCE = .012;
const DEALER_DECK_GUARD = {
  halfX: CARD.width / 2 + CHIP.radius + DEALER_DECK_CHIP_CLEARANCE,
  halfZ: CARD.height / 2 + CHIP.radius + DEALER_DECK_CHIP_CLEARANCE,
};
// 相邻筹码摞中心距。39mm 筹码即使两边随机偏移各 1.8mm，仍保留约 2.4mm 净空。
const CHIP_TOWER_SPACING = .045;
// 公池限制在荷官侧核心区，不侵入公共牌，也不向桌沿无限扩散。
const POT_LAYOUT_BOUNDS = { minX: -.45, maxX: .45, minZ: -.42, maxZ: -.17 };
const DEALER_DECK_CARD_COUNT = 52;
// 收牌后约每 6～7 手自动播放一次纯视觉洗牌。
const AUTO_VISUAL_SHUFFLE_CHANCE = .15;
const MAX_VISIBLE_DEALT_CARDS = 19;

export function startHoldem({ table, audio, panel }) {
  const cards = createCardLayer(table, audio);
  const chipLayer = createChipLayer(table, audio);

  /* ═════ 玩家数据 ═════ */

  // 桌面身份牌复用各玩家头像；我方用已有的钱包头像。
  const profilePortraits = [
    null,
    'hermione', 'ron', 'draco', 'luna', 'ginny', 'arthur',
  ];
  const holdemNames = ['您', '赫敏', '罗恩', '德拉科', '卢娜', '金妮', '亚瑟'];
  const chatAvatars = [
    'self',
    'hermione',
    'ron',
    'draco',
    'luna',
    'ginny',
    'arthur',
  ];
  const profiles = [
    { id: 'self', name: '你', self: true, aggr: .5, bluff: .2, lines: {} },
    ...NPCS.slice(0, 6).map((profile, index) => ({ ...profile, name: holdemNames[index + 1], avatar: chatAvatars[index + 1] })),
  ];
  const overviewPortraits = [
    './assets/portraits/hud/self.png',
    './assets/portraits/hud/hermione.png',
    './assets/portraits/hud/ron.png',
    './assets/portraits/hud/draco.png',
    './assets/portraits/hud/luna.png',
    './assets/portraits/hud/ginny.png',
    './assets/portraits/hud/arthur.png',
  ];

  const players = profiles.map((profile, id) => {
    const walletKey = profile.self ? 'self' : (profile.avatar || `holdem-seat-${id}`);
    const initialChips = Math.max(0, Math.round(getBalance(walletKey)));
    return {
      id,
      profile,
      walletKey,
      chips: initialChips,
      hole: [],
      holeCards: [],
      folded: false,
      allIn: false,
      streetBet: 0,
      betChips: [],
      bankrollChips: [],
      bankrollPiles: [],
      bankrollSlotCount: 0,
      chipInventory: null,
      betAnchor: null,
      betPiles: [],
      totalBet: 0,
      acted: false,
      seatUi: null,
    };
  });


  /* ═════ 静态 UI ═════ */

  for (const p of players) {
    p.seatUi = table.stage.profiles.create({
      id: p.id,
      world: HOLDEM_PHYSICAL.seats[p.id].profile,
      name: p.profile.name,
      portrait: profilePortraits[p.id],
      portraitUrl: p.profile.self ? overviewPortraits[p.id] : undefined,
      chips: p.chips,
    });
  }

  // 顶部文字属于屏幕 HUD，不跟随牌桌缩放。
  const topStatus = createTopStatus(table.root);
  const overview = createHoldemPlayerOverview(table.root, {
    players: [
      ...players.slice(1).map((p) => ({
        id: p.id, name: p.profile.name, balance: p.chips, portrait: overviewPortraits[p.id],
      })),
      { id: 0, name: '您', balance: players[0].chips, portrait: overviewPortraits[0] },
    ],
  });
  const showdownResults = createHoldemShowdownResults(table.root, audio);
  const callout = createGameCallout(table.root, audio, {
    // 音效文件不要写在玩法逻辑中；以后只需修改 core/audio.js 的语义映射。
    sounds: { action: null, allIn: 'game.allin', showdown: null, blackjack: null },
  });

  const actions = createHoldemActions(table.root, audio);
  const raisePanel = createHoldemRaise(actions.root, {
    audio,
    onOpenChange: (open) => actions.setExpanded('raise', open),
  });
  // 清空或重绘操作按钮时，不能遗留属于上一回合的加注浮层。
  actions.onReset(() => raisePanel.close());
  // 每个下注位画一个很淡的小圈，帮助玩家看懂筹码属于谁
  for (const z of L.seats) table.addSpot({ x: z.bet.x, y: z.bet.y, r: 24, label: '' });

  /* ═════ 状态 ═════ */

  const logState = { tableLog: [] };
  const modelChat = createModelChat({
    request: (text, isCurrent, signal) => requestHoldemChat({ getView: visibleView, text, isCurrent, signal }),
    publish: showReply,
  });
  let turnToken = 0;
  const seatNames = () => players.map((p) => p.profile.self ? '玩家' : holdemSeatAgent(p.id)?.name || p.profile.name);
  const needsAction = (p) => p && !p.folded && !p.allIn && (!p.acted || p.streetBet < currentBet);
  const optionsFor = (p) => holdemOptions(p, currentBet, minRaise, BIG_BLIND, canActPlayers().some((q) => q !== p));
  function visibleView(seat) {
    const order = hasStarted && !settled && acting >= 0 ? players.map((_, i) => (acting + i) % players.length)
      .filter((i) => needsAction(players[i])) : [];
    return { names: seatNames(), order, street: !hasStarted ? '待开局' : settled ? '结算' : street,
      board: board.slice(), dealer: hasStarted ? dealerIndex : -1, pot: settled ? 0 : totalPot(), currentBet,
      players: players.map(({ id, chips, streetBet, totalBet, folded, allIn }) => ({ id, chips, streetBet, totalBet, folded, allIn })),
      hole: (players[seat]?.hole ?? []).slice(), events: logState.tableLog };
  }
  const record = (seat, ...items) => recordTableEvent(logState, { type: 'action', seat, items });
  setHoldemInfoReader((kind) => formatHoldemInfo(kind, visibleView(0), 0, !settled && acting === 0 && needsAction(players[0]) ? optionsFor(players[0]) : null));
  window.addEventListener('casino2d-public-table-speech', ({ detail }) => {
    if (detail?.game === 'holdem' && typeof detail.text === 'string' && detail.text.trim()) {
      recordTableEvent(logState, { type: 'speech', seat: 0, text: detail.text.trim() });
    }
  });
  function showReply(reply) {
    const names = seatNames();
    for (const { seat, text } of publishModelMessages(logState, reply)) {
      panel.say({ name: names[seat], avatar: holdemSeatAgent(seat)?.avatar || players[seat]?.profile.avatar, text });
    }
  }
  function normalizeLocal(p, raw, options) {
    if (raw.type !== 'raise') return raw;
    if (raw.to >= options.max && options.actions.includes('all_in')) return { type: 'all_in' };
    if (options.actions.includes(options.type)) return { type: options.type, to: Math.max(options.min, Math.min(raw.to, options.max)) };
    return { type: options.call > 0 ? 'call' : 'check' };
  }

  let handNo = 1;
  let dealerIndex = players.length - 1; // 第一手 +1 后按钮到玩家位 0
  let deck = [];
  let board = [];
  let boardCards = [];
  let potChips = [];
  let discardCounts = [0, 0];
  let currentBet = 0;
  let minRaise = BIG_BLIND;
  let acting = -1;
  let dealerChip = null;
  let street = 'preflop';
  let busy = false;
  let settled = false;
  let hasStarted = false;
  let visualDeck = null;
  let shufflingDeck = false;
  let collectingCards = false;
  let visualDeckPromise = resetVisualDeck();

  async function resetVisualDeck() {
    visualDeck?.destroy();
    visualDeck = await cards.createDeck({
      world: DEALER_DECK_WORLD,
      count: DEALER_DECK_CARD_COUNT,
      // 平时和发牌保持纵向；只有洗牌动画期间横放。
      rot: 0,
    });
    visualDeck.onClick(() => { playDeckShuffle(); });
    return visualDeck;
  }

  async function ensureVisualDeck() {
    if (visualDeck) return visualDeck;
    if (!visualDeckPromise) visualDeckPromise = resetVisualDeck();
    try {
      return await visualDeckPromise;
    } finally {
      visualDeckPromise = null;
    }
  }

  function takeVisualDeckSource() {
    return visualDeck?.takeTop() ?? { world: DEALER_DECK_WORLD };
  }

  /** 点击角落牌堆播放纯视觉洗牌；绝不修改本手或下一手的真实 deck。 */
  async function playDeckShuffle({ automatic = false } = {}) {
    if (shufflingDeck || collectingCards && !automatic) return false;
    await ensureVisualDeck();
    // settled 会在派奖前就置 true，不能只靠它判断结束；必须等实体牌全部收回，
    // 确认视觉牌堆恢复 52 张后才允许手动洗牌。
    if (!automatic && (
      busy || collectingCards || (hasStarted && (!settled || visualDeck.count !== DEALER_DECK_CARD_COUNT))
    )) return false;
    shufflingDeck = true;
    try {
      if (visualDeck.count < DEALER_DECK_CARD_COUNT) {
        visualDeckPromise = resetVisualDeck();
        await visualDeckPromise;
        visualDeckPromise = null;
      }
      audio.play('card.shove', { volume: .5 });
      await visualDeck.moveTo(DEALER_DECK_SHUFFLE_WORLD, {
        lift: DEALER_DECK_HOVER,
        duration: 420,
      });
      await visualDeck.rotateTo(90, { duration: 260 });
      visualDeck.setExpandedShadows(true);
      await visualDeck.shuffle({
        onPhase: (phase) => {
          if (phase === 'bridgeReleaseCue') return audio.play('card.fan', { volume: .56 });
          if (phase === 'cut') return audio.play('card.shuffle', { volume: .62 });
          return null;
        },
      });
      visualDeck.setExpandedShadows(false);
      await visualDeck.rotateTo(0, { duration: 260 });
      audio.play('card.shove', { volume: .48 });
      await visualDeck.moveTo(DEALER_DECK_WORLD, { duration: 420 });
      return true;
    } catch (error) {
      console.error('德州视觉洗牌失败', error);
      visualDeck?.setExpandedShadows(false);
      await visualDeck?.rotateTo(0, { duration: 180 }).catch(() => {});
      return false;
    } finally {
      shufflingDeck = false;
    }
  }

  /* ═════ 开新手牌 ═════ */

  async function startHand() {
    if (busy) return;
    modelChat.cancel();
    busy = true;
    // 上一手结算面板一直保留到玩家实际点击“下一手”。
    showdownResults.hide();
    hasStarted = true;
    if (handNo > 1) logState.tableLog = [];
    acting = -1;
    settled = false;
    actions.clear();
    topStatus.hide();
    await ensureVisualDeck();
    while (shufflingDeck) {
      // eslint-disable-next-line no-await-in-loop -- 等待玩家手动触发的视觉洗牌完整结束
      await sleep(120);
    }
    if (visualDeck.count < MAX_VISIBLE_DEALT_CARDS) {
      visualDeckPromise = resetVisualDeck();
      await visualDeckPromise;
      visualDeckPromise = null;
    }
    cards.clear();
    // 资产筹码跨手牌持续存在；这里只清理已经结算完毕的临时牌局状态。
    // 不再 clear 整个筹码层，否则每开一手都会看到资产区刷新重建。
    potChips = [];
    discardCounts = [0, 0];
    for (const p of players) { p.betChips = []; p.betAnchor = null; p.betPiles = []; }
    board = [];
    boardCards = [];
    deck = shuffle(deck52());
    street = 'preflop';
    currentBet = 0;
    minRaise = BIG_BLIND;

    // 只让还有筹码的人参与；破产 NPC 自动补到起始资金，避免桌子越玩越空
    for (const p of players) {
      if (p.chips < BIG_BLIND && !p.profile.self) {
        clearBankroll(p);
        p.chips = START_CHIPS;
        p.chipInventory = inventoryForAmount(START_CHIPS);

      }
      ensureChipInventory(p);
      p.hole = [];
      p.holeCards = [];
      p.folded = p.chips <= 0;
      p.allIn = false;
      p.streetBet = 0;
      p.totalBet = 0;
      p.acted = false;
      p.seatUi.setChips(p.chips);
      p.seatUi.setOut(p.folded);
      p.seatUi.setTag(null);
      p.seatUi.setTurn(false);
      p.seatUi.thinking?.(false);
      p.seatUi.say?.(null);
    }

    // 玩家破产时送启动金
    const self = players[0];
    if (self.chips < BIG_BLIND) {
      audio.play('game.bankrupt');
      clearBankroll(self);
      self.chips = 500;
      self.seatUi.setChips(self.chips);
      panel.log('你输光了，牌桌送了你 <b>500</b> 筹码');
      self.chipInventory = inventoryForAmount(500);

    }

  // 入桌时已摆好的筹码直接沿用；开局只补破产救济等尚无实体筹码的席位。
    await Promise.all(players.map((p) => (
      p.bankrollChips.length === 0 && p.chips > 0 ? renderBankroll(p) : Promise.resolve()
    )));
    dealerIndex = nextActive(dealerIndex);
    overview.resetForHand(
      Object.fromEntries(players.map((p) => [String(p.id), p.chips])),
      dealerIndex,
    );
    await setDealer(dealerIndex);

    const sb = nextActive(dealerIndex);
    const bb = nextActive(sb);

    await postBlind(sb, SMALL_BLIND, '小盲注');
    await postBlind(bb, BIG_BLIND, '大盲注');
    currentBet = Math.max(players[sb].streetBet, players[bb].streetBet);

    panel.log(`第 <b>${handNo}</b> 手牌：${nameOf(sb)} 小盲 ${SMALL_BLIND}，${nameOf(bb)} 大盲 ${BIG_BLIND}`);
    topStatus.show('DEALING…', { english: true });
    overview.beginDealing();

    // 从小盲开始，每人一张，发两轮
    for (let pass = 0; pass < 2; pass += 1) {
      let i = sb;
      do {
        if (!players[i].folded) {
          // eslint-disable-next-line no-await-in-loop
          await dealHole(players[i]);
        }
        i = nextActive(i);
      } while (i !== sb);
    }

    // 翻牌前由大盲左边（UTG）先行动
    acting = nextCanAct(bb);
    resetActed();
    busy = false;
    launchFlow(runTurn, '进入行动轮');
  }

  async function postBlind(index, amount, label) {
    const p = players[index];
    const paid = pay(p, amount);
    p.streetBet += paid;
    p.totalBet += paid;
    await moveStakeFromBankroll(p, paid);
    if (p.allIn) p.seatUi.setTag('All in', 'allin');
    overview.setBalance(p.id, p.chips);
    overview.setPot(totalPot());
    record(p.id, amount === SMALL_BLIND ? 'small_blind' : 'big_blind', paid);
    overview.setBlind(p.id, p.streetBet, p.allIn ? '已全押' : label);
    panel.log(`${p.profile.name} 下${label} <b>${paid}</b>`);
  }

  async function dealHole(p) {
    const id = deck.pop();
    p.hole.push(id);

    const z = L.seats[p.id].hand;
    const at = slotAt(z, p.hole.length - 1, 2);
    const physical = HOLDEM_PHYSICAL.seats[p.id];
    const side = p.hole.length - 1.5;
    const world = {
      x: physical.handCenter.x + physical.handStep.x * side,
      z: physical.handCenter.z + physical.handStep.z * side,
    };
    const rot = physical.yaw * 180 / Math.PI;
    const source = takeVisualDeckSource();

    const c = await cards.deal({
      id,
      from: DEALER_DECK_POS,
      fromWorld: source.world,
      fromWorldY: source.y,
      fromWorldYaw: source.yaw,
      to: at,
      world,
      rot,
      // NPC 的正反两面都强制使用牌背材质，避免双面贴片从背面泄露牌面。
      faceUp: p.profile.self,
      concealed: !p.profile.self,
      stackIndex: p.hole.length - 1,
      w: z.w,
    });
    p.holeCards.push(c);
    overview.dealCard(p.id, id, { hidden: !p.profile.self });
  }

  /* ═════ 行动循环 ═════ */

  async function runTurn() {
    if (settled) return;
    saveHand('active');

    // 只剩一人：不需要继续发公共牌，直接拿池
    if (livePlayers().length === 1) {
      return awardUncontested(livePlayers()[0]);
    }

    // 没人还能行动（大家都 All-in）：直接跑完公共牌
    if (canActPlayers().length === 0) {
      return runOutBoard();
    }

    // 本轮下注结束
    if (bettingRoundComplete()) {
      return nextStreet();
    }

    const p = players[acting];
    if (!needsAction(p)) {
      acting = nextCanAct(acting);
      return runTurn();
    }

    window.dispatchEvent(new Event('casino2d-table-info-changed'));
    setTurn(acting);
    overview.setTurn(p.id, p.streetBet);
    topStatus.show(p.profile.self ? '您的回合' : `${p.profile.name}的回合`);

    if (p.profile.self) {
      audio.play('round.yourTurn');
      showPlayerActions(p);
    } else {
      actions.clear();
      p.seatUi.thinking?.(true);
      await sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
      const token = ++turnToken;
      const isCurrent = () => token === turnToken && acting === p.id && !settled && needsAction(p);
      const options = optionsFor(p);
      let reply;
      try {
        reply = await requestHoldemAction({ view: visibleView(p.id), seat: p.id, options, isCurrent });
      } catch (error) { console.warn('德州模型动作失败：', error.message); }
      if (!isCurrent()) return;
      p.seatUi.thinking?.(false);
      await applyAction(p, reply?.action ?? normalizeLocal(p, decideAi(p), options), reply);
    }
  }

  function showPlayerActions(p) {
    const options = optionsFor(p);
    const toCall = options.call;
    const canCheck = options.actions.includes('check');
    const raiseTotal = options.min;
    const canRaise = options.actions.includes(options.type);

    actions.set([
      { id: 'fold', label: '弃牌', sub: 'FOLD' },
      { id: 'checkcall', label: canCheck ? '过牌' : `跟注 ${Math.min(toCall, p.chips)}`, sub: canCheck ? 'CHECK' : 'CALL', sound: canCheck ? 'ui.click' : 'ui.confirm' },
      { id: 'raise', label: '加注', sub: `RAISE ${Math.min(raiseTotal, p.chips + p.streetBet)}+`, disabled: !canRaise, sound: false },
      { id: 'allin', label: '全下', sub: `ALL IN ${p.chips}`, disabled: !options.actions.includes('all_in'), sound: 'ui.raiseConfirm' },
    ], (id) => {
      if (id === 'raise') {
        if (raisePanel.isOpen()) {
          raisePanel.close({ playSound: true });
          return;
        }
        const max = p.streetBet + p.chips;
        const min = Math.min(raiseTotal, max);
        raisePanel.open({
          min,
          max,
          step: BIG_BLIND,
          pot: totalPot(),
          onConfirm: (to) => {
            actions.clear();
            launchFlow(() => applyAction(p, { type: options.type, to }), '加注');
          },
        });
        return;
      }
      raisePanel.close();
      actions.clear();
      if (id === 'fold') return launchFlow(() => applyAction(p, { type: 'fold' }), '弃牌');
      if (id === 'checkcall') return launchFlow(() => applyAction(p, { type: canCheck ? 'check' : 'call' }), canCheck ? '过牌' : '跟注');
      if (id === 'allin') return launchFlow(() => applyAction(p, { type: 'all_in' }), 'All in');
    });
  }

  /**
   * NPC 基础策略。
   * 目标不是职业级，而是“像人在玩”：
   *   · 强牌更愿意加注
   *   · 激进人设加得更多
   *   · 诈唬参数让弱牌偶尔出手
   *   · 跟注金额相对筹码太大时会弃
   */
  function decideAi(p) {
    const toCall = Math.max(0, currentBet - p.streetBet);
    const strength = estimateStrength(p.hole, board);
    const pressure = toCall / Math.max(1, p.chips + p.streetBet);
    const roll = Math.random();
    const bluff = Math.random() < p.profile.bluff * .22;
    const effective = bluff ? Math.max(strength, .62) : strength;

    if (toCall === 0) {
      if (effective > .64 && roll < p.profile.aggr) {
        return { type: 'raise', to: currentBet + minRaise * (1 + Math.floor(Math.random() * 2)) };
      }
      return { type: 'check' };
    }

    if (effective < .28 + pressure * .8 && !bluff) return { type: 'fold' };

    if (effective > .72 && roll < p.profile.aggr) {
      // 很强时偶尔直接 All-in
      const all = p.streetBet + p.chips;
      const target = roll < .12 ? all : currentBet + minRaise * (1 + Math.floor(Math.random() * 3));
      return { type: 'raise', to: Math.min(all, target) };
    }

    return { type: 'call' };
  }

  async function applyAction(p, action, reply) {
    if (settled || acting !== p.id || !needsAction(p)) return;
    const options = optionsFor(p);
    if (validateHoldemAction(action, options)) {
      if (p.profile.self) showPlayerActions(p);
      return;
    }
    ++turnToken;
    const original = action.type;
    const before = p.streetBet;
    if (original === 'all_in') action = options.max <= currentBet ? { type: 'call' } : { type: 'raise', to: options.max };
    else if (original === 'bet_to' || original === 'raise_to') action = { type: 'raise', to: action.to };
    p.seatUi.setTurn(false);
    const oldCurrentBet = currentBet;
    // 动作执行期间不继续提示上一位的回合，也不额外显示“正在处理”。
    topStatus.hide();

    if (action.type === 'fold') {
      p.folded = true;
      p.acted = true;
      overview.setAction(p.id, { action: 'fold', amount: p.streetBet, animating: true });
      await discardHoleCards(p);
      p.seatUi.setOut(true);
      p.seatUi.setTag('弃牌', 'fold');
      sayAction(p, 'fold', '弃牌');
      panel.log(`${p.profile.name} 弃牌`);
    }

    if (action.type === 'check') {
      p.acted = true;
      overview.setAction(p.id, { action: 'check', amount: p.streetBet, animating: true });
      sayAction(p, 'call', '过牌');
      panel.log(`${p.profile.name} 过牌`);
    }

    if (action.type === 'call') {
      const need = Math.max(0, currentBet - p.streetBet);
      const paid = pay(p, need);
      p.streetBet += paid;
      p.totalBet += paid;
      p.acted = true;
      overview.setBalance(p.id, p.chips);
      overview.setPot(totalPot());
      overview.setAction(p.id, {
        action: 'call', amount: p.streetBet, allIn: p.allIn, animating: true,
      });
      if (p.allIn) callout.showAllIn(p.profile.self ? '您' : p.profile.name);
      else callout.showAction(p.profile.self ? '您' : p.profile.name, 'CALLED', { target: overview.getPortraitRect(p.id) });
      await moveStakeFromBankroll(p, paid);
      if (p.allIn) p.seatUi.setTag('All in', 'allin');
      sayAction(p, 'call', p.allIn ? 'All in' : `跟注 ${paid}`);
      panel.log(`${p.profile.name} ${p.allIn ? 'All in' : `跟注 <b>${paid}</b>`}`);
    }

    if (action.type === 'raise') {
      const oldBet = currentBet;
      const target = Math.min(action.to, p.streetBet + p.chips);
      const paid = pay(p, Math.max(0, target - p.streetBet));
      p.streetBet += paid;
      p.totalBet += paid;

      if (p.streetBet > oldBet) {
        const raised = p.streetBet - oldBet;
        const fullRaise = raised >= minRaise;
        // 不足一个最小加注的 All-in 不会重新开放加注，但这里仍更新当前注额
        if (fullRaise) minRaise = raised;
        currentBet = p.streetBet;
        // 只有完整加注才会重新开放行动；不足最小加注的 All-in 不重开。
        if (fullRaise) {
          for (const q of players) {
            if (!q.folded && !q.allIn && q.id !== p.id) q.acted = false;
          }
        }
      }
      p.acted = true;
      overview.setBalance(p.id, p.chips);
      overview.setPot(totalPot());
      overview.setAction(p.id, {
        action: oldCurrentBet === 0 ? 'bet' : 'raise',
        amount: p.streetBet,
        allIn: p.allIn,
        animating: true,
      });
      if (p.allIn) {
        callout.showAllIn(p.profile.self ? '您' : p.profile.name);
      } else {
        callout.showAction(p.profile.self ? '您' : p.profile.name, `RAISED $${p.streetBet.toLocaleString('en-US')}`, {
          target: overview.getPortraitRect(p.id),
        });
      }
      await moveStakeFromBankroll(p, paid);
      if (p.allIn) p.seatUi.setTag('All in', 'allin');
      sayAction(p, 'raise', p.allIn ? 'All in！' : `加注到 ${p.streetBet}`);
      panel.log(`${p.profile.name} ${p.allIn ? '<b>All in</b>' : `加注到 <b>${p.streetBet}</b>`}`);
    }

    const paid = p.streetBet - before;
    if (original === 'bet_to' || original === 'raise_to' || original === 'all_in') record(p.id, original, p.streetBet, paid);
    else if (original === 'call') record(p.id, original, paid);
    else record(p.id, original);
    showReply(reply);
    await sleep(260);
    overview.setActionAnimating(p.id, false);

    if (livePlayers().length === 1) return awardUncontested(livePlayers()[0]);

    acting = nextCanAct(p.id);
    await runTurn();
  }

  /* ═════ 下一条街 ═════ */

  async function nextStreet() {
    actions.clear();
    setTurn(-1);
    topStatus.hide();

    await collectBetChips(players);
    for (const p of players) {
      p.betChips = [];
      p.betAnchor = null;
      p.betPiles = [];
    }

    for (const p of players) {
      p.streetBet = 0;
      p.acted = false;
    }
    currentBet = 0;
    minRaise = BIG_BLIND;
    overview.beginStreet();

    if (street === 'preflop') {
      street = 'flop';
      burn();
      await dealBoard(3);
    } else if (street === 'flop') {
      street = 'turn';
      burn();
      await dealBoard(1);
    } else if (street === 'turn') {
      street = 'river';
      burn();
      await dealBoard(1);
    } else {
      return showdown();
    }

    // 翻牌后由按钮左边第一个还在局的人先行动
    acting = nextCanAct(dealerIndex);
    resetActed();
    await runTurn();
  }

  function burn() {
    deck.pop();
  }

  async function dealBoard(count) {
    topStatus.show('DEALING…', { english: true });
    for (let n = 0; n < count; n += 1) {
      const id = deck.pop();
      board.push(id);

      // 先给已有公共牌重新居中
      boardCards.forEach((c, i) => {
        const at = slotAt(L.board, i, board.length);
        const world = HOLDEM_PHYSICAL.core.board[i + Math.floor((5 - board.length) / 2)];
        cards.moveTo(c, at.x, at.y, { rot: 0, world });
      });

      const at = slotAt(L.board, board.length - 1, board.length);
      const world = HOLDEM_PHYSICAL.core.board[board.length - 1 + Math.floor((5 - board.length) / 2)];
      const source = takeVisualDeckSource();
      // eslint-disable-next-line no-await-in-loop
      const c = await cards.deal({
        id,
        from: DEALER_DECK_POS,
        fromWorld: source.world,
        fromWorldY: source.y,
        fromWorldYaw: source.yaw,
        to: at, world, rot: 0, faceUp: true, w: 70,
      });
      // 只有公共牌可点击检视；玩家/NPC 手牌不会响应。
      cards.setInspectable(c, true);
      boardCards.push(c);
      overview.dealCommunityCard(id);
      // eslint-disable-next-line no-await-in-loop
      await sleep(170);
    }

    record(-1, street, ...board.slice(-count));
    panel.log(`${streetName()}：${board.slice(-count).map(cardLabel).join(' ')}`);
  }

  /** 所有人 All-in 时把没发的街跑完 */
  async function runOutBoard() {
    actions.clear();
    setTurn(-1);
    topStatus.hide();

    // All in 会绕过 nextStreet 直接跑完公共牌，因此当前街的下注筹码仍停在
    // 各玩家面前。若不先收池，totalBet 虽然包含这些金额，但 potChips 中没有
    // 对应实体，摊牌派奖时便会报“公池无法找零”并中断流程。
    await collectBetChips(players);
    for (const p of players) {
      p.betChips = [];
      p.betAnchor = null;
      p.betPiles = [];
      p.streetBet = 0;
    }
    overview.beginStreet();

    while (board.length < 5) {
      if (board.length === 0) {
        street = 'flop';
        burn();
        // eslint-disable-next-line no-await-in-loop
        await dealBoard(3);
      } else if (board.length === 3) {
        street = 'turn';
        burn();
        // eslint-disable-next-line no-await-in-loop
        await dealBoard(1);
      } else {
        street = 'river';
        burn();
        // eslint-disable-next-line no-await-in-loop
        await dealBoard(1);
      }
      // eslint-disable-next-line no-await-in-loop
      await sleep(500);
    }
    await showdown();
  }

  /* ═════ 摊牌与结算 ═════ */

  async function showdown() {
    if (settled) return;
    settled = true;
    actions.clear();
    setTurn(-1);
    topStatus.show('SHOWDOWN', { english: true });
    callout.showShowdown();

    overview.setShowdownWaiting();
    await sleep(500);

    const contenders = livePlayers();
    const scores = new Map(contenders.map((p) => [p.id, evaluate([...p.hole, ...board])]));
    const peerScores = [...scores.values()];
    const handTexts = new Map();
    let revealIndex = nextActive(dealerIndex);
    let revealedCount = 0;
    for (let count = 0; count < players.length; count += 1) {
      const p = players[revealIndex];
      if (!p.folded) {
        for (const card of p.holeCards) {
          // eslint-disable-next-line no-await-in-loop -- 摊牌必须按座位逐位翻开
          if (!card.faceUp) {
            await cards.reveal(card);
          }
        }
        const text = formatHoldemHand(scores.get(p.id), { peers: peerScores });
        handTexts.set(p.id, text);
        overview.revealHand(p.id, p.hole, text);
        record(p.id, 'reveal', ...p.hole);
        revealedCount += 1;
        // 非末位亮牌停留一秒；末位只停 400ms，随后进入汇总牌力面板。
        // eslint-disable-next-line no-await-in-loop -- 摊牌必须保持逐席可读的节奏
        await sleep(revealedCount === contenders.length ? 400 : 1000);
      }
      revealIndex = (revealIndex + 1) % players.length;
    }

    const pots = buildPots(players);
    const awards = new Map();
    const summaries = [];

    for (const pot of pots) {
      const eligible = pot.eligible.map((id) => players[id]).filter((p) => !p.folded);
      if (!eligible.length) continue;

      const winners = findWinners(eligible.map((p) => ({
        id: p.id,
        cards: [...p.hole, ...board],
      })));

      const share = Math.floor(pot.amount / winners.length);
      let remainder = pot.amount - share * winners.length;

      for (const w of winners) {
        const amount = share + (remainder-- > 0 ? 1 : 0);
        awards.set(w.id, (awards.get(w.id) ?? 0) + amount);
        summaries.push({ id: w.id, amount, score: w.score });
      }
    }

    // 奖金已算出但尚未实际派奖：先完整揭示牌力排行与各赢家奖金，避免筹码移动提前泄露结果。
    await showdownResults.show({
      board,
      players: contenders.map((p) => ({
        id: p.id,
        seatOrder: p.id,
        name: p.profile.self ? '你' : p.profile.name,
        hole: p.hole,
        score: scores.get(p.id),
        amount: awards.get(p.id) ?? 0,
      })),
    });

    topStatus.show('PAYOUT…', { english: true });
    await transferPotAwards(awards);
    overview.setPot(0);
    for (const [id, amount] of awards) {
      const p = players[id];
      p.chips += amount;

      p.seatUi.setChips(p.chips);
      p.seatUi.setTag('赢', 'win');
      sayAction(p, 'win', `赢下 ${amount}`);
      overview.setBalance(p.id, p.chips);
    }
    for (const p of contenders) overview.setShowdownResult(p.id, handTexts.get(p.id), awards.get(p.id) ?? 0);

    // 没赢的人标负
    for (const p of livePlayers()) {
      if (!awards.has(p.id)) {
        p.seatUi.setTag('负', 'lose');
        sayAction(p, 'lose', null);
      }
    }

    const first = summaries[0];
    if (first) {
      const p = players[first.id];
      const winText = summaries
        .filter((s, i) => i === 0 || s.id !== summaries[i - 1]?.id)
        .map((s) => `${players[s.id].profile.name} ${s.score.name} +${s.amount}`)
        .join('；');
      panel.log(`<span class="win">${winText}</span>`);
      if (p.profile.self) {
        audio.play(first.score.category >= 4 ? 'game.bigWin' : 'game.win');
      } else {
        audio.play('game.lose');
      }
    }

    await sleep(800);
    await finishHand();
  }

  async function awardUncontested(winner) {
    if (settled) return;
    settled = true;
    actions.clear();
    setTurn(-1);
    topStatus.hide();

    // 尚未收进池区的当前街筹码也原样算入并移交赢家。
    const loose = players.flatMap((p) => p.betChips);
    if (loose.length) {
      await collectBetChips(players);
      for (const p of players) p.betChips = [];
    }
    const amount = totalPot();
    overview.setUncontestedResult(winner.id, amount);
    topStatus.show('PAYOUT…', { english: true });
    await transferPotAwards(new Map([[winner.id, amount]]));
    overview.setPot(0);
    winner.chips += amount;

    winner.seatUi.setChips(winner.chips);
    overview.setBalance(winner.id, winner.chips);
    winner.seatUi.setTag('赢', 'win');
    sayAction(winner, 'win', `收下底池 ${amount}`);
    panel.log(`<span class="win">${winner.profile.name} 未摊牌赢得 ${amount}</span>`);
    audio.play(winner.profile.self ? 'game.win' : 'game.lose');

    await sleep(800);
    await finishHand();
  }

  /**
   * 收回本手所有实体牌。弃牌仍保存在各自 holeCards 中，因此左右弃牌区不会漏收；
   * 视觉牌堆与真实 deck 完全解耦，收牌/洗牌不改变下一手牌序。
   */
  async function collectHandCards() {
    await ensureVisualDeck();
    collectingCards = true;
    const groups = [
      ...players.map((p) => p.holeCards),
      boardCards,
    ];

    try {
      for (const group of groups) {
        if (!group.length) continue;
        // eslint-disable-next-line no-await-in-loop -- 每一组先扣回背面，再按原顺序叠回角落牌堆
        await Promise.all(group.map((card) => (
          card.faceUp ? cards.flip(card, false) : Promise.resolve()
        )));
        audio.play('card.shove', { volume: .42 });
        for (const card of group) {
          // eslint-disable-next-line no-await-in-loop -- 逐张收回才能看清弃牌区/公共牌区的移动层次
          await visualDeck.collect(card, { duration: 240 });
        }
      }

      if (visualDeck.count !== DEALER_DECK_CARD_COUNT) {
        console.warn(`德州视觉牌堆数量异常：${visualDeck.count}/${DEALER_DECK_CARD_COUNT}，已重建`);
        visualDeckPromise = resetVisualDeck();
        await visualDeckPromise;
        visualDeckPromise = null;
      }

      if (Math.random() < AUTO_VISUAL_SHUFFLE_CHANCE) {
        await playDeckShuffle({ automatic: true });
      }
    } finally {
      collectingCards = false;
    }
  }

  async function finishHand() {
    busy = true;
    topStatus.hide();
    saveHand('between', handNo + 1);
    await collectHandCards();
    handNo += 1;
    busy = false;
    actions.set([{ id: 'next', label: '下一手', sub: 'NEXT HAND' }], () => launchFlow(startHand, '开始下一手'));
  }

  /* ═════ 下注与池 ═════ */

  function pay(p, amount) {
    const paid = Math.min(p.chips, Math.max(0, amount));
    p.chips -= paid;
    if (p.chips === 0) p.allIn = true;
    p.seatUi.setChips(p.chips);

    return paid;
  }

  function inventoryForAmount(amount) {
    const inventory = new Map(CHIP_VALUES.map((value) => [value, 0]));
    if (amount === START_CHIPS) {
      for (const { value, count } of INITIAL_CHIPS) inventory.set(value, count);
      return inventory;
    }
    let rest = Math.max(0, Math.floor(amount));
    for (const value of CHIP_VALUES) {
      const count = Math.floor(rest / value);
      inventory.set(value, count);
      rest -= count * value;
    }
    return inventory;
  }

  function inventoryTotal(inventory) {
    return CHIP_VALUES.reduce((sum, value) => sum + value * (inventory.get(value) ?? 0), 0);
  }

  function ensureChipInventory(p) {
    if (!p.chipInventory || inventoryTotal(p.chipInventory) !== p.chips) {
      p.chipInventory = inventoryForAmount(p.chips);
    }
  }

  function stackHeights(count) {
    if (count <= STACK_MAX) return count > 0 ? [count] : [];
    const heights = [];
    let rest = count;
    while (rest > STACK_MAX) {
      const min = Math.min(12, rest - 1);
      const max = Math.min(STACK_MAX, rest - 1);
      const height = min + Math.floor(Math.random() * (max - min + 1));
      heights.push(height);
      rest -= height;
    }
    if (rest > 0) heights.push(rest);
    return heights;
  }

  /**
   * 把筹码目标点推出荷官牌堆禁入区。禁入区已经包含筹码半径，因此判断的是
   * 筹码实体边缘，不只是中心点；选择最近边界可最大限度保留原布局。
   */
  function isInsideDealerDeckGuard(point) {
    const dx = point.x - DEALER_DECK_WORLD.x;
    const dz = point.z - DEALER_DECK_WORLD.z;
    return Math.abs(dx) < DEALER_DECK_GUARD.halfX
      && Math.abs(dz) < DEALER_DECK_GUARD.halfZ;
  }

  function protectChipFromDealerDeck(point) {
    const dx = point.x - DEALER_DECK_WORLD.x;
    const dz = point.z - DEALER_DECK_WORLD.z;
    if (!isInsideDealerDeckGuard(point)) return { ...point };

    const exits = [
      { distance: DEALER_DECK_GUARD.halfX - dx, x: DEALER_DECK_WORLD.x + DEALER_DECK_GUARD.halfX, z: point.z },
      { distance: DEALER_DECK_GUARD.halfX + dx, x: DEALER_DECK_WORLD.x - DEALER_DECK_GUARD.halfX, z: point.z },
      { distance: DEALER_DECK_GUARD.halfZ - dz, x: point.x, z: DEALER_DECK_WORLD.z + DEALER_DECK_GUARD.halfZ },
      { distance: DEALER_DECK_GUARD.halfZ + dz, x: point.x, z: DEALER_DECK_WORLD.z - DEALER_DECK_GUARD.halfZ },
    ];
    const nearest = exits.reduce((best, next) => (next.distance < best.distance ? next : best));
    return { x: nearest.x, z: nearest.z };
  }

  function towersOverlap(point, occupied, spacing = CHIP_TOWER_SPACING) {
    return occupied.some((other) => Math.hypot(point.x - other.x, point.z - other.z) < spacing - 1e-6);
  }

  /** 以中心向外生成紧凑六边形格点；相邻格点距离严格等于筹码摞安全间距。 */
  function compactHexCandidates(center, radius = 12) {
    const points = [];
    const rowStep = CHIP_TOWER_SPACING * Math.sqrt(3) / 2;
    for (let row = -radius; row <= radius; row += 1) {
      for (let column = -radius; column <= radius; column += 1) {
        const point = {
          x: center.x + (column + row / 2) * CHIP_TOWER_SPACING,
          z: center.z + row * rowStep,
        };
        points.push({
          ...point,
          distance: Math.hypot(point.x - center.x, point.z - center.z),
          row,
          column,
        });
      }
    }
    return points.sort((a, b) => a.distance - b.distance || a.row - b.row || a.column - b.column);
  }

  function insidePotBounds(point) {
    return point.x >= POT_LAYOUT_BOUNDS.minX && point.x <= POT_LAYOUT_BOUNDS.maxX
      && point.z >= POT_LAYOUT_BOUNDS.minZ && point.z <= POT_LAYOUT_BOUNDS.maxZ;
  }

  /** 从期望槽位向外找最近的合法槽位，避免牌堆保护把多个资产摞压到同一点。 */
  function resolveBankrollSlot(p, preferredSlot) {
    const seat = HOLDEM_PHYSICAL.seats[p.id];
    const occupiedSlots = new Set(p.bankrollPiles.map((pile) => pile.slot));
    const occupiedWorld = p.bankrollPiles.map((pile) => pile.world);
    const start = Math.max(0, Math.floor(preferredSlot));
    for (let offset = 0; offset < 160; offset += 1) {
      const candidates = offset === 0 ? [start] : [start + offset, start - offset];
      for (const slot of candidates) {
        if (slot < 0 || occupiedSlots.has(slot)) continue;
        const world = holdemBankrollPileAt(seat.id, slot);
        if (isInsideDealerDeckGuard(world) || towersOverlap(world, occupiedWorld)) continue;
        return { slot, world };
      }
    }
    throw new Error(`${p.profile.name} 的筹码区没有可用安全槽位`);
  }

  function clearBankroll(p, { resetSlots = true } = {}) {
    for (const chip of p.bankrollChips) chipLayer.remove(chip);
    p.bankrollChips = [];
    p.bankrollPiles = [];
    if (resetSlots) p.bankrollSlotCount = 0;
  }

  /** 槽位编号越大越靠资产区外围；返回值始终按由内向外排序。 */
  function freeBankrollSlots(p) {
    const occupied = new Set(p.bankrollPiles.map((pile) => pile.slot));
    return Array.from({ length: p.bankrollSlotCount }, (_, index) => index)
      .filter((slot) => !occupied.has(slot));
  }

  /** 新筹码优先占用最内侧空槽，资产区不再随机留下空洞。 */
  function nearestFreeBankrollSlot(p) {
    const free = freeBankrollSlots(p);
    return free.length ? free[0] : p.bankrollSlotCount;
  }

  /**
   * 保持各摞内部和相对顺序不变，只把整摞依次移到最内侧的合法槽位。
   * 对左侧资产区表现为向右收拢，对右侧资产区表现为向左收拢。
   */
  async function compactBankrollPiles(p, duration = 300) {
    const ordered = [...p.bankrollPiles].sort((a, b) => a.slot - b.slot);
    const targets = [];
    let candidate = 0;
    let moved = false;
    for (const pile of ordered) {
      let world;
      while (!world) {
        const point = holdemBankrollPileAt(p.id, candidate);
        if (!isInsideDealerDeckGuard(point) && !towersOverlap(point, targets.map((item) => item.world))) {
          world = point;
        } else {
          candidate += 1;
        }
      }
      targets.push({ pile, slot: candidate, world });
      candidate += 1;
    }

    const moves = [];
    for (const target of targets) {
      const { pile, slot, world } = target;
      if (pile.slot !== slot) {
        moved = true;
        pile.chips.forEach((chip, level) => {
          moves.push(chipLayer.moveTo(chip, { world, level, duration }));
        });
      }
      pile.slot = slot;
      pile.world = world;
    }
    p.bankrollPiles = ordered;
    p.bankrollSlotCount = targets.length ? targets.at(-1).slot + 1 : 0;
    if (moves.length) await Promise.all(moves);
    return moved;
  }

  function createBankrollPile(p, value, slot = nearestFreeBankrollSlot(p)) {
    const resolved = resolveBankrollSlot(p, slot);
    const pile = { value, slot: resolved.slot, world: resolved.world, chips: [] };
    p.bankrollPiles.push(pile);
    p.bankrollSlotCount = Math.max(p.bankrollSlotCount, resolved.slot + 1);
    return pile;
  }

  /** 根据库存创建资产区；面额组随机打散，但始终从内向外占用压紧后的合法槽位。 */
  async function renderBankroll(p) {
    clearBankroll(p);
    const groups = [];
    for (const value of CHIP_VALUES) {
      for (const count of stackHeights(p.chipInventory.get(value) ?? 0)) {
        groups.push({ value, count });
      }
    }
    // Fisher-Yates 只随机各面额摞的排列顺序；槽位不能随机，否则首次下注后的
    // compactBankrollPiles 会消除空洞，造成整个资产区看起来被重新创建。
    for (let i = groups.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [groups[i], groups[j]] = [groups[j], groups[i]];
    }
    for (const { value, count } of groups) {
      const pile = createBankrollPile(p, value);
      // eslint-disable-next-line no-await-in-loop
      const chips = await chipLayer.stack({
        value, count, x: L.seats[p.id].seat.x, y: L.seats[p.id].seat.y,
        world: pile.world, animate: false,
      });
      pile.chips.push(...chips.filter(Boolean));
      p.bankrollChips.push(...pile.chips);
    }
  }

  function selectChipCounts(inventory, amount) {
    const chosen = new Map();
    function visit(index, remaining) {
      if (remaining === 0) return true;
      if (index >= CHIP_VALUES.length) return false;
      const value = CHIP_VALUES[index];
      const max = Math.min(inventory.get(value) ?? 0, Math.floor(remaining / value));
      for (let count = max; count >= 0; count -= 1) {
        chosen.set(value, count);
        if (visit(index + 1, remaining - count * value)) return true;
      }
      chosen.delete(value);
      return false;
    }
    return visit(0, amount) ? chosen : null;
  }

  /**
   * 精确配码失败时，按荷官补码的方向选择拆分源：先算出当前组合还缺的
   * 最小面额，再从该面额向上找最近且未被当前付款占用的筹码。
   *
   * 例如需要 5 时优先拆 25，而不是从 1000 开始逐级拆；若现有 25 已经
   * 被本次付款占用，则先拆 100 补出新的 25，下一轮再继续拆成 5。
   */
  function findNearestChangeSource(inventory, amount) {
    let remaining = amount;
    const reserved = new Map();
    for (const value of CHIP_VALUES) {
      const count = Math.min(inventory.get(value) ?? 0, Math.floor(remaining / value));
      reserved.set(value, count);
      remaining -= count * value;
    }
    if (remaining === 0) return -1;

    const missingIndex = CHIP_VALUES.findIndex((value) => value <= remaining);
    if (missingIndex < 0) return -1;
    for (let index = missingIndex - 1; index >= 0; index -= 1) {
      const value = CHIP_VALUES[index];
      if ((inventory.get(value) ?? 0) > (reserved.get(value) ?? 0)) return index;
    }

    // 正常牌局中总资产足够时，上面一定能找到未占用筹码；保留此回退以兼容
    // 非标准库存，仍坚持从缺失面额向上寻找最近来源。
    for (let index = missingIndex - 1; index >= 0; index -= 1) {
      if ((inventory.get(CHIP_VALUES[index]) ?? 0) > 0) return index;
    }
    return -1;
  }

  async function makeExactChange(p, amount) {
    let selected = selectChipCounts(p.chipInventory, amount);
    while (!selected) {
      const sourceIndex = findNearestChangeSource(p.chipInventory, amount);
      if (sourceIndex < 0) throw new Error(`无法为 ${p.profile.name} 配出下注 ${amount}`);
      const from = CHIP_VALUES[sourceIndex];
      const to = CHIP_VALUES[sourceIndex + 1];
      // 只拆涉及找零的一枚实体筹码：源筹码先上浮离场，换出的低面额
      // 再从空中按摞落下；整个动画结束后才继续下注。
      const source = takePhysicalChips(p, new Map([[from, 1]]))[0];
      await chipLayer.vanish([source], { duration: 360, lift: .13 });
      // 外围源摞被取空后，先把现有筹码整体向内压紧，再落下找零筹码。
      await compactBankrollPiles(p);
      const replacements = await createBankrollChips(p, to, from / to);
      p.chipInventory.set(to, (p.chipInventory.get(to) ?? 0) + replacements.length);
      selected = selectChipCounts(p.chipInventory, amount);
    }
    return selected;
  }

  function takePhysicalChips(p, selected) {
    const out = [];
    for (const [value, count] of selected) {
      let remaining = count;
      // slot 越大越靠外围；左右两侧均先从各自最外端的摞顶取码。
      const piles = p.bankrollPiles.filter((pile) => pile.value === value)
        .sort((a, b) => b.slot - a.slot);
      for (const pile of piles) {
        while (remaining > 0 && pile.chips.length) {
          const chip = pile.chips.pop();
          out.push(chip);
          p.bankrollChips.splice(p.bankrollChips.indexOf(chip), 1);
          remaining -= 1;
        }
      }
      if (remaining) throw new Error(`${p.profile.name} 的 ${value} 筹码实体不足`);
      p.chipInventory.set(value, (p.chipInventory.get(value) ?? 0) - count);
    }
    // 整摞取空便释放槽位；调用方会在当前取码动画结束后压紧其余筹码摞。
    p.bankrollPiles = p.bankrollPiles.filter((pile) => pile.chips.length > 0);
    return out;
  }

  function nextBetPile(p, value) {
    // 一摞只允许一种面额；此前这里没有按 value 过滤，后续加注会把不同
    // 颜色的筹码塞进同一摞，既难辨认，也容易出现重叠闪烁。
    let pile = p.betPiles.find((item) => item.value === value && item.level < STACK_MAX - 1);
    if (pile) return pile;
    const seat = HOLDEM_PHYSICAL.seats[p.id];
    if (!p.betAnchor) {
      p.betAnchor = {
        x: seat.bet.x,
        z: seat.bet.z,
      };
    }
    const index = p.betPiles.length;
    const occupied = p.betPiles.map((item) => ({ x: item.x, z: item.z }));
    const guarded = compactHexCandidates(p.betAnchor, 7).find((point) =>
      !isInsideDealerDeckGuard(point) && !towersOverlap(point, occupied));
    if (!guarded) throw new Error(`${p.profile.name} 的下注区没有可用安全位置`);
    pile = {
      value,
      x: guarded.x,
      z: guarded.z,
      level: -1,
    };
    p.betPiles.push(pile);
    return pile;
  }

  async function moveStakeFromBankroll(p, amount) {
    if (amount <= 0) return;
    audio.play('chip.handle', { volume: .48 });
    let selected = selectChipCounts(p.chipInventory, amount);
    if (!selected) selected = await makeExactChange(p, amount);
    const chips = takePhysicalChips(p, selected);
    await Promise.all(chips.map((chip) => {
      const pile = nextBetPile(p, chip.value);
      pile.level += 1;
      return chipLayer.moveTo(chip, {
        world: { x: pile.x, z: pile.z },
        level: pile.level,
        duration: 280 + Math.random() * 180,
      });
    }));
    // 下注优先取外围筹码；若释放了槽位，就让剩余资产整摞向内补位。
    await compactBankrollPiles(p);
    p.betChips.push(...chips);
    audio.play('chip.lay', { volume: .58 });
  }

  /**
   * 弃牌按座位左右分流：自己和 1~3 号进左堆，4~6 号进右堆。
   * 每张牌用不同的径向偏移与角度，形成自然散落而非整齐队列。
   */
  async function discardHoleCards(p) {
    const sideIndex = p.id <= 3 ? 0 : 1;
    const side = sideIndex === 0 ? -1 : 1;
    const base = HOLDEM_PHYSICAL.core.discardAreas[sideIndex];
    const batch = discardCounts[sideIndex]++;

    await Promise.all(p.holeCards.map((card) => cards.flip(card, false)));
    p.holeCards.forEach((card, index) => {
      const angle = Math.random() * Math.PI * 2;
      const radius = .012 + Math.random() * .045 + batch * .003;
      const world = {
        x: base[0] + Math.cos(angle) * radius,
        z: base[1] + Math.sin(angle) * radius * .72,
      };
      const rot = side * (10 + Math.random() * 24) + (Math.random() - .5) * 34;
      cards.moveTo(card, L.pot.x + side * 185, L.pot.y - 45, {
        world,
        rot,
        dur: 300 + index * 70,
        stackIndex: batch * 2 + index,
      });
    });
  }

  /**
   * 为公池生成确定性的紧凑蜂窝布局。每摞最多20枚且只含一种面额；
   * 非法格点直接跳过，绝不把多个目标点挤到牌堆禁区的同一条边界。
   */
  function layoutPotChips(chips) {
    const base = HOLDEM_PHYSICAL.core.potArea;
    const towers = [];

    for (const value of CHIP_VALUES) {
      const sameValue = chips.filter((chip) => chip.value === value);
      for (let offset = 0; offset < sameValue.length; offset += STACK_MAX) {
        towers.push({ value, chips: sameValue.slice(offset, offset + STACK_MAX) });
      }
    }

    const candidates = compactHexCandidates({ x: base[0], z: base[1] }, 12)
      .filter((point) => insidePotBounds(point) && !isInsideDealerDeckGuard(point));
    if (candidates.length < towers.length) {
      throw new Error(`公池安全位置不足：需要 ${towers.length}，可用 ${candidates.length}`);
    }
    const assignments = [];

    towers.forEach((tower, towerIndex) => {
      const point = candidates[towerIndex];
      tower.chips.forEach((chip, level) => assignments.push({
        chip, x: point.x, z: point.z, level,
      }));
    });
    return assignments;
  }

  async function arrangePotChips(chips, duration = 420) {
    const moves = layoutPotChips(chips).map(({ chip, x, z, level }) =>
      chipLayer.moveTo(chip, { world: { x, z }, level, duration }));
    await Promise.all(moves);
  }

  /** 把本轮下注并入全局公池网格。 */
  async function collectBetChips(contributors) {
    const chips = contributors.flatMap((p) => p.betChips);
    if (!chips.length) return;
    audio.play('chip.handle', { volume: .58 });
    await arrangePotChips([...potChips, ...chips], 360 + Math.random() * 120);
    potChips.push(...chips);
    audio.play('chip.stack', { volume: .58 });
  }

  function countsFromChips(chips) {
    const counts = new Map(CHIP_VALUES.map((value) => [value, 0]));
    for (const chip of chips) counts.set(chip.value, (counts.get(chip.value) ?? 0) + 1);
    return counts;
  }

  async function makePotChange(amount) {
    let selected = selectChipCounts(countsFromChips(potChips), amount);
    while (!selected) {
      const available = countsFromChips(potChips);
      const sourceIndex = findNearestChangeSource(available, amount);
      if (sourceIndex < 0) throw new Error(`公池无法找零 ${amount}`);
      const from = CHIP_VALUES[sourceIndex];
      const to = CHIP_VALUES[sourceIndex + 1];
      const source = potChips.find((chip) => chip.value === from);
      potChips.splice(potChips.indexOf(source), 1);
      await chipLayer.vanish([source], { duration: 360, lift: .13 });

      const base = HOLDEM_PHYSICAL.core.potArea;
      const occupied = [...new Map(
        layoutPotChips(potChips).map(({ x, z }) => [`${x.toFixed(5)}:${z.toFixed(5)}`, { x, z }]),
      ).values()];
      const changeWorld = compactHexCandidates({ x: base[0], z: base[1] }, 12).find((point) =>
        insidePotBounds(point) && !isInsideDealerDeckGuard(point) && !towersOverlap(point, occupied));
      if (!changeWorld) throw new Error('公池找零区没有可用安全位置');
      const replacements = await chipLayer.stack({
        value: to,
        count: from / to,
        x: L.pot.x,
        y: L.pot.y,
        // 先从公池右侧找零区上方落下，再统一归入无碰撞网格。
        world: changeWorld,
        fromAbove: true,
      });
      potChips.push(...replacements.filter(Boolean));
      await arrangePotChips(potChips, 220);
      selected = selectChipCounts(countsFromChips(potChips), amount);
    }
    audio.play('chip.handle', { volume: .42 });
    return selected;
  }

  function takePotChips(selected) {
    const out = [];
    for (const [value, count] of selected) {
      let remaining = count;
      for (let i = potChips.length - 1; i >= 0 && remaining > 0; i -= 1) {
        if (potChips[i].value !== value) continue;
        out.push(potChips[i]);
        potChips.splice(i, 1);
        remaining -= 1;
      }
      if (remaining) throw new Error(`公池 ${value} 筹码不足`);
    }
    return out;
  }

  function nextBankrollPile(p, value, { forceNew = false } = {}) {
    const candidates = p.bankrollPiles
      .filter((pile) => pile.value === value && pile.chips.length < STACK_MAX)
      .sort((a, b) => a.slot - b.slot);
    if (!forceNew && candidates.length) return candidates[0];
    return createBankrollPile(p, value);
  }

  /**
   * 局部找零时让所得筹码从空中逐枚落下，不触碰其他资产摞。
   * 同一次拆分连续补入同一摞，满 20 枚才使用下一个空槽，避免筹码散落。
   */
  async function createBankrollChips(p, value, count) {
    const created = [];
    let remaining = count;
    let pile = p.bankrollPiles
      .filter((item) => item.value === value && item.chips.length < STACK_MAX)
      .sort((a, b) => a.slot - b.slot)[0];
    while (remaining > 0) {
      if (!pile || pile.chips.length >= STACK_MAX) {
        pile = createBankrollPile(p, value);
      }
      const amount = Math.min(remaining, STACK_MAX - pile.chips.length);
      // eslint-disable-next-line no-await-in-loop -- 当前摞落稳后才能安全使用下一槽位
      const incoming = await chipLayer.stack({
        value,
        count: amount,
        x: L.seats[p.id].seat.x,
        y: L.seats[p.id].seat.y,
        world: pile.world,
        baseLevel: pile.chips.length,
        fromAbove: true,
      });
      const live = incoming.filter(Boolean);
      if (!live.length) throw new Error(`${p.profile.name} 的找零筹码创建失败`);
      pile.chips.push(...live);
      p.bankrollChips.push(...live);
      created.push(...live);
      remaining -= live.length;
    }
    return created;
  }

  /**
   * 把实体筹码增量加入资产区。已有资产为空时（典型为 All in 获胜），
   * 允许清空旧槽位历史并为整批回款随机重建；否则任何已有筹码摞都不移动。
   */
  async function givePhysicalChips(p, chips) {
    if (!chips.length) return;
    const rebuild = p.bankrollChips.length === 0;
    if (rebuild) {
      p.bankrollPiles = [];
      p.bankrollSlotCount = 0;
    }

    const moves = [];
    audio.play('chip.handle', { volume: .62 });

    if (rebuild) {
      // 先按面额切成随机高度的小组，再打乱组顺序，使 All in 回款后的面额
      // 自然穿插在随机槽位，而不是按颜色整齐排队。
      const groups = [];
      for (const value of CHIP_VALUES) {
        const same = chips.filter((chip) => chip.value === value);
        let offset = 0;
        for (const count of stackHeights(same.length)) {
          groups.push(same.slice(offset, offset + count));
          offset += count;
        }
      }
      for (let i = groups.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [groups[i], groups[j]] = [groups[j], groups[i]];
      }
      p.bankrollSlotCount = groups.length;
      const slots = Array.from({ length: groups.length }, (_, index) => index);
      for (const group of groups) {
        const slot = slots.splice(Math.floor(Math.random() * slots.length), 1)[0];
        const pile = createBankrollPile(p, group[0].value, slot);
        group.forEach((chip, level) => {
          pile.chips.push(chip);
          p.bankrollChips.push(chip);
          p.chipInventory.set(chip.value, (p.chipInventory.get(chip.value) ?? 0) + 1);
          moves.push(chipLayer.moveTo(chip, { world: pile.world, level, duration: 430 + Math.random() * 220 }));
        });
      }
    } else {
      for (const chip of chips) {
        const pile = nextBankrollPile(p, chip.value);
        const level = pile.chips.length;
        pile.chips.push(chip);
        p.bankrollChips.push(chip);
        p.chipInventory.set(chip.value, (p.chipInventory.get(chip.value) ?? 0) + 1);
        moves.push(chipLayer.moveTo(chip, { world: pile.world, level, duration: 430 + Math.random() * 220 }));
      }
    }
    await Promise.all(moves);
    await compactBankrollPiles(p);
    audio.play('chip.stack', { volume: .68 });
  }

  async function transferPotAwards(awards) {
    for (const [id, amount] of awards) {
      if (amount <= 0) continue;
      // eslint-disable-next-line no-await-in-loop
      const selected = await makePotChange(amount);
      const chips = takePotChips(selected);
      // eslint-disable-next-line no-await-in-loop
      await givePhysicalChips(players[id], chips);
    }
  }

  function totalPot() {
    return players.reduce((s, p) => s + p.totalBet, 0);
  }

  /* ═════ 行动顺序 ═════ */

  function livePlayers() {
    return players.filter((p) => !p.folded);
  }

  function canActPlayers() {
    return players.filter((p) => !p.folded && !p.allIn);
  }

  function nextActive(from) {
    for (let n = 1; n <= players.length; n += 1) {
      const i = (from + n) % players.length;
      if (!players[i].folded) return i;
    }
    return from;
  }

  function nextCanAct(from) {
    for (let n = 1; n <= players.length; n += 1) {
      const i = (from + n) % players.length;
      if (!players[i].folded && !players[i].allIn) return i;
    }
    return from;
  }

  function resetActed() {
    for (const p of players) {
      if (!p.folded && !p.allIn) p.acted = false;
    }
  }

  function bettingRoundComplete() {
    const able = canActPlayers();
    if (!able.length) return true;
    return able.every((p) => p.acted && p.streetBet === currentBet);
  }

  async function setDealer(index) {
    const seat = HOLDEM_PHYSICAL.seats[index];
    if (!seat) return;
    const tangentLength = Math.hypot(seat.tangent.x, seat.tangent.z) || 1;
    // 庄家筹码必须和资产分居扑克区两侧：资产在左就放右上，资产在右就放左上。
    // bankrollArcDirection 已按各座位的实际画面逐一锁定，因此取反比猜测世界坐标左右可靠。
    const dealerSide = -seat.bankrollArcDirection;
    const horizontal = {
      x: seat.tangent.x / tangentLength * dealerSide,
      z: seat.tangent.z / tangentLength * dealerSide,
    };
    // 比上一版横向多退 31mm、向桌心多退 21mm，和两张底牌留出明确空隙。
    const world = protectChipFromDealerDeck({
      x: seat.handCenter.x + horizontal.x * .110 + seat.inward.x * .085,
      z: seat.handCenter.z + horizontal.z * .110 + seat.inward.z * .085,
    });
    // 扑克桥接层会把布局角取反；CylinderGeometry 的顶面 UV 字符轴又比牌面差 90°。
    // 在扑克实际角度上顺时针补偿 90°，D 才会与对应玩家看到的牌面文字同向。
    const dealerRotation = -seat.yaw - Math.PI / 2;
    if (!dealerChip) {
      // 第一手只创建一次；后续按钮轮转始终复用同一个实体 Mesh。
      dealerChip = await chipLayer.place({
        value: 'D', x: L.seats[index].hand.x, y: L.seats[index].hand.y,
        world, rotation: dealerRotation, jitter: 0,
      });
      return;
    }

    audio.play('chip.handle', { volume: .5 });
    await chipLayer.moveTo(dealerChip, {
      world,
      level: 0,
      duration: 620,
      rotation: dealerRotation,
    });
    audio.play('chip.lay', { volume: .48 });
  }

  function setTurn(index) {
    for (const p of players) p.seatUi.setTurn(p.id === index);
  }

  /* ═════ 对话 ═════ */

  function sayAction(p, type, fallback) {
    // 玩家操作不自动代他说话，只写战报
    if (p.profile.self) return;

    const list = p.profile.lines?.[type] ?? [];
    const text = list.length ? list[Math.floor(Math.random() * list.length)] : fallback;
    if (!text) return;

    panel.say({ name: p.profile.name, text, avatar: p.profile.avatar });
    p.seatUi.say?.(text, 2200);
  }

  /* ═════ 小工具 ═════ */

  function nameOf(i) {
    return players[i].profile.name;
  }

  function streetName() {
    return { flop: '翻牌', turn: '转牌', river: '河牌' }[street] ?? street;
  }

  function cardLabel(id) {
    const suits = { S: '♠', H: '♥', D: '♦', C: '♣' };
    return `${suits[id[0]]}${id.slice(1)}`;
  }

  /**
   * 所有会清空操作栏的异步流程都从这里启动。若动画、找零或结算意外失败，
   * 不能只在控制台留下 rejected Promise，否则玩家看到的就是永久“卡住”。
   */
  function launchFlow(task, label) {
    let result;
    try {
      result = typeof task === 'function' ? task() : task;
    } catch (error) {
      return recoverFlow(error, label);
    }
    return Promise.resolve(result).catch((error) => recoverFlow(error, label));
  }

  function recoverFlow(error, label) {
    console.error(`德州流程异常（${label}）`, error);
    busy = false;
    topStatus.show('牌局异常 · 请重新载入', {
      error: true,
    });
    panel.log(`<span class="lose">${label}失败：${error?.message ?? error}</span>`);
    actions.set([{ id: 'reload', label: '重新载入', sub: 'RELOAD' }], () => location.reload());
  }

  const checkpointChips = players.map((p) => p.chips);
  const saved = readWalletTableSave('holdem');
  function saveHand(phase, number = handNo) {
    const deltas = {};
    for (const p of players) deltas[p.walletKey] = (deltas[p.walletKey] ?? 0) + p.chips - checkpointChips[p.id];
    const snapshot = { version: 1, phase, handNo: number, dealerIndex, events: logState.tableLog };
    if (phase === 'active') Object.assign(snapshot, {
      deck, board, street, currentBet, minRaise, acting,
      pot: potChips.map((chip) => chip.value),
      seats: players.map(({ chips, hole, folded, allIn, streetBet, totalBet, acted, betChips }) =>
        ({ chips, hole, folded, allIn, streetBet, totalBet, acted, betValues: betChips.map((chip) => chip.value) })),
    });
    if (checkpointWalletTable('holdem', snapshot, deltas)) {
      for (const p of players) checkpointChips[p.id] = p.chips;
    }
  }
  function readHand() {
    if (saved?.version !== 1 || !Number.isInteger(saved.handNo) || saved.handNo < 1
      || !players[saved.dealerIndex]) return false;
    if (saved.phase === 'between') {
      logState.tableLog = Array.isArray(saved.events) ? saved.events : [];
      handNo = saved.handNo;
      dealerIndex = saved.dealerIndex;
      return false;
    }
    const validCards = (ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string' && /^[SHDC](?:[2-9]|10|[JQKA])$/.test(id));
    const validChips = (values) => Array.isArray(values) && values.every((value) => CHIP_VALUES.includes(value));
    const sum = (values) => values.reduce((a, b) => a + b, 0);
    const amount = (value) => Number.isSafeInteger(value) && value >= 0;
    if (saved.phase !== 'active' || !validCards(saved.deck) || !validCards(saved.board) || !validChips(saved.pot)
      || !['preflop', 'flop', 'turn', 'river'].includes(saved.street)
      || !amount(saved.currentBet) || !amount(saved.minRaise)
      || !Number.isInteger(saved.acting) || saved.acting < -1 || saved.acting >= players.length
      || !Array.isArray(saved.seats) || saved.seats.length !== players.length
      || !saved.seats.every((p) => p && amount(p.chips) && amount(p.streetBet) && amount(p.totalBet)
        && p.totalBet >= p.streetBet && validCards(p.hole) && p.hole.length <= 2
        && validChips(p.betValues) && sum(p.betValues) === p.streetBet)
      || sum(saved.pot) !== saved.seats.reduce((n, p) => n + p.totalBet - p.streetBet, 0)) return false;
    ({ handNo, dealerIndex, deck, board, street, currentBet, minRaise, acting } = saved);
    logState.tableLog = Array.isArray(saved.events) ? saved.events : [];
    for (const p of players) {
      const { betValues, ...state } = saved.seats[p.id];
      Object.assign(p, state);
      checkpointChips[p.id] = p.chips;
      p.seatUi.setChips(p.chips);
    }
    return true;
  }
  async function redrawHand() {
    hasStarted = true;
    overview.resetForHand(Object.fromEntries(players.map((p) => [p.id, p.chips])), dealerIndex);
    overview.beginDealing();
    await ensureVisualDeck();
    await setDealer(dealerIndex);
    for (const p of players) {
      p.seatUi.setOut(p.folded);
      if (p.folded) overview.setAction(p.id, { action: 'fold', amount: p.streetBet });
      else if (p.streetBet) overview.setAction(p.id, { action: 'call', amount: p.streetBet, allIn: p.allIn });
      if (!p.folded) for (const [index, id] of p.hole.entries()) {
        const at = slotAt(L.seats[p.id].hand, index, 2);
        const physical = HOLDEM_PHYSICAL.seats[p.id];
        const side = index - .5;
        const world = { x: physical.handCenter.x + physical.handStep.x * side, z: physical.handCenter.z + physical.handStep.z * side };
        p.holeCards.push(await cards.create({ id, ...at, world, rot: physical.yaw * 180 / Math.PI, faceUp: p.profile.self, concealed: !p.profile.self }));
        overview.dealCard(p.id, id, { hidden: !p.profile.self });
        takeVisualDeckSource();
      }
      for (const value of saved.seats[p.id].betValues) {
        const pile = nextBetPile(p, value);
        p.betChips.push(await chipLayer.place({ value, world: pile, level: ++pile.level }));
      }
    }
    for (const [i, id] of board.entries()) {
      const at = slotAt(L.board, i, board.length);
      const world = HOLDEM_PHYSICAL.core.board[i + Math.floor((5 - board.length) / 2)];
      const card = await cards.create({ id, ...at, world });
      cards.setInspectable(card, true);
      boardCards.push(card);
      overview.dealCommunityCard(id);
      takeVisualDeckSource();
    }
    for (const { chip, x, z, level } of layoutPotChips(saved.pot.map((value) => ({ value })))) {
      potChips.push(await chipLayer.place({ value: chip.value, world: { x, z }, level }));
    }
    overview.setPot(totalPot());
    await runTurn();
  }

  /* ═════ 启动 ═════ */

  panel.log('欢迎来到 <b>七人德州扑克</b>');
  panel.log(`盲注 ${SMALL_BLIND}/${BIG_BLIND}，每人 ${START_CHIPS} 筹码`);
  launchFlow(async () => {
    const resume = readHand();
    // 入桌先按各席当前余额摆码，完成后再允许发牌，避免重复创建或提前扣盲注。
    await Promise.all(players.map((p) => {
      ensureChipInventory(p);
      return p.chips > 0 ? renderBankroll(p) : Promise.resolve();
    }));
    if (resume) return redrawHand();
    actions.set([saved?.version === 1 && saved.phase === 'between' && handNo > 1
      ? { id: 'next', label: '下一手', sub: 'NEXT HAND' }
      : { id: 'start', label: '开始游戏', sub: 'START' }], () => launchFlow(startHand, '开始游戏'));
  }, '摆放筹码');

  return {
    askChat: modelChat.ask,
    get started() {
      return hasStarted;
    },
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
