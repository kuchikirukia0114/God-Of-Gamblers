/** 正式麻将对局的动画运行时：消费规则事件，不创建任何测试控件。 */
import { createActionCallout } from './action-callout.js';
import { createChiihouCallout } from './chiihou-callout.js';
import { createChinroutouCallout } from './chinroutou-callout.js';
import { createChuurenCallout } from './chuuren-callout.js';
import { createDaisuushiiCallout } from './daisuushii-callout.js';
import { createDaisangenCallout } from './daisangen-callout.js';
import { createKokushiCallout } from './kokushi-callout.js';
import { createRyuuiisouCallout } from './ryuuiisou-callout.js';
import { createShousuushiiCallout } from './shousuushii-callout.js';
import { createDrawCallout } from './draw-callout.js';
import { createSuuankouCallout } from './suuankou-callout.js';
import { createSuuankouTankiCallout } from './suuankou-tanki-callout.js';
import { createSuukantsuCallout } from './suukantsu-callout.js';
import { createTenhouCallout } from './tenhou-callout.js';
import { createTsuuiisouCallout } from './tsuuiisou-callout.js';
import { createWinningTileFlightEffect, groupPhysicalTiles } from './shared.js';
import { PARTICIPANTS } from '../config.js';
import { WIN_TABLE_TIMING } from '../view3d/hand.js';

const STYLE_URLS = [
  'common.css',
  'action-callout.css',
  'chiihou-callout.css',
  'chinroutou-callout.css',
  'chuuren-callout.css',
  'daisangen-callout.css',
  'daisuushii-callout.css',
  'draw-callout.css',
  'kokushi-callout.css',
  'ryuuiisou-callout.css',
  'shousuushii-callout.css',
  'suuankou-callout.css',
  'suuankou-tanki-callout.css',
  'suukantsu-callout.css',
  'tenhou-callout.css',
  'tsuuiisou-callout.css',
].map(name => new URL(`../../../css/mahjong/effects/${name}`, import.meta.url).href);

/**
 * 按“变种优先于基础型”排序。一次和牌即使复合多个役满也只播放最具体的一个，
 * 避免连续十几秒阻塞结算；结果面板仍会完整列出全部役满。
 */
const YAKUMAN_PRIORITY = [
  ['国士無双十三面', 'kokushi', { thirteenSided: true }],
  ['四暗刻単騎', 'suuankouTanki'],
  ['純正九蓮宝燈', 'chuuren', { pure: true }],
  ['大四喜', 'daisuushii'],
  ['国士無双', 'kokushi'],
  ['四暗刻', 'suuankou'],
  ['大三元', 'daisangen'],
  ['緑一色', 'ryuuiisou'],
  ['清老頭', 'chinroutou'],
  ['小四喜', 'shousuushii'],
  ['字一色', 'tsuuiisou'],
  ['九蓮宝燈', 'chuuren'],
  ['四槓子', 'suukantsu'],
  ['地和', 'chiihou'],
  ['天和', 'tenhou'],
];

const ACTION_PRESENTATIONS = Object.freeze({
  chi: '吃',
  pon: '碰',
  kan: '杠',
  riichi: '立直',
  // 规则与计分仍保留双立直；视觉表现不设“双立直”，统一显示“立直”。
  'double-riichi': '立直',
  tsumo: '自摸',
  ron: '和',
});

const ACTION_CALLOUT_END_MS = 1440;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// 分段前置：和/自摸文字与语音 → 赢家推倒/自摸牌砸落 → 其他三家盖牌 → 役满动画或结算。
// 文字与语音必须第一时间出现；桌面动作通过 hand.js 里的 calloutDuration 延迟启动。
export const winCalloutDelay = () => 0;
export const winEffectDelay = (tsumo) => {
  const revealDelay = tsumo ? WIN_TABLE_TIMING.revealDelayAfterSlam : 0;
  return WIN_TABLE_TIMING.calloutDuration
    + revealDelay
    + WIN_TABLE_TIMING.handDuration
    + WIN_TABLE_TIMING.opponentFoldDelayAfterReveal
    + WIN_TABLE_TIMING.handDuration
    + WIN_TABLE_TIMING.pauseBeforeEffect;
};
const WIN_PRELUDE = Object.freeze({
  tsumo: winEffectDelay(true),
  ron: winEffectDelay(false),
});

