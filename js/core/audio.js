/**
 * 音效
 *
 * 这里只做三件事：
 *   1. 语义 id → 具体文件（按用途归入 ui / callouts / game-results / cards / chips / dice / mahjong）
 *   2. 同一个声音有多个变体时不连着放同一个文件
 *   3. 首次点击前浏览器不允许出声，要等手势解锁
 */

const DIR = './assets/sound/';

/** 语义 id → 按用途分类后的相对路径。多个变体会随机轮换 */
const MAP = {
  'mahjong.place': ['mahjong/mahjong_tile_1', 'mahjong/mahjong_tile_2', 'mahjong/mahjong_tile_3', 'mahjong/mahjong_tile_4'],
  'mahjong.shuffle': ['mahjong/Shuffle_the_mahjong_tiles'],
  'mahjong.chi': ['mahjong/chow'],
  'mahjong.pon': ['mahjong/pung'],
  'mahjong.kan': ['mahjong/kong'],
  'mahjong.riichi': ['mahjong/riichi'],
  'mahjong.ron': ['mahjong/ron'],
  'mahjong.end': ['mahjong/draw'],

  'card.deal': ['cards/card-slide-1', 'cards/card-slide-2', 'cards/card-slide-3', 'cards/card-slide-4'],
  'card.slide': ['cards/card-slide-5', 'cards/card-slide-6', 'cards/card-slide-7', 'cards/card-slide-8'],
  'card.place': ['cards/card-place-1', 'cards/card-place-2', 'cards/card-place-3', 'cards/card-place-4'],
  'card.shove': ['cards/card-shove-1', 'cards/card-shove-2', 'cards/card-shove-3', 'cards/card-shove-4'],
  'card.fan': ['cards/card-fan-1', 'cards/card-fan-2'],
  'card.shuffle': ['cards/card-shuffle'],

  // 三个 chip-lay 文件经实际试听后按动作固定映射，不再作为随机变体混用。
  'chip.table': ['chips/chip-lay-3'],
  'chip.lay': ['chips/chip-lay-3'],
  'chip.stack': ['chips/chip-lay-1'],
  'chip.multi': ['chips/chip-lay-2'],
  'chip.handle': ['chips/chips-handle-1', 'chips/chips-handle-2', 'chips/chips-handle-3', 'chips/chips-handle-4', 'chips/chips-handle-5', 'chips/chips-handle-6'],
  'chip.collide': ['chips/chips-collide-1', 'chips/chips-collide-2', 'chips/chips-collide-3', 'chips/chips-collide-4'],

  // ─── 1 ~ 14：顶部导航、右下角聊天与通用 UI 交互（来自 音效配装选择.json） ───
  'nav.switch': ['ui/ui_lockpicking_unlock.wav'],
  'nav.sound': ['ui/ui_pipboy_tab.wav'],
  'nav.settings': ['ui/drs_rivetcity_small_01_open.wav'],
  'chat.send': ['ui/mechanical-hover.mp3'],
  'ui.click': ['ui/ui_menu_ok.wav'],
  'ui.confirm': ['ui/chips_place.mp3'],
  'ui.raiseConfirm': ['ui/ui_vats_enter.wav'],
  'ui.cancel': ['ui/ui_vats_exit.wav'],
  'ui.RaiserOpen': ['ui/ui_menu_prevnext.wav'],
  'ui.presetSelect': ['ui/ui_vats_selecttargetpart.wav'],
  'ui.sliderTick': ['ui/settings-value-change.wav'],
  'ui.blocked': ['ui/mechanical-blocked.mp3'],
  'ui.error': ['ui/mechanical-blocked.mp3'],
  'ui.select': ['ui/ui_vats_selecttargetpart.wav'],

  // ─── 15 ~ 23：牌局宣示、回合推进与胜负结算 ───
  'callout.allIn': ['callouts/all-in-western-showdown.mp3'],
  'game.allin': ['callouts/all-in-western-showdown.mp3'],
  'game.win': ['game-results/ui_karma_up.wav'],
  'game.bigWin': ['game-results/ui_rep_good.wav'],
  'game.blackjack': ['game-results/ui_rep_good.wav'],
  'game.lose': ['game-results/ui_karma_down.wav'],
  'round.next': ['callouts/ui_popup_questupdate.wav'],
  'round.yourTurn': ['callouts/ui_popup_questupdate.wav'],
  'game.bust': ['game-results/ui_rep_bad.wav'],
  'game.bankrupt': ['game-results/mus_death.ogg'],
  'holdem.winnerPayout': ['game-results/ui_popup_experienceup.wav'],

  // ─── 24 ~ 26：21点专属按钮（取消押注、押保险注、拒绝保险） ───
  'blackjack.betCancel': ['ui/ui_menu_cancel.wav'],
  'blackjack.insuranceAccept': ['ui/ui_popupmapmarkeradded.wav'],
  'blackjack.insuranceDecline': ['ui/trp_pitchingmachine_fire.wav'],
};

