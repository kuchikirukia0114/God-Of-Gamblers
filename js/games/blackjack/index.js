import { formatBlackjackInfo, getBlackjackAgent, requestBlackjackAction, requestBlackjackChat, setBlackjackInfoReader } from './model-actions.js';
import { createModelChat, publishModelMessages } from '../../core/model-turn.js';
import { recordTableEvent } from '../../core/table-log.mjs';
/**
 * 21 点
 *
 * 流程：下注 → 发牌 → 玩家决策 → 庄家补牌 → 结算 → 下一局
 *
 * 规则在 rules.js（纯函数），这里只负责把规则结果翻译成动画。
 */

import { deck52 } from '../../core/atlas.js';
import { createCardLayer } from '../../pieces/card.js';
import { createChipLayer } from '../../pieces/chip.js';
import { createTopStatus } from '../../ui/hud/top-status/top-status.js';
import { createBlackjackBet } from '../../ui/hud/blackjack-bet/blackjack-bet.js';
import { createHoldemActions } from '../../ui/hud/holdem-actions/holdem-actions.js';
import {
  createBlackjackPlayerOverview, formatBlackjackMoney,
} from '../../ui/hud/blackjack-player-overview/blackjack-player-overview.js';
import { createGameCallout } from '../../ui/hud/game-callout/game-callout.js';
import { BLACKJACK as L, slotAt } from '../../table/layout.js';
import {
  BLACKJACK_BET_SPOTS, BLACKJACK_PLAYER_REGIONS, CARD, buildSeats, tableHeightFor,
} from '../../original-stage/layout.mjs';
import {
  handValue, dealerShouldHit, settle, shuffle, canDouble,
  shouldDouble, insuranceStake, insurancePayout, evenMoneySettlement, changeSourceValue,
} from './rules.js';
import { getBalance, checkpointWalletTable, readWalletTableSave } from '../../core/wallet.js';

const START_CHIPS = 2000;
const MIN_BET = 5;
const BET_STEP = 5;
const CHIP_VALUES = [1000, 500, 100, 25, 5, 1];
const BANKROLL_STACK_MAX = 20;
const DEALER_CHIP_VALUES = [1000, 500, 100, 25, 5, 1];
const DEALER_CHIP_STACK_SIZE = 20;
// 筹码直径约 3.9cm；中心距取 12cm，使相邻满摞之间保留约两个筹码直径的净空。
const DEALER_CHIP_SPACING = .12;
// 左右收码堆离中柱 4cm；相邻面额最内侧两堆之间仍保留约 1mm 安全缝。
const DEALER_SIDE_OFFSET = .04;
const DEALER_CHIP_Z = -.405;
// 非大发牌阶段放在荷官右手侧；补牌直接从这个固定位置抽出。
const DEALER_DECK_WORLD = { x: .43, z: -.365 };
// 只有初始两轮大发牌时，整叠牌才移动到荷官正前方中轴。
const DEALER_DECK_DEAL_WORLD = { x: 0, z: -.22 };
const DEALER_DECK_HOVER = .055;
const DEALER_DECK_CARD_COUNT = 52;
// 收牌后偶尔播放一次纯视觉洗牌，平均约每 6～7 局出现一次。
const AUTO_VISUAL_SHUFFLE_CHANCE = .15;
const NPC_BET_LEVELS = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250];
const NPC_BET_THINK_MIN = 160;
const NPC_BET_THINK_MAX = 420;
// 五席统一把资产筹码放在各自视角的扑克左侧、紧贴桌边；不做逐座位左右分支。
// 两行错落分布在下注圈之前，避免再沿法线排成一条竖线。
const BANKROLL_LEFT_OFFSET = .105;
// 筹码直径约3.9cm；5cm槽距配合不超过1.5mm的随机偏移，仍保留安全缝隙。
const BANKROLL_COLUMN_SPACING = .05;
const BANKROLL_ROW_INSETS = [.035, .085];
const SELF_BANKROLL_SHIFT_TOWARD_SEAT_CENTER = .025;
const BANKROLL_JITTER = .0015;
// 筹码半径约 1.95cm；额外留 7mm，防止曲线切线平移后的筹码边缘穿入木沿。
const BANKROLL_EDGE_CLEARANCE = .027;
const BLACKJACK_FELT_HALF_WIDTH = .86;
const BLACKJACK_FELT_HALF_DEPTH = .46;
// NPC 身份牌配置；我方另用自己的钱包头像。
const BLACKJACK_NPC_PROFILES = [
  { seatIndex: 0, name: '赫敏', portrait: 'hermione', risk: .028, volatility: .45, chase: .05 },
  { seatIndex: 1, name: '罗恩', portrait: 'ron', risk: .052, volatility: 1.05, chase: .38 },
  { seatIndex: 3, name: '卢娜', portrait: 'luna', risk: .038, volatility: .90, chase: .12 },
  { seatIndex: 4, name: '金妮', portrait: 'ginny', risk: .060, volatility: .65, chase: .22 },
];
const PROFILE_TABLE_Y = tableHeightFor('blackjack') + .0012;