function arrangeEffectTiles(effectId, tiles, winningTileId) {
  const groups = groupPhysicalTiles(tiles, { pairLast: true, winningTileId });
  if (effectId === 'shousuushii') {
    const isWind = group => /^[1-4]z$/.test(group[0]?.face ?? '');
    const ordinary = groups.filter(group => !isWind(group));
    const windMelds = groups.filter(group => isWind(group) && group.length !== 2);
    const windPair = groups.filter(group => isWind(group) && group.length === 2);
    return [...ordinary, ...windMelds, ...windPair].flat();
  }
  return groups.flat();
}

/** 将规则结果解析为具体演出；保持纯函数，方便对事件接线做回归测试。 */
export function resolveYakumanPresentation(state) {
  const result = state.result;
  if (result?.kind !== 'win' || !result.yakuman) return null;
  const names = new Set(result.yaku.map(yaku => yaku.name));
  const match = YAKUMAN_PRIORITY.find(([name]) => names.has(name));
  if (!match) return null;
  const [, effectId, extra = {}] = match;
  const winner = state.players[result.winner];
  const tileId = result.from === null ? winner?.drawn?.id : state.lastDiscardId;
  if (tileId == null) return null;
  const tiles = arrangeEffectTiles(effectId, result.animationTiles, tileId);
  if (!tiles.length) return null;
  return {
    effectId,
    options: { seat: result.winner, tileId, tiles, ...extra },
  };
}