/** 各语义槽位在「音效配装选择.json」中调定的默认音量与倍速 */
const DEFAULTS = {
  'nav.switch': { volume: 0.75, rate: 1 },
  'nav.sound': { volume: 0.7, rate: 1 },
  'nav.settings': { volume: 0.75, rate: 1 },
  'chat.send': { volume: 0.8, rate: 1 },
  'ui.click': { volume: 0.8, rate: 1 },
  'ui.confirm': { volume: 0.5, rate: 1 },
  'ui.raiseConfirm': { volume: 0.85, rate: 1 },
  'ui.cancel': { volume: 0.75, rate: 1 },
  'ui.RaiserOpen': { volume: 0.75, rate: 1 },
  'ui.presetSelect': { volume: 0.7, rate: 1 },
  'ui.sliderTick': { volume: 0.5, rate: 1 },
  'ui.blocked': { volume: 0.7, rate: 1 },
  'ui.error': { volume: 0.7, rate: 1 },
  'ui.select': { volume: 0.7, rate: 1 },
  'callout.allIn': { volume: 0.9, rate: 1 },
  'game.allin': { volume: 0.9, rate: 1 },
  'game.win': { volume: 0.85, rate: 1 },
  'game.bigWin': { volume: 0.9, rate: 1 },
  'game.blackjack': { volume: 0.9, rate: 1 },
  'game.lose': { volume: 0.85, rate: 1 },
  'round.next': { volume: 0.8, rate: 1 },
  'round.yourTurn': { volume: 0.75, rate: 1 },
  'game.bust': { volume: 0.85, rate: 1 },
  'game.bankrupt': { volume: 0.9, rate: 1 },
  'holdem.winnerPayout': { volume: 0.8, rate: 1 },
  'blackjack.betCancel': { volume: 0.75, rate: 1 },
  'blackjack.insuranceAccept': { volume: 0.8, rate: 1 },
  'blackjack.insuranceDecline': { volume: 0.75, rate: 1 },
};

export function createAudio() {
  /** @type {Map<string, HTMLAudioElement[]>} 预建的音频元素池 */
  const pool = new Map();
  /** 上一次用了哪个变体，避免连着重复 */
  const lastIdx = new Map();

  let unlocked = false;
  let muted = false;
  let volume = .7;

  function urlFor(name) {
    // 路径可包含用途子目录；显式格式原样使用，其余默认使用 OGG。
    return `${DIR}${/\.[a-z0-9]+$/i.test(name) ? name : `${name}.ogg`}`;
  }

  /** 取一个可用的 Audio 元素。同一声音可能重叠播放，所以要池 */
  function grab(name) {
    let list = pool.get(name);
    if (!list) {
      list = [];
      pool.set(name, list);
    }
    const free = list.find((a) => a.paused || a.ended);
    if (free) return free;

    if (list.length >= 4) {
      const a = list[0];
      a.currentTime = 0;
      return a;
    }

    const a = new Audio(urlFor(name));
    a.preload = 'auto';
    list.push(a);
    return a;
  }

  /**
   * 放一个声音。
   *
   * @param {string} id 语义 id
   * @param {object} [o]
   * @param {number} [o.volume] 0~1，若未传则优先取 DEFAULTS[id].volume，再乘全局音量
   * @param {number} [o.rate]   播放倍速，若未传则取 DEFAULTS[id].rate 并叠加轻微音高抖动
   * @param {number} [o.pan]    -1~1（Audio 元素不支持真声道，这里忽略）
   */
  function play(id, { volume: v, rate: r } = {}) {
    if (muted || !unlocked) return null;

    const names = MAP[id];
    if (!names?.length) return null;

    let i = Math.floor(Math.random() * names.length);
    if (names.length > 1 && i === lastIdx.get(id)) {
      i = (i + 1) % names.length;
    }
    lastIdx.set(id, i);

    const preset = DEFAULTS[id];
    const effectiveVol = v ?? preset?.volume ?? 1;
    const baseRate = r ?? preset?.rate ?? 1;

    const a = grab(names[i]);
    a.volume = Math.max(0, Math.min(1, effectiveVol * volume));
    a.playbackRate = baseRate * (.96 + Math.random() * .08);
    a.currentTime = 0;
    a.play().catch(() => { /* 浏览器拒绝就算了，不能因此报错 */ });
    return a;
  }

  /** 首次用户手势时解锁 */
  function unlock() {
    unlocked = true;
  }

  const once = { once: true };
  window.addEventListener('pointerdown', unlock, once);
  window.addEventListener('keydown', unlock, once);

  return {
    play,
    unlock,
    get muted() {
      return muted;
    },
    setMuted(v) {
      muted = Boolean(v);
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
    },
  };
}