export function startBlackjack({ table, audio, panel }) {
  const cards = createCardLayer(table, audio);
  const chips = createChipLayer(table, audio);

  /* ═════ 静态布局 ═════ */

  table.addSpot({ ...L.bet, label: '下注' });

  /* ═════ UI ═════ */

  const physicalSeats = buildSeats();
  const profileWorld = (seatIndex) => ({
    ...BLACKJACK_PLAYER_REGIONS[seatIndex].profile,
    tableY: PROFILE_TABLE_Y,
  });
  const npcPlayers = BLACKJACK_NPC_PROFILES.map((profile) => {
    const seat = physicalSeats[profile.seatIndex];
    const profileUi = table.stage.profiles.create({
      id: `blackjack-player-${profile.seatIndex + 1}`,
      world: profileWorld(seat.index),
      name: profile.name,
      portrait: profile.portrait,
      chips: Math.max(0, Math.round(getBalance(profile.portrait))),
    });
    return {
      ...profile,
      chips: Math.max(0, Math.round(getBalance(profile.portrait))),
      bet: 0,
      insuranceBet: 0,
      evenMoney: false,
      insuranceChips: [],
      doubled: false,
      bustSettled: false,
      ids: [],
      cards: [],
      seat,
      profileUi,
      bankrollChips: [],
      bankrollPiles: [],
      betChips: [],
      lastResult: 'push',
      streak: 0,
    };
  });

  table.stage.profiles.create({
    id: 'blackjack-self',
    world: profileWorld(2),
    name: '您',
    portraitUrl: './assets/portraits/hud/self.png',
    showChips: false,
  });

  // 荷官只保留回合和发言提示，不在桌面放身份牌。
  const dealerProfile = table.stage.profiles.create({
    id: 'blackjack-dealer',
    world: { x: 0, z: -.46, tableY: PROFILE_TABLE_Y },
    name: '荷官',
    showCard: false,
    showChips: false,
  });

  const profileActors = () => [dealerProfile, ...npcPlayers.map((npc) => npc.profileUi)];

  /** 资料卡发言互斥：新角色开口前，立即关闭其他人的气泡。 */
  function clearProfileSpeech(except = null) {
    for (const actor of profileActors()) {
      if (actor === except) continue;
      actor.thinking(false);
      actor.say('');
    }
  }

  function profileThinking(actor, on) {
    if (on) clearProfileSpeech(actor);
    actor.thinking(on);
  }

  function profileSay(actor, text, ms = 0) {
    clearProfileSpeech(actor);
    actor.thinking(false);
    actor.say(text, ms);
  }

  const topStatus = createTopStatus(table.root);
  const betHud = createBlackjackBet(table.root, audio, placeBet);
  const playerActions = createHoldemActions(table.root, audio, {
    ariaLabel: '21点操作',
  });

  /* ═════ 状态 ═════ */

  let shoe = [];
  let bank = Math.max(0, Math.round(getBalance('self')));
  let bet = 0;

  let selfInsuranceBet = 0;
  let selfInsuranceChips = [];
  let selfEvenMoney = false;
  let selfDoubled = false;
  let round = 1;
  let roundSettled = false;
  let collectingCards = false;
  let playerActionBusy = false;
  let resolveSelfTurn = null;

  /** @type {string[]} */
  let playerIds = [];
  /** @type {string[]} */
  let dealerIds = [];
  /** @type {object[]} 庄家牌的句柄，翻底牌时要用 */
  let dealerCards = [];
  /** @type {object[]} 玩家牌的句柄 */
  let playerCards = [];

  const selfBankroll = {
    seatIndex: 2,
    self: true,
    bankrollChips: [],
    bankrollPiles: [],
    betChips: [],
  };

  const logState = { tableLog: [] };
  const modelChat = createModelChat({
    request: (text, isCurrent, signal) => requestBlackjackChat({ names: names(), view: describeTable(), text, isCurrent, signal }),
    publish: showReply,
  });
  let phaseLabel = '下注', order = [2, 0, 1, 3, 4], currentOptions, actionToken = 0;
  const names = () => [0, 1, 2, 3, 4, 5].map((seat) => seat === 2 ? '玩家' :
    getBlackjackAgent(seat)?.name || npcPlayers.find((npc) => npc.seatIndex === seat)?.name || '庄家');
  function describeTable() {
    return {
      phase: phaseLabel, order,
      dealerCards: dealerCards.filter((card) => card.faceUp).map((card) => card.id),
      dealerHidden: dealerCards.some((card) => !card.faceUp), events: logState.tableLog,
      players: allBankrollOwners().map((owner) => ({
        seat: owner.seatIndex, bet: owner.self ? bet : owner.bet, chips: bankrollBalance(owner),
        cards: (owner.self ? playerCards : owner.cards).filter((card) => card.faceUp).map((card) => card.id),
        status: owner.bustSettled ? '爆牌' : owner.seatIndex === order[0] ? '行动中' : order.includes(owner.seatIndex) ? '等待' : '已行动',
      })),
    };
  }
  function updateInfo(phase, seats, options) {
    phaseLabel = phase; order = seats; currentOptions = options;
    window.dispatchEvent(new Event('casino2d-table-info-changed'));
  }
  function record(seat, ...items) { recordTableEvent(logState, { type: 'action', seat, items }); }
  window.addEventListener('casino2d-public-table-speech', ({ detail }) => {
    if (detail?.game === 'blackjack' && typeof detail.text === 'string' && detail.text.trim()) {
      recordTableEvent(logState, { type: 'speech', seat: 2, text: detail.text.trim() });
    }
  });
  setBlackjackInfoReader((kind) => formatBlackjackInfo(kind, describeTable(), 2, names(), order[0] === 2 ? currentOptions : null));
  function betOptions(balance) {
    const range = { min: MIN_BET, max: Math.floor(balance / BET_STEP) * BET_STEP, step: BET_STEP };
    return { actions: range.max >= range.min ? ['bet'] : [], bet: range };
  }
  function insuranceOptions(natural, balance, stake) {
    return { actions: natural ? ['even_money', 'decline_insurance'] :
      stake > 0 && balance >= stake ? ['insure', 'decline_insurance'] : ['decline_insurance'], insurance: stake };
  }
  function playOptions(ids, balance, stake) {
    return { actions: canDouble(ids, balance, stake) ? ['hit', 'stand', 'double'] : ['hit', 'stand'] };
  }
  async function askAction(owner, options, phase, remaining) {
    const seat = owner.seatIndex, token = ++actionToken;
    updateInfo(phase, remaining, options);
    try {
      return await requestBlackjackAction({ seat, names: names(), view: describeTable(), options,
        isCurrent: () => actionToken === token && phaseLabel === phase && order[0] === seat });
    } catch (error) { console.warn('21 点模型动作失败：', error.message); return null; }
  }
  function showReply(reply) {
    const labels = names();
    for (const { seat, text } of publishModelMessages(logState, reply)) {
      const avatar = getBlackjackAgent(seat)?.avatar || npcPlayers.find((npc) => npc.seatIndex === seat)?.portrait;
      panel.say({ name: labels[seat], text, avatar });
    }
  }

  const dealerPiles = new Map();
  const dealerStartX = -(DEALER_CHIP_VALUES.length - 1) * DEALER_CHIP_SPACING / 2;
  let chipInventoriesReady = false;
  let visualDeck = null;
  let shufflingDeck = false;
  const overview = createBlackjackPlayerOverview(table.root, {
    players: [
      ...npcPlayers.map((npc) => ({
        id: npc.seatIndex, name: npc.name, balance: npc.chips,
        portrait: `./assets/portraits/hud/${npc.portrait}.png`,
      })),
      { id: 'self', name: '您', balance: bank, portrait: './assets/portraits/hud/self.png' },
    ],
  });
  const callout = createGameCallout(table.root, audio, {
    // 提示音素材集中由 core/audio.js 的语义映射管理；设为 null 即可静音。
    sounds: { action: null, allIn: null, showdown: null, blackjack: 'game.blackjack' },
  });

  const overviewId = (owner) => (owner.self ? 'self' : owner.seatIndex);

  /* ═════ 牌靴 ═════ */

  /**
   * 六副牌的牌靴。剩不到一半就重洗——
   * 真赌场就是这么干的，也避免发到一半没牌。
   */
  function reshoe({ sound = true } = {}) {
    const all = [];
    for (let i = 0; i < 6; i += 1) all.push(...deck52());
    shoe = shuffle(all);
    if (sound) audio.play('card.shuffle', { volume: .6 });
    panel.log('牌靴已重新洗牌');
  }

  function draw() {
    if (shoe.length < 52 * 3) reshoe();
    return shoe.pop();
  }

  reshoe();

  /** 利用下注思考时间预热牌靴顶部候选牌面；不等待、不抽牌，也不改变实际牌序。 */
  function prepareUpcomingCardFaces(count = 18) {
    const ids = shoe.slice(-count);
    cards.prepareFaces?.(ids).catch(() => {});
  }

  /* ═════ 下注阶段 ═════ */

  async function toBetting({ betweenRounds = false } = {}) {
    if (collectingCards || shufflingDeck) return;
    if (betweenRounds) audio.play('round.next');
    playerActions.clear();
    playerActionBusy = false;
    roundSettled = betweenRounds;
    if (betweenRounds) {
      modelChat.cancel();
      logState.tableLog = [];
    }
    bet = 0;
    selfInsuranceBet = 0;
    selfInsuranceChips = [];
    selfEvenMoney = false;
    selfDoubled = false;
    playerIds = [];
    dealerIds = [];
    dealerCards = [];
    playerCards = [];
    for (const npc of npcPlayers) {
      // NPC 破产后在新一局下注前补足，随后一次性重建对应资产堆。
      if (npc.chips < MIN_BET) {
        for (const chip of npc.bankrollChips) chips.remove(chip);
        npc.bankrollChips = [];
        npc.bankrollPiles = [];
        npc.chips = START_CHIPS;
        npc.profileUi.setChips(npc.chips);

        if (chipInventoriesReady) {
          // eslint-disable-next-line no-await-in-loop -- 只重建获得救济的该席资产
          await renderBankroll(npc);
        }
      }
      npc.bet = 0;
      npc.insuranceBet = 0;
      npc.evenMoney = false;
      npc.insuranceChips = [];
      npc.doubled = false;
      npc.bustSettled = false;
      npc.ids = [];
      npc.cards = [];
      npc.betChips = [];
      npc.profileUi.setTag(null);
      npc.profileUi.setTurn(false);
    }
    selfBankroll.betChips = [];
    selfBankroll.bustSettled = false;

    cards.clear();
    clearProfileSpeech();
    dealerProfile.setTag(null);
    dealerProfile.setTurn(false);

    betHud.show(false);
    if (!chipInventoriesReady) {
      await initializeChipInventories();
    } else {
      // 破产救济只重建该玩家自己的实体资产，不触碰持续存在的荷官库存。
      for (const owner of allBankrollOwners()) {
        if (owner.bankrollChips.length === 0 && bankrollBalance(owner) > 0) {
          // eslint-disable-next-line no-await-in-loop -- 按席补充，避免并发创建尖峰
          await renderBankroll(owner);
        } else if (betweenRounds) {
          // eslint-disable-next-line no-await-in-loop -- 换码完成后才开放下一局下注
          await upgradeBankrollChips(owner);
        }
      }
    }
    betHud.configure({
      min: MIN_BET,
      max: Math.floor(bank / BET_STEP) * BET_STEP,
      step: BET_STEP,
      value: Math.min(25, bank),
    });
    overview.resetForBetting(Object.fromEntries([
      ...npcPlayers.map((npc) => [String(npc.seatIndex), npc.chips]),
      ['self', bank],
    ]));
    betHud.show(true);
    topStatus.show('BET', { english: true });
    updateInfo('下注', [2, 0, 1, 3, 4], betOptions(bank));
    saveRound('betting');
    // 玩家选择下注金额期间分批上传下一轮最可能用到的牌面。
    prepareUpcomingCardFaces();
  }

  async function placeBet(amount) {
    if (collectingCards || shufflingDeck || bet > 0) return;
    roundSettled = false;
    const nextBet = Math.min(bank, Math.max(MIN_BET, Math.round(amount / BET_STEP) * BET_STEP));
    if (nextBet > bank) return;
    bet = nextBet;
    bank -= bet;
    record(2, 'bet', bet);

    overview.setBet('self', { balance: bank, amount: bet, animating: true });

    betHud.show(false);
    topStatus.hide();
    // 按真实座次逐家决策并推出下注；NPC 的思考、余额变化与筹码动画都错峰发生。
    for (let seatIndex = 0; seatIndex < 5; seatIndex += 1) {
      const owner = seatIndex === 2
        ? selfBankroll : npcPlayers.find((item) => item.seatIndex === seatIndex);
      let amount = bet;
      let reply = null;
      clearProfileSpeech();
      if (!owner.self) {
        profileThinking(owner.profileUi, true);
        // eslint-disable-next-line no-await-in-loop -- 模拟每位玩家独立思考，避免同时下注
        await sleep(NPC_BET_THINK_MIN + Math.random() * (NPC_BET_THINK_MAX - NPC_BET_THINK_MIN));
        owner.profileUi.thinking(false);
        reply = await askAction(owner, betOptions(owner.chips), '下注', npcPlayers.filter((npc) => npc.seatIndex >= seatIndex).map((npc) => npc.seatIndex));
        owner.bet = reply?.action.amount ?? chooseNpcBet(owner);
        amount = owner.bet;
        owner.chips -= amount;

        overview.setBet(overviewId(owner), { balance: owner.chips, amount, animating: true });
        owner.profileUi.setChips(owner.chips);
        profileSay(owner.profileUi, `下注 ${amount}`, 0);
        panel.log(`${owner.name} 下注 <b>${amount}</b>`);
      }
      // eslint-disable-next-line no-await-in-loop -- 有意错峰，避免五家筹码同时动画造成卡顿
      await moveBetFromBankroll(owner, amount);
      overview.setBet(overviewId(owner), {
        balance: owner.self ? bank : owner.chips, amount, animating: false,
      });
      if (!owner.self) {
        record(owner.seatIndex, 'bet', amount);
        showReply(reply);
        owner.profileUi.say('');
      }
    }
    clearProfileSpeech();
    toDealing();
  }

  async function initializeChipInventories() {
    chips.clear();
    for (const owner of allBankrollOwners()) {
      owner.bankrollChips = [];
      owner.bankrollPiles = [];
      owner.betChips = [];
      // eslint-disable-next-line no-await-in-loop -- 分席创建，降低初始化时的并发峰值
      await renderBankroll(owner);
    }
    await renderDealerChipRow();
    await resetVisualDeck();
    chipInventoriesReady = true;
  }

  async function resetVisualDeck() {
    visualDeck?.destroy();
    visualDeck = await cards.createDeck({
      world: DEALER_DECK_WORLD,
      count: DEALER_DECK_CARD_COUNT,
      // 平时放置、初始大发牌和后续补牌均保持纵向；只有洗牌演出临时横放。
      rot: 0,
    });
    visualDeck.onClick(() => { playDeckShuffle(); });
  }

  /**
   * 点击牌堆播放整套洗牌演出。只操作可视牌堆，不改变牌靴数据与任何余额；
   * 发牌、结算或整理进行中一律忽略点击。
   */
  async function playDeckShuffle({ automatic = false } = {}) {
    if (shufflingDeck || !visualDeck) return false;
    // 自动洗牌由收牌流程内部调用；手动点击仅允许在尚未下注或本局已经结束时触发。
    if (!automatic && (collectingCards || (bet > 0 && !roundSettled))) return false;
    shufflingDeck = true;
    betHud.show(false);
    topStatus.hide();
    try {
      if (visualDeck.count < DEALER_DECK_CARD_COUNT) await resetVisualDeck();
      audio.play('card.shove', { volume: .5 });
      await visualDeck.moveTo(DEALER_DECK_DEAL_WORLD, {
        lift: DEALER_DECK_HOVER,
        duration: 420,
      });
      // 洗牌前整叠原地旋转为横向。
      await visualDeck.rotateTo(90, { duration: 260 });
      visualDeck.setExpandedShadows(true);
      await visualDeck.shuffle({
        // 桥牌回弹使用扇牌声；连续抽底洗牌使用 card.shuffle，并把音频实例返回给
        // 动画，使重复切牌动作持续到该音效真正结束。
        onPhase: (phase) => {
          if (phase === 'bridgeReleaseCue') return audio.play('card.fan', { volume: .56 });
          if (phase === 'cut') return audio.play('card.shuffle', { volume: .62 });
          return null;
        },
      });
      visualDeck.setExpandedShadows(false);
      // 洗牌结束先恢复纵向，再回到荷官右侧固定位置。
      await visualDeck.rotateTo(0, { duration: 260 });
      audio.play('card.shove', { volume: .48 });
      await visualDeck.moveTo(DEALER_DECK_WORLD, { duration: 420 });
      return true;
    } catch (error) {
      console.error('洗牌动画失败', error);
      visualDeck?.setExpandedShadows(false);
      await visualDeck?.rotateTo(0, { duration: 180 }).catch(() => {});
      return false;
    } finally {
      shufflingDeck = false;
      // 手动洗牌可能发生在下注阶段；演出结束后恢复投注入口。
      if (!collectingCards && !roundSettled && bet === 0) {
        betHud.show(true);
        topStatus.show('BET', { english: true });
      }
    }
  }

  function takeVisualDeckSource() {
    return visualDeck?.takeTop() ?? { world: DEALER_DECK_WORLD };
  }

  async function renderDealerChipRow() {
    dealerPiles.clear();
    for (let index = 0; index < DEALER_CHIP_VALUES.length; index += 1) {
      const value = DEALER_CHIP_VALUES[index];
      const centerX = dealerStartX + index * DEALER_CHIP_SPACING;
      // eslint-disable-next-line no-await-in-loop -- 逐摞创建，避免六个满摞同时上传造成瞬时卡顿
      const center = await chips.stack({
        value,
        count: DEALER_CHIP_STACK_SIZE,
        x: 600,
        y: 120,
        world: {
          x: centerX,
          z: DEALER_CHIP_Z,
        },
        animate: false,
      });
      dealerPiles.set(value, {
        value,
        centerX,
        center: center.filter(Boolean),
        right: [],
        left: [],
      });
    }
  }

  function dealerPileWorld(pile, side) {
    const offset = side === 'right' ? DEALER_SIDE_OFFSET : side === 'left' ? -DEALER_SIDE_OFFSET : 0;
    return { x: pile.centerX + offset, z: DEALER_CHIP_Z };
  }

  /** 收码固定先右后左；左右满摞后先兑换，再接收尚未落位的筹码。 */
  async function receiveDealerChips(incoming) {
    let offset = 0;
    while (offset < incoming.length) {
      const value = incoming[offset].value;
      const pile = dealerPiles.get(value);
      if (!pile) throw new Error(`荷官不支持 ${value} 面额`);
      if (pile.right.length === DEALER_CHIP_STACK_SIZE
        && pile.left.length === DEALER_CHIP_STACK_SIZE) {
        // eslint-disable-next-line no-await-in-loop -- 必须先腾空左右收码堆
        await exchangeDealerOverflow(value);
        continue;
      }
      const side = pile.right.length < DEALER_CHIP_STACK_SIZE ? 'right' : 'left';
      const target = pile[side];
      const batch = [];
      while (offset < incoming.length && incoming[offset].value === value
        && target.length + batch.length < DEALER_CHIP_STACK_SIZE) {
        batch.push(incoming[offset++]);
      }
      const baseLevel = target.length;
      target.push(...batch);
      audio.play('chip.handle', { volume: .5 });
      // eslint-disable-next-line no-await-in-loop -- 一批落稳后才判断是否触发兑换
      await Promise.all(batch.map((chip, index) => chips.moveTo(chip, {
        world: dealerPileWorld(pile, side),
        level: baseLevel + index,
        duration: 320 + Math.random() * 160,
      })));
      if (pile.right.length === DEALER_CHIP_STACK_SIZE
        && pile.left.length === DEALER_CHIP_STACK_SIZE) {
        // eslint-disable-next-line no-await-in-loop -- 满堆兑换可能继续向上连锁
        await exchangeDealerOverflow(value);
      }
    }
    audio.play('chip.stack', { volume: .56 });
  }

  async function exchangeDealerOverflow(value) {
    const pile = dealerPiles.get(value);
    if (pile.right.length < DEALER_CHIP_STACK_SIZE
      || pile.left.length < DEALER_CHIP_STACK_SIZE) return;
    const exchanged = [...pile.right, ...pile.left];
    pile.right = [];
    pile.left = [];
    await chips.vanish(exchanged, { duration: 380, lift: .13 });

    const higherIndex = DEALER_CHIP_VALUES.indexOf(value) - 1;
    // 1000 是最高面额：满出的两摞直接收入桌外银行。
    if (higherIndex < 0) return;
    const higher = DEALER_CHIP_VALUES[higherIndex];
    await createDealerReceipts(higher, exchanged.length * value / higher);
  }

  /** 兑换所得筹码从空中落入高一级面额的右/左收码堆。 */
  async function createDealerReceipts(value, count) {
    let remaining = count;
    while (remaining > 0) {
      const pile = dealerPiles.get(value);
      if (pile.right.length === DEALER_CHIP_STACK_SIZE
        && pile.left.length === DEALER_CHIP_STACK_SIZE) {
        // eslint-disable-next-line no-await-in-loop
        await exchangeDealerOverflow(value);
        continue;
      }
      const side = pile.right.length < DEALER_CHIP_STACK_SIZE ? 'right' : 'left';
      const target = pile[side];
      const amount = Math.min(remaining, DEALER_CHIP_STACK_SIZE - target.length);
      // eslint-disable-next-line no-await-in-loop -- 落完当前摞才能安全触发连锁兑换
      const created = await chips.stack({
        value,
        count: amount,
        x: 600,
        y: 120,
        world: dealerPileWorld(pile, side),
        baseLevel: target.length,
        fromAbove: true,
      });
      target.push(...created.filter(Boolean));
      remaining -= amount;
      if (pile.right.length === DEALER_CHIP_STACK_SIZE
        && pile.left.length === DEALER_CHIP_STACK_SIZE) {
        // eslint-disable-next-line no-await-in-loop
        await exchangeDealerOverflow(value);
      }
    }
  }

  async function replenishDealerCenter(value) {
    const pile = dealerPiles.get(value);
    if (pile.center.length) return;
    const valueIndex = DEALER_CHIP_VALUES.indexOf(value);
    if (valueIndex === 0) {
      // 最高面额由桌外银行补充，避免牌桌因荷官资金耗尽而停局。
      pile.center.push(...(await chips.stack({
        value, count: DEALER_CHIP_STACK_SIZE, x: 600, y: 120,
        world: dealerPileWorld(pile, 'center'), fromAbove: true,
      })).filter(Boolean));
      return;
    }

    const higher = DEALER_CHIP_VALUES[valueIndex - 1];
    const sourceCount = DEALER_CHIP_STACK_SIZE * value / higher;
    await consumeDealerChipsForExchange(higher, sourceCount);
    pile.center.push(...(await chips.stack({
      value, count: DEALER_CHIP_STACK_SIZE, x: 600, y: 120,
      world: dealerPileWorld(pile, 'center'), fromAbove: true,
    })).filter(Boolean));
  }

  /**
   * 为换码消耗上一级筹码。每批先完成浮起消失，再在必要时补中柱，
   * 防止尚未离场的旧筹码与刚补下来的新筹码占据同一空间。
   */
  async function consumeDealerChipsForExchange(value, count) {
    const pile = dealerPiles.get(value);
    let remaining = count;
    while (remaining > 0) {
      let source;
      let sourceName;
      if (pile.left.length) {
        source = pile.left;
        sourceName = 'left';
      } else if (pile.right.length) {
        source = pile.right;
        sourceName = 'right';
      } else {
        if (!pile.center.length) {
          // eslint-disable-next-line no-await-in-loop -- 上一级也可能递归向更高面额换码
          await replenishDealerCenter(value);
        }
        source = pile.center;
        sourceName = 'center';
      }

      const amount = Math.min(remaining, source.length);
      const batch = source.splice(source.length - amount, amount).reverse();
      // eslint-disable-next-line no-await-in-loop -- 旧筹码离场后才允许补充同一中柱
      await chips.vanish(batch, { duration: 360, lift: .13 });
      remaining -= amount;

      if (sourceName === 'center' && !pile.center.length) {
        // eslint-disable-next-line no-await-in-loop -- 空中柱必须立刻恢复为完整一摞
        await replenishDealerCenter(value);
      }
    }
  }

  async function renderBankroll(owner) {
    // 稳定打散：不同面额不会从大到小排队，同一余额重复刷新时也不会跳位。
    const groups = bankrollGroups(bankrollBalance(owner)).sort((a, b) =>
      stableNoise(owner.seatIndex, a.value, a.ordinal, 0)
      - stableNoise(owner.seatIndex, b.value, b.ordinal, 0));
    for (let slot = 0; slot < groups.length; slot += 1) {
      const { value, count } = groups[slot];
      const world = bankrollPileWorld(owner.seatIndex, slot, value);
      // eslint-disable-next-line no-await-in-loop -- 逐摞创建，避免五席资产同时上传/布局
      const pileChips = await chips.stack({
        value, count, x: 600, y: 350, world, animate: false,
      });
      const liveChips = pileChips.filter(Boolean);
      owner.bankrollPiles.push({ value, slot, world, chips: liveChips });
      owner.bankrollChips.push(...liveChips);
    }
  }

  function allBankrollOwners() {
    return [...npcPlayers.filter((npc) => npc.seatIndex < 2), selfBankroll,
      ...npcPlayers.filter((npc) => npc.seatIndex > 2)];
  }

  function bankrollBalance(owner) {
    return owner.self ? bank : owner.chips;
  }

  function chooseNpcBet(npc) {
    const balance = npc.chips;
    // 连胜时略微加注；激进角色输后可能追注，谨慎角色则主动降注。
    const momentum = npc.lastResult === 'win'
      ? 1 + Math.min(3, npc.streak) * .12
      : npc.lastResult === 'lose'
        ? 1 + npc.chase * Math.min(3, npc.streak)
        : 1;
    const noise = 1 + (Math.random() * 2 - 1) * npc.volatility;
    const target = balance * npc.risk * momentum * Math.max(.35, noise);
    // 单局最多投入当前资产的 12.5%，避免随机策略几局内直接失去可玩性。
    const cap = Math.max(MIN_BET, Math.floor(balance * .125 / BET_STEP) * BET_STEP);
    const legal = NPC_BET_LEVELS.filter((value) => value <= balance && value <= cap);
    if (!legal.length) return Math.min(balance, MIN_BET);
    return legal.reduce((best, value) =>
      Math.abs(value - target) < Math.abs(best - target) ? value : best, legal[0]);
  }

  function selectPhysicalChipCounts(owner, amount) {
    const available = new Map(CHIP_VALUES.map((value) => [value, []]));
    for (const chip of owner.bankrollChips) available.get(chip.value)?.push(chip);
    const selectedCounts = new Map();

    function visit(index, remaining) {
      if (remaining === 0) return true;
      if (index >= CHIP_VALUES.length) return false;
      const value = CHIP_VALUES[index];
      const max = Math.min(available.get(value).length, Math.floor(remaining / value));
      for (let count = max; count >= 0; count -= 1) {
        selectedCounts.set(value, count);
        if (visit(index + 1, remaining - value * count)) return true;
      }
      selectedCounts.delete(value);
      return false;
    }

    return visit(0, amount) ? selectedCounts : null;
  }

  function takePhysicalChips(owner, selectedCounts) {
    const selected = [];
    for (const [value, count] of selectedCounts) {
      if (!count) continue;
      const same = owner.bankrollPiles.filter((pile) => pile.value === value).reverse();
      let remaining = count;
      for (const pile of same) {
        while (remaining > 0 && pile.chips.length) {
          const chip = pile.chips.pop();
          selected.push(chip);
          owner.bankrollChips.splice(owner.bankrollChips.indexOf(chip), 1);
          remaining -= 1;
        }
      }
      if (remaining) throw new Error(`座位 ${owner.seatIndex + 1} 的 ${value} 筹码不足`);
    }
    owner.bankrollPiles = owner.bankrollPiles.filter((pile) => pile.chips.length);
    return selected;
  }

  function nextBankrollPile(owner, value) {
    const existing = owner.bankrollPiles.find((pile) =>
      pile.value === value && pile.chips.length < BANKROLL_STACK_MAX);
    if (existing) return existing;
    const occupied = new Set(owner.bankrollPiles.map((pile) => pile.slot));
    let slot = 0;
    while (occupied.has(slot)) slot += 1;
    const pile = {
      value,
      slot,
      world: bankrollPileWorld(owner.seatIndex, slot, value),
      chips: [],
    };
    owner.bankrollPiles.push(pile);
    return pile;
  }

  /** 把退回或赔付的实体筹码增量放回玩家资产区，其他现有筹码不移动。 */
  async function givePhysicalChips(owner, incoming) {
    if (!incoming.length) return;
    const moves = [];
    audio.play('chip.handle', { volume: .58 });
    for (const chip of incoming) {
      const pile = nextBankrollPile(owner, chip.value);
      const level = pile.chips.length;
      pile.chips.push(chip);
      owner.bankrollChips.push(chip);
      moves.push(chips.moveTo(chip, {
        world: pile.world,
        level,
        duration: 390 + Math.random() * 190,
      }));
    }
    await Promise.all(moves);
    audio.play('chip.stack', { volume: .62 });
  }

  /** 局间将成对的 500 收成 1000，保留零头及其他面额原位。 */
  async function upgradeBankrollChips(owner) {
    const pairs = Math.floor(owner.bankrollChips.filter((chip) => chip.value === 500).length / 2);
    for (let i = 0; i < pairs; i += 1) {
      const pile = nextBankrollPile(owner, 1000);
      // eslint-disable-next-line no-await-in-loop -- 用实际落位后的数量计算下一枚的堆高
      const replacement = await chips.place({
        value: 1000, x: 600, y: 350, world: pile.world, level: pile.chips.length,
      });
      if (!replacement) {
        if (!pile.chips.length) owner.bankrollPiles = owner.bankrollPiles.filter((item) => item !== pile);
        break;
      }
      pile.chips.push(replacement);
      owner.bankrollChips.push(replacement);
      const exchanged = takePhysicalChips(owner, new Map([[500, 2]]));
      for (const chip of exchanged) chips.remove(chip);
    }
  }

  function bankrollChipCounts(owner) {
    const counts = new Map(DEALER_CHIP_VALUES.map((value) => [value, 0]));
    for (const chip of owner.bankrollChips) {
      counts.set(chip.value, (counts.get(chip.value) ?? 0) + 1);
    }
    return counts;
  }

  function bankrollPhysicalTotal(owner) {
    return owner.bankrollChips.reduce((sum, chip) => sum + Number(chip.value), 0);
  }

  async function payDealerProfit(owner, amount) {
    if (amount <= 0) return;
    let remaining = amount;
    for (const value of DEALER_CHIP_VALUES) {
      let needed = Math.floor(remaining / value);
      remaining -= needed * value;
      const pile = dealerPiles.get(value);

      while (needed > 0) {
        let source;
        let sourceName;
        if (pile.left.length) {
          source = pile.left;
          sourceName = 'left';
        } else if (pile.right.length) {
          source = pile.right;
          sourceName = 'right';
        } else {
          if (!pile.center.length) {
            // eslint-disable-next-line no-await-in-loop -- 补满中柱后才能继续赔付
            await replenishDealerCenter(value);
          }
          source = pile.center;
          sourceName = 'center';
        }

        const count = Math.min(needed, source.length);
        const batch = source.splice(source.length - count, count).reverse();
        // 先让这一批筹码真正离开荷官区，再检查是否需要补柱；避免新旧筹码穿插重叠。
        // eslint-disable-next-line no-await-in-loop -- 赔付顺序必须保持左、右、中
        await givePhysicalChips(owner, batch);
        needed -= count;

        if (sourceName === 'center' && !pile.center.length) {
          // 即使本次赔付刚好结束，也立即补满空中柱，不把空位留到下一次赔付。
          // eslint-disable-next-line no-await-in-loop -- 补码动画属于当前赔付流程的一部分
          await replenishDealerCenter(value);
        }
      }
    }
    if (remaining) throw new Error(`荷官无法精确赔付 ${amount}`);
  }

  async function makeExactPhysicalChange(owner, amount) {
    let selected = selectPhysicalChipCounts(owner, amount);
    while (!selected) {
      const availableCounts = new Map(CHIP_VALUES.map((value) => [value, 0]));
      for (const chip of owner.bankrollChips) {
        availableCounts.set(chip.value, (availableCounts.get(chip.value) ?? 0) + 1);
      }
      const from = changeSourceValue(CHIP_VALUES, availableCounts, amount);
      if (from == null) {
        throw new Error(`座位 ${owner.seatIndex + 1} 无法为下注 ${amount} 找零`);
      }
      const sourceIndex = CHIP_VALUES.indexOf(from);
      const to = CHIP_VALUES[sourceIndex + 1];
      const sourcePile = owner.bankrollPiles.find((pile) =>
        pile.value === from && pile.chips.length);
      const source = sourcePile.chips.pop();
      owner.bankrollChips.splice(owner.bankrollChips.indexOf(source), 1);
      chips.remove(source);
      if (!sourcePile.chips.length) {
        owner.bankrollPiles.splice(owner.bankrollPiles.indexOf(sourcePile), 1);
      }

      const replacementCount = from / to;
      for (let index = 0; index < replacementCount; index += 1) {
        const pile = nextBankrollPile(owner, to);
        // eslint-disable-next-line no-await-in-loop -- 只拆当前找零所需的一枚筹码
        const chip = await chips.place({
          value: to,
          x: 600,
          y: 350,
          world: pile.world,
          level: pile.chips.length,
        });
        if (chip) {
          pile.chips.push(chip);
          owner.bankrollChips.push(chip);
        }
      }
      selected = selectPhysicalChipCounts(owner, amount);
    }
    return selected;
  }

  function betPileCenters(owner, incoming) {
    const center = BLACKJACK_BET_SPOTS[owner.seatIndex];
    const values = [...new Set([...owner.betChips, ...incoming].map((chip) => chip.value))]
      .sort((a, b) => CHIP_VALUES.indexOf(a) - CHIP_VALUES.indexOf(b));
    if (values.length === 1) return new Map([[values[0], { x: center[0], z: center[1] }]]);

    // 多摞围绕下注圈中心紧凑排布。半径按摞数增长，最近两摞仍保留约 3mm 缝隙。
    const radiusByCount = { 2: .022, 3: .027, 4: .031, 5: .036 };
    const radius = radiusByCount[values.length] ?? .036;
    const startAngle = -Math.PI / 2 + owner.seatIndex * .11;
    return new Map(values.map((value, index) => {
      const angle = startAngle + index * Math.PI * 2 / values.length;
      return [value, {
        x: center[0] + Math.cos(angle) * radius,
        z: center[1] + Math.sin(angle) * radius,
      }];
    }));
  }

  async function moveBetFromBankroll(owner, amount) {
    if (amount <= 0) return;
    let selectedCounts = selectPhysicalChipCounts(owner, amount);
    if (!selectedCounts) selectedCounts = await makeExactPhysicalChange(owner, amount);
    const selected = takePhysicalChips(owner, selectedCounts);
    const centers = betPileCenters(owner, selected);
    audio.play('chip.handle', { volume: .42 });

    // 如果原先只有一摞、这次新增了其他面额，先把旧摞从中心让到紧凑簇的位置。
    const existingLevels = new Map();
    await Promise.all(owner.betChips.map((chip) => {
      const level = existingLevels.get(chip.value) ?? 0;
      existingLevels.set(chip.value, level + 1);
      return chips.moveTo(chip, {
        world: centers.get(chip.value), level, duration: 180,
      });
    }));

    const incomingLevels = new Map(existingLevels);
    // 每批最多两枚：保留玩家逐手推出的节奏，同时避免逐枚串行导致等待过长。
    for (let offset = 0; offset < selected.length; offset += 2) {
      const batch = selected.slice(offset, offset + 2);
      await Promise.all(batch.map((chip, index) => {
        const level = incomingLevels.get(chip.value) ?? 0;
        incomingLevels.set(chip.value, level + 1);
        owner.betChips.push(chip);
        return chips.moveTo(chip, {
          world: centers.get(chip.value),
          level,
          duration: 250 + index * 55 + Math.random() * 90,
        });
      }));
      if (offset + 2 < selected.length) {
        // eslint-disable-next-line no-await-in-loop -- 批次间留出手部动作节奏
        await sleep(65 + Math.random() * 55);
      }
    }
  }

  function bankrollPileWorld(seatIndex, slot, value) {
    const region = BLACKJACK_PLAYER_REGIONS[seatIndex];
    const [inwardX, inwardZ] = region.inward;
    // tangent 是该座位视角的右侧，取负值即统一向玩家左侧偏移。
    const tangentX = -inwardZ;
    const tangentZ = inwardX;
    const row = slot % BANKROLL_ROW_INSETS.length;
    const column = Math.floor(slot / BANKROLL_ROW_INSETS.length);
    // 奇数行错开半格形成紧凑蜂窝簇；槽位间距始终大于筹码直径。
    const stagger = row ? BANKROLL_COLUMN_SPACING * .5 : 0;
    // 只沿席位切线往我方中线收，不改变离桌沿的内收量。
    const left = BANKROLL_LEFT_OFFSET
      - (seatIndex === selfBankroll.seatIndex ? SELF_BANKROLL_SHIFT_TOWARD_SEAT_CENTER : 0)
      + column * BANKROLL_COLUMN_SPACING + stagger
      + (stableNoise(seatIndex, slot, value, 1) - .5) * BANKROLL_JITTER * 2;
    const inset = BANKROLL_ROW_INSETS[row]
      + (stableNoise(seatIndex, slot, value, 2) - .5) * BANKROLL_JITTER * 2;
    return keepBankrollInsideFelt({
      x: region.edge[0] + inwardX * inset - tangentX * left,
      z: region.edge[1] + inwardZ * inset - tangentZ * left,
    });
  }

  /**
   * 21 点玩家侧是半椭圆。沿某席固定切线横移后会逐渐切入木沿，
   * 因此把过近的筹码沿“候选点 → 椭圆中心”方向推回安全内圈。
   */
  function keepBankrollInsideFelt(point) {
    const centerZ = -BLACKJACK_FELT_HALF_DEPTH;
    const safeHalfWidth = BLACKJACK_FELT_HALF_WIDTH - BANKROLL_EDGE_CLEARANCE;
    const safeDepth = BLACKJACK_FELT_HALF_DEPTH * 2 - BANKROLL_EDGE_CLEARANCE;
    const nx = point.x / safeHalfWidth;
    const nz = (point.z - centerZ) / safeDepth;
    const radius = Math.hypot(nx, nz);
    if (radius <= 1) return point;
    return {
      x: point.x / radius,
      z: centerZ + (point.z - centerZ) / radius,
    };
  }

  /** 无状态伪随机数：让散放自然，但每次刷新同一摞仍落在相同位置。 */
  function stableNoise(a, b, c, channel) {
    const value = Math.sin(
      (a + 1) * 12.9898 + (b + 3) * 78.233 + (c + 5) * 37.719 + channel * 19.19,
    ) * 43758.5453;
    return value - Math.floor(value);
  }

  function bankrollGroups(amount) {
    const counts = new Map(CHIP_VALUES.map((value) => [value, 0]));
    let rest = Math.max(0, Math.floor(amount));

    // 至少保留一组可找零的 500：4×100 + 3×25 + 5×5。
    if (rest >= 500) {
      counts.set(100, 4);
      counts.set(25, 3);
      counts.set(5, 5);
      rest -= 500;
    }
    for (const value of CHIP_VALUES) {
      const count = Math.floor(rest / value);
      counts.set(value, (counts.get(value) ?? 0) + count);
      rest -= count * value;
    }

    const groups = [];
    for (const value of CHIP_VALUES) {
      let count = counts.get(value) ?? 0;
      let ordinal = 0;
      while (count > 0) {
        const pileCount = Math.min(BANKROLL_STACK_MAX, count);
        groups.push({ value, count: pileCount, ordinal });
        count -= pileCount;
        ordinal += 1;
      }
    }
    return groups;
  }

  /* ═════ 发牌 ═════ */

  async function toDealing() {
    updateInfo('发牌', []);
    betHud.show(false);
    topStatus.hide();
    overview.beginDealing();

    panel.log(`第 <b>${round}</b> 局开始，下注 <b>${bet}</b>`);

    // 初始两轮共发 12 张；可视牌不足时先恢复完整一副，再把整叠牌移到荷官手边悬浮。
    while (shufflingDeck) {
      // eslint-disable-next-line no-await-in-loop -- 等待玩家触发的洗牌演出播完再发牌
      await sleep(120);
    }
    if (!visualDeck || visualDeck.count < 12) await resetVisualDeck();
    audio.play('card.shove', { volume: .52 });
    await visualDeck.moveTo(DEALER_DECK_DEAL_WORLD, {
      lift: DEALER_DECK_HOVER,
      duration: 520,
    });

    // 按桌上座次发两轮：四名 NPC 与真人均为明牌，庄家第二张为底牌。
    for (let pass = 0; pass < 2; pass += 1) {
      for (let seatIndex = 0; seatIndex < 5; seatIndex += 1) {
        if (seatIndex === 2) {
          // eslint-disable-next-line no-await-in-loop -- 必须保持真实逐席发牌顺序
          await dealToPlayer();
        } else {
          const npc = npcPlayers.find((item) => item.seatIndex === seatIndex);
          // eslint-disable-next-line no-await-in-loop -- 必须保持真实逐席发牌顺序
          await dealToNpc(npc);
        }
      }
      // eslint-disable-next-line no-await-in-loop -- 每轮最后发给庄家
      await dealToDealer(pass === 0);
    }

    // 大发牌完成，剩余牌堆回到固定牌靴位置；后续补牌直接从这里抽出。
    audio.play('card.shove', { volume: .46 });
    await visualDeck.moveTo(DEALER_DECK_WORLD, { duration: 460 });

    saveRound('dealt');
    await afterInitialDeal();
  }

  async function afterInitialDeal() {
    const p = handValue(playerIds);
    for (const npc of npcPlayers) {
      overview.setWaiting(npc.seatIndex, handValue(npc.ids).total);
    }
    overview.setWaiting('self', p.total);

    // BLACKJACK 中央提示只属于真人玩家；NPC 与荷官天然黑杰克均不触发。
    if (p.blackjack) callout.showBlackjack();

    if (dealerIds[0]?.slice(1) === 'A') {
      await runInsuranceRound();
      if (handValue(dealerIds).blackjack) {
        await revealDealerHole();
        return finish();
      }
    } else if (['10', 'J', 'Q', 'K'].includes(dealerIds[0]?.slice(1))
      && handValue(dealerIds).blackjack) {
      // 荷官十点明牌也必须先窥底牌；确认天然黑杰克后不能让玩家继续要牌或双倍。
      await revealDealerHole();
      return finish();
    }

    await playTableHands();
  }

  async function playTableHands(startSeat = 0) {
    for (let seatIndex = startSeat; seatIndex < 5; seatIndex += 1) {
      saveRound('turns', seatIndex);
      if (seatIndex === 2) {
        // eslint-disable-next-line no-await-in-loop -- 真人必须在真实座次轮到时完成交互
        await playSelfHand();
      } else {
        const npc = npcPlayers.find((item) => item.seatIndex === seatIndex);
        // eslint-disable-next-line no-await-in-loop -- 每席完整结束后才轮到下一席
        await playNpcHand(npc);
      }
    }
    saveRound('turns', 5);
    const everyHandBusted = allBankrollOwners().every((owner) => owner.bustSettled);
    if (everyHandBusted) {
      return finish({ revealHole: false });
    }
    await toDealerTurn();
  }

  async function runInsuranceRound() {
    const selfNatural = handValue(playerIds).blackjack;
    const selfStake = insuranceStake(bet);
    overview.setInsurancePending();
    topStatus.show(selfNatural ? 'EVEN MONEY' : 'INSURANCE', { english: true });

    for (const npc of npcPlayers) {
      const stake = insuranceStake(npc.bet);
      const natural = handValue(npc.ids).blackjack;
      const reply = await askAction(npc, insuranceOptions(natural, npc.chips, stake), '保险',
        [...npcPlayers.filter((item) => item.seatIndex >= npc.seatIndex).map((item) => item.seatIndex), 2]);
      const action = reply?.action.type ?? (stake > 0 && npc.chips >= stake && chooseNpcInsurance(npc) ? 'insure' : 'decline_insurance');
      if (action !== 'insure') {
        npc.evenMoney = action === 'even_money';
        record(npc.seatIndex, action);
        showReply(reply);
        continue;
      }
      npc.insuranceBet = stake;
      npc.chips -= stake;
      npc.profileUi.setChips(npc.chips);

      overview.setActionAnimating(npc.seatIndex, `押保险注 ${formatBlackjackMoney(stake)}`);
      // eslint-disable-next-line no-await-in-loop -- 每席保险筹码独立推出并单独记账
      npc.insuranceChips = await moveSeparateBet(npc, stake);
      overview.setWaiting(npc.seatIndex, handValue(npc.ids).total);
      panel.log(`${npc.name} 押保险注 <b>${stake}</b>`);
      record(npc.seatIndex, 'insure', stake);
      showReply(reply);
    }

    updateInfo('保险', [2], insuranceOptions(selfNatural, bank, selfStake));
    const decision = await requestInsuranceDecision(selfNatural, selfStake);
    if (decision === 'even-money') {
      selfEvenMoney = true;
      record(2, 'even_money');
      overview.setActionAnimating('self', '等额赔付');
      panel.log('你选择了 <b>等额赔付</b>');
    } else if (decision === 'insurance' && bank >= selfStake) {
      selfInsuranceBet = selfStake;
      bank -= selfStake;

      overview.setActionAnimating('self', `押保险注 ${formatBlackjackMoney(selfStake)}`);
      selfInsuranceChips = await moveSeparateBet(selfBankroll, selfStake);
      panel.log(`你押保险注 <b>${selfStake}</b>`);
      record(2, 'insure', selfStake);
    } else record(2, 'decline_insurance');

    playerActions.clear();
    topStatus.hide();
    const dealerBlackjack = handValue(dealerIds).blackjack;
    await settleInsurance(dealerBlackjack);
    for (const npc of npcPlayers) overview.setWaiting(npc.seatIndex, handValue(npc.ids).total);
    overview.setWaiting('self', handValue(playerIds).total);
  }

  function requestInsuranceDecision(evenMoney, stake) {
    return new Promise((resolve) => {
      const accept = evenMoney
        ? { id: 'even-money', label: '等额赔付', sub: 'EVEN MONEY', tone: 'insurance' }
        : { id: 'insurance', label: '押保险注', sub: 'INSURANCE', tone: 'insurance', disabled: bank < stake };
      playerActions.set([
        accept,
        { id: 'decline-insurance', label: '拒绝', sub: 'DECLINE', tone: 'decline' },
      ], resolve);
    });
  }

  function chooseNpcInsurance(npc) {
    const total = handValue(npc.ids).total;
    const chance = .10 + npc.chase * .25 + (total >= 19 ? .12 : 0);
    return Math.random() < chance;
  }

  async function moveSeparateBet(owner, amount) {
    const start = owner.betChips.length;
    await moveBetFromBankroll(owner, amount);
    return owner.betChips.splice(start);
  }

  async function settleInsurance(dealerBlackjack) {
    const insured = [
      ...npcPlayers.filter((npc) => npc.insuranceBet > 0).map((npc) => ({
        owner: npc, stake: npc.insuranceBet, chips: npc.insuranceChips,
      })),
      ...(selfInsuranceBet > 0 ? [{
        owner: selfBankroll, stake: selfInsuranceBet, chips: selfInsuranceChips,
      }] : []),
    ];

    for (const item of insured) {
      if (dealerBlackjack) {
        // eslint-disable-next-line no-await-in-loop -- 逐席返还保险本金并支付 2:1 盈利
        await givePhysicalChips(item.owner, item.chips);
        // eslint-disable-next-line no-await-in-loop
        await payDealerProfit(item.owner, item.stake * 2);
        const back = insurancePayout(item.stake, true);
        if (item.owner.self) {
          bank += back;

        } else {
          item.owner.chips += back;
          item.owner.profileUi.setChips(item.owner.chips);

        }
        panel.log(`${item.owner.self ? '你' : item.owner.name} 保险赢得 <b>${item.stake * 2}</b>`);
      } else {
        const ordered = [...item.chips]
          .sort((a, b) => DEALER_CHIP_VALUES.indexOf(a.value) - DEALER_CHIP_VALUES.indexOf(b.value));
        // eslint-disable-next-line no-await-in-loop -- 庄家无黑杰克时保险立即归荷官
        await receiveDealerChips(ordered);
        panel.log(`${item.owner.self ? '你' : item.owner.name} 输掉保险注 <b>${item.stake}</b>`);
      }
      if (!item.owner.self) item.owner.insuranceChips = [];
    }
    selfInsuranceChips = [];
  }

  async function revealDealerHole() {
    if (dealerCards[1] && !dealerCards[1].faceUp) {
      await cards.flip(dealerCards[1], true);
      record(5, 'reveal', dealerIds[1]);
    }
    overview.revealDealerHole(dealerIds[1]);
  }

  function playSelfHand() {
    if (handValue(playerIds).blackjack) return Promise.resolve();
    return new Promise((resolve) => {
      resolveSelfTurn = resolve;
      audio.play('round.yourTurn');
      showPlayerActions();
    });
  }

  function showPlayerActions() {
    updateInfo('玩家行动', [2, ...npcPlayers.filter((npc) => npc.seatIndex > 2 && !handValue(npc.ids).blackjack).map((npc) => npc.seatIndex), 5], playOptions(playerIds, bank, bet));
    playerActionBusy = false;
    topStatus.show('您的回合');
    overview.setTurn('self', handValue(playerIds).total, '您');
    const items = [
      { id: 'hit', label: '要牌', sub: 'HIT', tone: 'check' },
      { id: 'stand', label: '停牌', sub: 'STAND', tone: 'fold' },
    ];
    if (canDouble(playerIds, bank, bet)) {
      items.push({ id: 'double', label: '双倍下注', sub: 'DOUBLE', tone: 'raise' });
    }
    playerActions.set(items, handlePlayerAction);
  }

  async function handlePlayerAction(action) {
    if (playerActionBusy) return;
    playerActionBusy = true;

    try {
      if (action === 'stand') {
        record(2, 'stand');
        const total = handValue(playerIds).total;
        overview.setStopped('self', total);
        playerActions.clear();
        topStatus.hide();
        finishSelfTurn();
        return;
      }
      if (action === 'double') {
        if (!canDouble(playerIds, bank, bet)) return;
        const originalBet = bet;
        bank -= originalBet;

        overview.setActionAnimating('self', `在 ${handValue(playerIds).total} 点双倍下注`);
        await moveBetFromBankroll(selfBankroll, originalBet);
        bet += originalBet;
        await dealToPlayer({ doubled: true });
        selfDoubled = true;
        record(2, 'double', originalBet, playerIds.at(-1));
        await sleep(260);
        const value = handValue(playerIds);
        panel.log(`你双倍下注至 <b>${bet}</b>，当前 <b>${value.total}</b> 点`);
        if (value.bust) overview.setBusted('self', value.total);
        else overview.setDoubled('self', value.total);
        playerActions.clear();
        topStatus.hide();
        if (value.bust) await settleBustImmediately(selfBankroll, playerCards, playerIds);
        finishSelfTurn();
        return;
      }
      if (action !== 'hit') return;
      const before = handValue(playerIds).total;
      overview.setActionAnimating('self', `${before} 点。轮到您了……`);
      await dealToPlayer();
      record(2, 'hit', playerIds.at(-1));
      await sleep(260);
      const value = handValue(playerIds);
      panel.log(`你要牌，当前 <b>${value.total}</b> 点`);

      if (value.bust || value.total === 21) {
        if (value.bust) overview.setBusted('self', value.total);
        else overview.setStopped('self', value.total);
        playerActions.clear();
        topStatus.hide();
        if (value.bust) await settleBustImmediately(selfBankroll, playerCards, playerIds);
        finishSelfTurn();
        return;
      }
      // 普通要牌后双倍不再合法，但保留第三个按钮槽位，避免其余按钮位移。
      updateInfo('玩家行动', order, playOptions(playerIds, bank, bet));
      saveRound('turns', 2);
      playerActions.setSlotVisible('double', false);
      overview.setTurn('self', value.total, '您');
    } catch (error) {
      console.error('21点玩家行动失败', error);
      panel.log(`<span class="lose">玩家行动失败：${error?.message ?? error}</span>`);
      playerActions.clear();
      topStatus.show('牌局异常 · 请重新载入', { error: true });
      finishSelfTurn();
      return;
    } finally {
      playerActionBusy = false;
    }
  }

  function finishSelfTurn() {
    const resolve = resolveSelfTurn;
    resolveSelfTurn = null;
    resolve?.();
  }

  async function dealToPlayer({ doubled = false } = {}) {
    const id = draw();
    playerIds.push(id);
    const index = playerIds.length - 1;
    const seat = physicalSeats[2];
    // 双倍牌不占第三个普通槽：以第二张牌为锚点，向桌心覆盖其上半部并横放。
    const world = doubled ? doubledCardWorld(seat) : null;
    const at = doubled
      ? npcCardScreenPoint({ seatIndex: 2 }, index)
      : { x: L.player.x + index * L.player.step, y: L.player.y };
    const source = takeVisualDeckSource();
    const c = await cards.deal({
      id, fromWorld: source.world, fromWorldY: source.y, fromWorldYaw: source.yaw,
      to: at,
      world,
      rot: doubled ? doubleCardRotation(seat) : 0,
      stackIndex: doubled ? 3 : index * 2,
      faceUp: true,
    });
    playerCards.push(c);
    overview.dealPlayerCard('self', id);
  }

  async function dealToDealer(faceUp) {
    const id = draw();
    dealerIds.push(id);

    relayout(dealerIds, L.dealer, dealerCards);

    const at = slotAt(L.dealer, dealerIds.length - 1, dealerIds.length);
    const source = takeVisualDeckSource();
    const c = await cards.deal({
      id, fromWorld: source.world, fromWorldY: source.y, fromWorldYaw: source.yaw,
      to: at, faceUp,
    });
    dealerCards.push(c);
    overview.dealDealerCard(id, { hidden: !faceUp });
  }

  async function dealToNpc(npc, { doubled = false } = {}) {
    const id = draw();
    npc.ids.push(id);
    const index = npc.ids.length - 1;
    const world = doubled ? doubledCardWorld(npc.seat) : npcCardWorld(npc, index);
    const source = takeVisualDeckSource();
    const c = await cards.deal({
      id,
      fromWorld: source.world,
      fromWorldY: source.y,
      fromWorldYaw: source.yaw,
      to: npcCardScreenPoint(npc, index),
      world,
      rot: doubled ? doubleCardRotation(npc.seat) : -npc.seat.yaw * 180 / Math.PI,
      // 重叠牌逐张抬高约 1.6mm，防止牌面深度闪烁。
      stackIndex: doubled ? 3 : index * 2,
      faceUp: true,
    });
    npc.cards.push(c);
    overview.dealPlayerCard(npc.seatIndex, id);
  }

  function npcCardWorld(npc, index) {
    // 第一张固定在锚点；后续牌只向切线方向追加，不再重新排列已有牌。
    return {
      x: npc.seat.card[0] + npc.seat.cardStep[0] * index,
      z: npc.seat.card[1] + npc.seat.cardStep[1] * index,
    };
  }

  function npcCardScreenPoint(npc, index) {
    // 只用于桥接层的身份/叠层 bookkeeping；实际落点完全由 world 决定。
    return { x: 100 + npc.seatIndex * 220, y: 300 + index * 100 };
  }

  function doubledCardWorld(seat) {
    // 横牌不是以中心盖住第二张：它沿第一张→第二张的方向继续伸出，
    // 横牌靠内的短边落在第二张牌中线附近，因此只遮住第二张牌的一半。
    // cardStep 是每个座位自己的局部“向右”，左右两侧角色会自动随座位换算。
    const secondX = seat.card[0] + seat.cardStep[0];
    const secondZ = seat.card[1] + seat.cardStep[1];
    const region = BLACKJACK_PLAYER_REGIONS[seat.index];
    const stepLength = Math.hypot(seat.cardStep[0], seat.cardStep[1]);
    const tangentX = seat.cardStep[0] / stepLength;
    const tangentZ = seat.cardStep[1] / stepLength;
    const outward = CARD.height / 2;
    return {
      x: secondX + tangentX * outward + region.inward[0] * .030,
      z: secondZ + tangentZ * outward + region.inward[1] * .030,
    };
  }

  function doubleCardRotation(seat) {
    // deal() 的 rot 符号与 Three.js yaw 相反；在原座位朝向上再横转 90°。
    return -seat.yaw * 180 / Math.PI + 90;
  }

  /** 牌数变了，把已在场上的牌重新摆一遍 */
  function relayout(ids, zone, list) {
    const total = ids.length;
    list.forEach((c, i) => {
      const at = slotAt(zone, i, total);
      cards.moveTo(c, at.x, at.y);
    });

  }

  /* ═════ 庄家回合 ═════ */

  async function toDealerTurn() {
    updateInfo('庄家行动', [5]);
    playerActions.clear();
    playerActionBusy = false;
    topStatus.hide();
    dealerProfile.setTurn(true);
    profileThinking(dealerProfile, true);

    // 翻底牌
    await sleep(320);
    await revealDealerHole();
    await sleep(420);

    // 按规则补牌
    while (dealerShouldHit(dealerIds)) {
      profileSay(dealerProfile, '要牌', 0);
      // eslint-disable-next-line no-await-in-loop
      await dealToDealer(true);
      record(5, 'hit', dealerIds.at(-1));
      // eslint-disable-next-line no-await-in-loop
      await sleep(520);
      if (dealerShouldHit(dealerIds)) profileThinking(dealerProfile, true);
    }
    dealerProfile.thinking(false);

    const d = handValue(dealerIds);
    if (d.bust) record(5, 'bust', d.total);
    else record(5, 'stand');
    if (d.bust) {
      profileSay(dealerProfile, '爆牌了……', 0);
      panel.log(`庄家爆牌（<span class="win">${d.total}</span>）`);
    } else profileSay(dealerProfile, '停牌', 0);

    return finish();
  }

  async function playNpcHand(npc) {
    if (handValue(npc.ids).blackjack) return;
    clearProfileSpeech();
    npc.profileUi.setTurn(true);
    profileThinking(npc.profileUi, true);
    topStatus.show(`${npc.name}的回合`);
    overview.setTurn(npc.seatIndex, handValue(npc.ids).total, npc.name);

    const remaining = allBankrollOwners().filter((owner) => owner.seatIndex >= npc.seatIndex &&
      !handValue(owner.self ? playerIds : owner.ids).blackjack).map((owner) => owner.seatIndex).sort((a, b) => a - b);
    remaining.push(5);
    while (handValue(npc.ids).total < 21) {
      const options = playOptions(npc.ids, npc.chips, npc.bet);
      const reply = await askAction(npc, options, '玩家行动', remaining);
      const action = reply?.action.type ?? (options.actions.includes('double') && shouldDouble(npc.ids, dealerIds[0])
        ? 'double' : handValue(npc.ids).total < 17 ? 'hit' : 'stand');
      npc.profileUi.thinking(false);
      if (action === 'stand') {
        record(npc.seatIndex, 'stand');
        showReply(reply);
        break;
      }
      if (action === 'double') {
        const originalBet = npc.bet;
        profileSay(npc.profileUi, '双倍下注', 0);
        overview.setActionAnimating(npc.seatIndex, '双倍下注');
        npc.chips -= originalBet;
        npc.profileUi.setChips(npc.chips);
        await moveBetFromBankroll(npc, originalBet);
        npc.bet += originalBet;
        npc.doubled = true;
        await dealToNpc(npc, { doubled: true });
        record(npc.seatIndex, 'double', originalBet, npc.ids.at(-1));
        showReply(reply);
        if (!handValue(npc.ids).bust) overview.setDoubled(npc.seatIndex, handValue(npc.ids).total);
        break;
      }
      profileSay(npc.profileUi, '要牌', 0);
      overview.setActionAnimating(npc.seatIndex, '要牌');
      await dealToNpc(npc);
      record(npc.seatIndex, 'hit', npc.ids.at(-1));
      showReply(reply);
      await sleep(260);
      if (handValue(npc.ids).total < 21) {
        saveRound('turns', npc.seatIndex);
        profileThinking(npc.profileUi, true);
        overview.setTurn(npc.seatIndex, handValue(npc.ids).total, npc.name);
      }
    }
    const value = handValue(npc.ids);
    npc.profileUi.thinking(false);
    if (value.bust) {
      npc.profileUi.setTag('爆牌', 'lose');
      profileSay(npc.profileUi, '爆牌了……', 0);
      overview.setBusted(npc.seatIndex, value.total);
      await settleBustImmediately(npc, npc.cards, npc.ids);
    } else if (!npc.doubled) {
      profileSay(npc.profileUi, '停牌', 0);
      overview.setStopped(npc.seatIndex, value.total);
    } else profileSay(npc.profileUi, '双倍下注', 0);
    npc.profileUi.setTurn(false);
    topStatus.hide();
    await sleep(420);
    npc.profileUi.say('');
  }

  /* ═════ 结算 ═════ */

  /**
   * 现实桌规则：某席爆牌立即输。荷官在下一席行动前先收走该席下注和手牌，
   * 不等待自己的回合；bustSettled 防止最终结算重复收取。
   */
  async function settleBustImmediately(owner, handCards, ids) {
    if (owner.bustSettled) return;
    owner.bustSettled = true;
    record(owner.seatIndex, 'bust', handValue(ids).total);
    if (owner.self) audio.play('game.bust');
    const id = overviewId(owner);
    overview.setAnimating(id, true);

    const ordered = [...owner.betChips]
      .sort((a, b) => DEALER_CHIP_VALUES.indexOf(a.value) - DEALER_CHIP_VALUES.indexOf(b.value));
    await receiveDealerChips(ordered);
    owner.betChips = [];

    if (visualDeck && handCards.length) {
      await Promise.all(handCards.map((card) =>
        (card.faceUp ? cards.flip(card, false) : Promise.resolve())));
      audio.play('card.shove', { volume: .42 });
      for (const card of handCards) {
        // eslint-disable-next-line no-await-in-loop -- 爆牌手牌逐张收走后才轮到下一席
        await visualDeck.collect(card, { duration: 240 });
      }
      handCards.splice(0);
    }
    overview.clearPlayerCards(id);
    overview.setAnimating(id, false);
    panel.log(`${owner.self ? '你' : owner.name} 在 <b>${handValue(ids).total}</b> 点爆牌，荷官收走下注`);
  }

  /**
   * 本局所有实体牌按座位顺序翻背并收回右侧可视牌堆。
   * 只改变视觉归属，不参与内部牌靴或历史牌序统计。
   */
  async function collectRoundCards() {
    if (!visualDeck) return;
    collectingCards = true;
    const hands = [
      ...npcPlayers.filter((npc) => npc.seatIndex < 2)
        .map((npc) => ({ id: npc.seatIndex, cards: npc.cards })),
      { id: 'self', cards: playerCards },
      ...npcPlayers.filter((npc) => npc.seatIndex > 2)
        .map((npc) => ({ id: npc.seatIndex, cards: npc.cards })),
      { id: null, cards: dealerCards },
    ];

    try {
      for (const hand of hands) {
        if (!hand.cards.length) continue;
        for (const owner of allBankrollOwners()) overview.setAnimating(overviewId(owner), false);
        if (hand.id !== null) {
          overview.setAnimating(hand.id, true);
        }
        // 同一手牌先一起扣回背面，再按发牌顺序逐张压到牌堆顶部。
        // eslint-disable-next-line no-await-in-loop -- 各座位必须按桌面顺序收牌
        await Promise.all(hand.cards.map((card) => (card.faceUp ? cards.flip(card, false) : Promise.resolve())));
        audio.play('card.shove', { volume: .42 });
        for (const card of hand.cards) {
          // eslint-disable-next-line no-await-in-loop -- 逐张叠回才能看清收牌层次
          await visualDeck.collect(card, { duration: 240 });
        }
      }

      // 收牌恢复完整视觉牌堆后，小概率播放洗牌演出；不修改内部 shoe。
      if (Math.random() < AUTO_VISUAL_SHUFFLE_CHANCE) {
        await playDeckShuffle({ automatic: true });
      }
    } finally {
      collectingCards = false;
    }
  }

  async function finish({ revealHole = true } = {}) {
    updateInfo('结算', []);
    playerActions.clear();
    betHud.show(false);
    dealerProfile.setTurn(false);
    // 玩家爆牌时不会进入庄家回合，底牌仍盖着。
    // 结算前先翻开，避免分数牌突然泄露一张还没展示的牌。
    if (revealHole && dealerCards[1] && !dealerCards[1].faceUp) {
      await revealDealerHole();
      await sleep(260);
    }

    const settlements = allBankrollOwners().map((owner) => {
      const ids = owner.self ? playerIds : owner.ids;
      const stake = owner.self ? bet : owner.bet;
      const result = (owner.self ? selfEvenMoney : owner.evenMoney)
        ? evenMoneySettlement(ids, stake) : settle(ids, dealerIds);
      return { owner, stake, result };
    });
    const r = settlements.find(({ owner }) => owner.self).result;
    const back = Math.round(bet * r.payout);

    // 赌场结算顺序：先收输家，再退和局，最后逐家返还赢家本金并支付盈利。
    for (const item of settlements.filter(({ owner, result }) =>
      !owner.bustSettled && result.payout === 0)) {
      overview.setResult(overviewId(item.owner), {
        result: item.result.result, stake: item.stake, animating: true,
      });
      const ordered = [...item.owner.betChips]
        .sort((a, b) => DEALER_CHIP_VALUES.indexOf(a.value) - DEALER_CHIP_VALUES.indexOf(b.value));
      // eslint-disable-next-line no-await-in-loop -- 按座位顺序收取，刚收的筹码可供后续赔付
      await receiveDealerChips(ordered);
      item.owner.betChips = [];
      overview.setResult(overviewId(item.owner), { result: item.result.result, stake: item.stake });
    }
    for (const item of settlements.filter(({ result }) => result.result === 'push')) {
      overview.setResult(overviewId(item.owner), { result: 'push', stake: item.stake, animating: true });
      // eslint-disable-next-line no-await-in-loop -- 原下注实体直接退回资产区
      await givePhysicalChips(item.owner, item.owner.betChips);
      item.owner.betChips = [];
      overview.setResult(overviewId(item.owner), { result: 'push', stake: item.stake });
    }
    for (const item of settlements.filter(({ result }) => result.payout > 1)) {
      const profit = Math.round(item.stake * (item.result.payout - 1));
      overview.setResult(overviewId(item.owner), {
        result: item.result.result, stake: item.stake, profit, animating: true,
      });
      const original = item.owner.betChips;
      item.owner.betChips = [];
      // eslint-disable-next-line no-await-in-loop -- 先返还原注，再从荷官库存支付盈利
      await givePhysicalChips(item.owner, original);
      // eslint-disable-next-line no-await-in-loop -- 每位赢家独立完成赔付动画
      await payDealerProfit(item.owner, profit);
      overview.setResult(overviewId(item.owner), {
        result: item.result.result, stake: item.stake, profit,
      });
    }

    if (r.payout > 0) {
      bank += back;

    }
    for (const { owner, stake, result } of settlements) {
      if (owner.self) continue;
      owner.chips += Math.round(stake * result.payout);
      owner.profileUi.setChips(owner.chips);

      updateNpcResultState(owner, result);
    }

    if (r.result === 'win' || r.result === 'blackjack') {
      audio.play(r.result === 'blackjack' ? 'game.bigWin' : 'game.win');
      dealerProfile.setTag('负', 'lose');
      panel.log(`<span class="win">你赢了 +${back - bet}</span>`);
      npcSay(r.result === 'blackjack' ? '运气真好……' : '算你赢一把');
    } else if (r.result === 'push') {
      panel.log('和局，退回下注');
    } else {
      if (!selfBankroll.bustSettled) audio.play('game.lose');
      dealerProfile.setTag('赢', 'win');
      panel.log(`<span class="lose">你输了 -${bet}</span>`);
      npcSay('承让。');
    }

    // 破产：送一笔东山再起，不要让玩家卡死
    if (bank < MIN_BET) {
      audio.play('game.bankrupt');
      bank = 200;

      panel.log('你输光了。老板送了你 <b>200</b> 筹码');
    }

    for (const { owner, stake, result } of settlements) record(owner.seatIndex, 'settle', result.result, Math.round(stake * result.payout));

    // 结果短暂停留后收牌；收牌及可能的视觉洗牌完成后，直接回到押注入口。
    saveRound('betting', 0, round + 1);
    await sleep(900);
    await collectRoundCards();
    round += 1;
    await toBetting({ betweenRounds: true });
  }

  function updateNpcResultState(npc, result) {
    const nextResult = result.result === 'win' || result.result === 'blackjack'
      ? 'win' : result.result === 'push' ? 'push' : 'lose';
    if (nextResult === 'push') {
      npc.streak = 0;
    } else {
      npc.streak = npc.lastResult === nextResult ? npc.streak + 1 : 1;
    }
    npc.lastResult = nextResult;
    if (nextResult === 'win') npc.profileUi.setTag('赢', 'win');
    else if (nextResult === 'push') npc.profileUi.setTag('和', 'd');
    else npc.profileUi.setTag('负', 'lose');
  }

  /* ═════ 庄家嘴炮 ═════ */

  function npcSay(text) {
    profileSay(dealerProfile, text, 2200);
  }

  const savedRound = readWalletTableSave('blackjack');
  const seatBalances = () => Object.fromEntries(allBankrollOwners().map((owner) => [owner.self ? 'self' : owner.portrait, bankrollBalance(owner)]));
  let checkpointBalances = seatBalances();
  function saveRound(phase, nextSeat = 0, number = round) {
    const balances = seatBalances();
    const deltas = Object.fromEntries(Object.entries(balances).map(([id, value]) => [id, value - checkpointBalances[id]]));
    const snapshot = { version: 1, phase, round: number, shoe, nextSeat, events: logState.tableLog,
      tendencies: npcPlayers.map(({ lastResult, streak }) => ({ lastResult, streak })) };
    if (phase !== 'betting') Object.assign(snapshot, {
      bank, bet, playerIds, dealerIds, selfEvenMoney, selfDoubled,
      dealerUp: dealerCards[1]?.faceUp === true,
      selfBust: selfBankroll.bustSettled === true,
      selfBetValues: selfBankroll.betChips.map((chip) => chip.value),
      npcs: npcPlayers.map(({ chips, bet, ids, doubled, bustSettled, betChips, evenMoney }) =>
        ({ chips, bet, ids, doubled, bustSettled, evenMoney, betValues: betChips.map((chip) => chip.value) })),
    });
    if (checkpointWalletTable('blackjack', snapshot, deltas)) checkpointBalances = balances;
  }
  function validSnapshot(save) {
    const amount = (n) => Number.isSafeInteger(n) && n >= 0;
    const cardIds = (ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string' && /^[SHDC](?:[2-9]|10|[JQKA])$/.test(id));
    const validStake = (values, bet, bust) => Array.isArray(values) && values.every((value) => CHIP_VALUES.includes(value))
      && values.reduce((sum, value) => sum + value, 0) === (bust ? 0 : bet);
    return save?.version === 1 && amount(save.round) && save.round > 0 && cardIds(save.shoe)
      && (save.phase === 'betting' || (['dealt', 'turns'].includes(save.phase)
        && amount(save.nextSeat) && save.nextSeat <= 5 && amount(save.bank) && amount(save.bet)
        && cardIds(save.playerIds) && save.playerIds.length >= 2 && cardIds(save.dealerIds) && save.dealerIds.length === 2
        && validStake(save.selfBetValues, save.bet, save.selfBust)
        && Array.isArray(save.npcs) && save.npcs.length === npcPlayers.length
        && save.npcs.every((npc) => npc && amount(npc.chips) && amount(npc.bet) && cardIds(npc.ids) && npc.ids.length >= 2
          && validStake(npc.betValues, npc.bet, npc.bustSettled))));
  }
  async function redrawBet(owner, values) {
    const centers = betPileCenters(owner, values.map((value) => ({ value })));
    for (const [value, world] of centers) {
      const count = values.filter((item) => item === value).length;
      owner.betChips.push(...await chips.stack({ value, count, world, animate: false }));
    }
  }
  async function resumeGame() {
    if (!validSnapshot(savedRound)) return toBetting();
    ({ round, shoe } = savedRound);
    logState.tableLog = Array.isArray(savedRound.events) ? savedRound.events : [];
    for (const [i, npc] of npcPlayers.entries()) {
      const tendency = savedRound.tendencies?.[i];
      if (['win', 'lose', 'push'].includes(tendency?.lastResult)) npc.lastResult = tendency.lastResult;
      if (Number.isSafeInteger(tendency?.streak) && tendency.streak >= 0) npc.streak = tendency.streak;
    }
    if (savedRound.phase === 'betting') return toBetting();
    ({ bank, bet, playerIds, dealerIds, selfEvenMoney, selfDoubled } = savedRound);
    selfBankroll.bustSettled = savedRound.selfBust;
    for (const [i, npc] of npcPlayers.entries()) {
      const { chips: balance, bet, ids, doubled, bustSettled, evenMoney } = savedRound.npcs[i];
      Object.assign(npc, { chips: balance, bet, ids, doubled, bustSettled, evenMoney });
      npc.profileUi.setChips(balance);
    }
    checkpointBalances = seatBalances();
    await initializeChipInventories();
    overview.resetForBetting(Object.fromEntries(allBankrollOwners().map((owner) => [overviewId(owner), bankrollBalance(owner)])));
    for (const owner of allBankrollOwners()) {
      const data = owner.self ? null : savedRound.npcs[npcPlayers.indexOf(owner)];
      await redrawBet(owner, owner.self ? savedRound.selfBetValues : data.betValues);
      overview.setBet(overviewId(owner), { balance: bankrollBalance(owner), amount: owner.self ? bet : owner.bet });
    }
    overview.beginDealing();
    for (const owner of allBankrollOwners()) {
      const ids = owner.self ? playerIds : owner.ids;
      if (owner.bustSettled) { overview.setBusted(overviewId(owner), handValue(ids).total); continue; }
      for (const [i, id] of ids.entries()) {
        const seat = owner.self ? physicalSeats[2] : owner.seat;
        const doubled = (owner.self ? selfDoubled : owner.doubled) && i === ids.length - 1;
        const at = owner.self && !doubled ? { x: L.player.x + i * L.player.step, y: L.player.y } : npcCardScreenPoint(owner, i);
        const world = doubled ? doubledCardWorld(seat) : owner.self ? null : npcCardWorld(owner, i);
        const rot = doubled ? doubleCardRotation(seat) : owner.self ? 0 : -seat.yaw * 180 / Math.PI;
        (owner.self ? playerCards : owner.cards).push(await cards.create({ id, ...at, world, rot, stackIndex: doubled ? 3 : i * 2 }));
        overview.dealPlayerCard(overviewId(owner), id);
        takeVisualDeckSource();
      }
      const total = handValue(ids).total;
      if (savedRound.phase === 'turns' && owner.seatIndex < savedRound.nextSeat) overview.setStopped(overviewId(owner), total);
      else overview.setWaiting(overviewId(owner), total);
    }
    for (const [i, id] of dealerIds.entries()) {
      const faceUp = i !== 1 || savedRound.dealerUp;
      dealerCards.push(await cards.create({ id, ...slotAt(L.dealer, i, dealerIds.length), faceUp, concealed: false }));
      overview.dealDealerCard(id, { hidden: !faceUp });
      takeVisualDeckSource();
    }
    if (savedRound.phase === 'dealt') return afterInitialDeal();
    return playTableHands(savedRound.nextSeat);
  }

  /* ═════ 启动 ═════ */

  panel.log('欢迎来到 <b>21 点</b> 牌桌');
  panel.log('规则：庄家软 17 要牌，黑杰克赔 3:2');
  void resumeGame().catch((error) => {
    console.error('21 点续局失败', error);
    topStatus.show('牌局异常 · 请重新载入', { error: true });
  });
  return { askChat: modelChat.ask };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