export async function createMahjongEffectRuntime({ host, stage }) {
  await Promise.all(STYLE_URLS.map(loadStyle));

  const action = createActionCallout(host);
  const draw = createDrawCallout(host);
  const withFlight = effect => createWinningTileFlightEffect(effect, { stage, host });
  const effects = {
    chiihou: withFlight(createChiihouCallout({ host, stage })),
    chinroutou: withFlight(createChinroutouCallout({ host, stage })),
    chuuren: withFlight(createChuurenCallout({ host, stage })),
    daisuushii: withFlight(createDaisuushiiCallout({ host, stage })),
    daisangen: withFlight(createDaisangenCallout({ host, stage })),
    kokushi: createKokushiCallout({ host, stage }),
    ryuuiisou: withFlight(createRyuuiisouCallout({ host, stage })),
    shousuushii: withFlight(createShousuushiiCallout({ host, stage })),
    suuankou: withFlight(createSuuankouCallout({ host, stage })),
    suuankouTanki: withFlight(createSuuankouTankiCallout({ host, stage })),
    suukantsu: withFlight(createSuukantsuCallout({ host, stage })),
    tenhou: withFlight(createTenhouCallout({ host, stage })),
    tsuuiisou: withFlight(createTsuuiisouCallout({ host, stage })),
  };
  const preludeBlocker = document.createElement('div');
  preludeBlocker.className = 'mj-effect-flight-blocker';
  preludeBlocker.setAttribute('aria-hidden', 'true');
  host.appendChild(preludeBlocker);

  let disposed = false;
  let activePromise = Promise.resolve();
  let busy = false;
  let runToken = 0;
  let preludeTimer = 0;
  let resolvePrelude = null;

  function stop() {
    runToken += 1;
    clearTimeout(preludeTimer);
    preludeTimer = 0;
    resolvePrelude?.();
    resolvePrelude = null;
    preludeBlocker.classList.remove('is-active');
    action.stop();
    draw.stop();
    Object.values(effects).forEach(effect => effect.stop());
    host.classList.remove('mj-win-callout-running');
    busy = false;
  }

  /*
   * hideResult 标记「这次演出期间不应显示结算」。旧的 DOM 结算面板已删除，
   * 目前 mj-win-callout-running 只是一个不绑定样式的状态标记；新的结算演出
   * 接入时直接挂到这个类上即可，不需要重新设计时序。
   */
  function run(playback, { hideResult = false } = {}) {
    if (!playback) return false;
    const token = ++runToken;
    busy = true;
    host.classList.toggle('mj-win-callout-running', hideResult);
    activePromise = Promise.resolve(playback).finally(() => {
      if (disposed || token !== runToken) return;
      busy = false;
      host.classList.remove('mj-win-callout-running');
    });
    return true;
  }

  function playAction(state, event) {
    const label = ACTION_PRESENTATIONS[event.type];
    const player = state.players[event.player];
    if (!label || !player) return false;
    stop();
    return run(action.play(label, {
      playerName: player.name,
      portrait: player.avatar,
    }), { hideResult: event.type === 'tsumo' || event.type === 'ron' });
  }

  /** 先完整展示桌面的砸牌/摊牌/盖牌，再进入普通或役满演出。 */
  function playWinAfterPrelude(state, event) {
    const presentation = resolveYakumanPresentation(state);
    const effectDelay = WIN_PRELUDE[event.type];
    if (!Number.isFinite(effectDelay)) return false;
    stop();
    const token = runToken;
    busy = true;
    host.classList.add('mj-win-callout-running');
    preludeBlocker.classList.add('is-active');
    activePromise = new Promise((resolve) => {
      resolvePrelude = resolve;
      preludeTimer = setTimeout(() => {
        preludeTimer = 0;
        (async () => {
          if (disposed || token !== runToken) return;
          const label = ACTION_PRESENTATIONS[event.type];
          const player = state.players[event.player];
          if (label && player) {
            await action.play(label, {
              playerName: player.name,
              portrait: player.avatar,
            });
          }
          if (disposed || token !== runToken) return;
          const extraWait = Math.max(
            WIN_TABLE_TIMING.postCalloutDelay,
            effectDelay - ACTION_CALLOUT_END_MS,
          );
          await wait(extraWait);
          if (disposed || token !== runToken) return;
          if (!presentation) return;
          const effect = effects[presentation.effectId];
          stage.setEffectLayer(effect);
          await effect.play(presentation.options);
        })().finally(() => {
          if (!disposed && token === runToken) {
            busy = false;
            host.classList.remove('mj-win-callout-running');
            preludeBlocker.classList.remove('is-active');
            resolvePrelude = null;
          }
          resolve();
        });
      }, 0);
    });
    return true;
  }

  function playDrawEnd(state) {
    const result = state.result?.kind === 'draw' ? state.result : null;
    const exhaustive = String(result?.name ?? '').includes('荒牌');
    const tenpaiSeats = exhaustive ? (result?.tenpai ?? []) : [];
    const waitsBySeat = exhaustive ? (result?.waits ?? null) : null;
    const hasScoreExchange = result?.deltas?.some(delta => Number(delta) !== 0);
    stop();
    return run((async () => {
      await draw.play({
        title: exhaustive ? '荒牌流局' : '流局',
        tenpaiSeats,
        waitsBySeat,
      });
      if (hasScoreExchange) {
        await stage.board.animateScoreDeltas?.(state, { scoresAreFinal: true });
      }
      // 分数滚动收尾留一小拍，再交还 controller 进入下一局。
      await wait(220);
    })(), { hideResult: true });
  }

  /** 测试面板也走正式运行时，不另建动画实例或渲染器。 */
  function playTestAction(label, seat = 0) {
    if (disposed) return false;
    const player = PARTICIPANTS[Math.max(0, Math.min(3, Number(seat) || 0))];
    if (!player) return false;
    stop();
    return run(action.play(label, {
      playerName: player.name,
      portrait: player.avatar,
    }), { hideResult: label === '自摸' || label === '和' });
  }

  function playTestEffect(effectId, options = {}) {
    if (disposed) return false;
    const effect = effects[effectId];
    if (!effect) return false;
    const seat = Math.max(0, Math.min(3, Number(options.seat) || 0));
    stop();
    stage.setEffectLayer(effect);
    return run(effect.play({ ...options, seat }), { hideResult: true });
  }

  function playTestDraw(options = {}) {
    if (disposed) return false;
    stop();
    return run((async () => {
      await draw.play({ tenpaiSeats: [0, 1, 2, 3], ...options });
      if (options.state) {
        await stage.board.animateScoreDeltas?.(options.state, {
          scoresAreFinal: true,
        });
      }
    })(), { hideResult: true });
  }

  return {
    /** 只消费控制器判定为“新增”的事件，重复 render 不会重复播放。 */
    consume(state, events) {
      if (disposed) return false;
      let started = false;
      for (const event of events) {
        if (event.type === 'tsumo' || event.type === 'ron') {
          started = playWinAfterPrelude(state, event) || started;
          continue;
        }
        if (event.type === 'draw-end') {
          started = playDrawEnd(state) || started;
          continue;
        }
        started = playAction(state, event) || started;
      }
      return started;
    },
    get busy() { return busy; },
    whenIdle() { return activePromise; },
    playTestAction,
    playTestEffect,
    playTestDraw,
    stop,
    dispose() {
      if (disposed) return;
      stop();
      disposed = true;
      preludeBlocker.remove();
      stage.setEffectLayer(null);
      action.dispose();
      draw.dispose();
      Object.values(effects).forEach(effect => effect.dispose());
    },
  };
}

function loadStyle(href) {
  const existing = [...document.styleSheets].some(sheet => sheet.href === href);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', () => reject(new Error(`麻将动画样式加载失败：${href}`)), {
      once: true,
    });
    document.head.appendChild(link);
  });
}
