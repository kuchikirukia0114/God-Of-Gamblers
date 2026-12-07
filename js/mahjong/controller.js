import { createModelChat } from '../core/model-turn.js';
import { requestMahjongAction, requestMahjongChat, formatMahjongInfo, mahjongEventItems, mahjongNames, setMahjongInfoReader, setMahjongRoundsReader } from './model-actions.js';
import { readGameSave, writeGameSave } from '../core/game-save.js';
/** 只连接规则、AI、场景、HUD和音频。不写麻将判定或CSS。 */
import { MahjongEngine } from './core/engine.js';
import { chooseAction } from './ai.js';
import { AI_DELAY, PARTICIPANTS, SETTLE_DELAY } from './config.js';
import { createHud } from './hud/index.js';
import { createAudio } from './audio.js';
import { winCalloutDelay } from './effects/runtime.js';
import {
  addBalance, DEFAULT_CHIPS, getBalance, mahjongPointsToChips, setBalance,
} from '../core/wallet.js';

export function createController({ host, stage, effects = null, returnGame = 'holdem', returnUrl = '', seed, onModelSpeech }) {
  const freshSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  const slot = 'round';
  const saved = seed === undefined ? readGameSave('mahjong', slot) : null;
  let matchSeed = seed ?? freshSeed();
  let journal = [];
  let publicLog = [], pendingReplies = [], previousRound = null;
  let modelBatch = null;
  let resumed = false;
  let engine = new MahjongEngine({ seed: matchSeed }),
    disposed = false,
    timer = null,
    generation = 0;
  let lastRevision = -1,
    seenEvent = 0,
    settlementReadyRevision = -1,
    jiejuSettledRevision = -1;
  /**
   * 麻将桌内固定 25,000 点棒开局，按现实标准汇率「100 点棒 = 1 筹码」
   * 将每局点棒涨跌与立直扣点实时折算到通用钱包（js/core/wallet.js）。
   */
  let lastSyncedScores = [25000, 25000, 25000, 25000];
  // 用同一个种子与已经提交的动作重建规则引擎，不经过演出和钱包。
  if (Number.isSafeInteger(saved?.seed) && Array.isArray(saved.journal)
    && saved.scores?.length === 4 && saved.scores.every(Number.isFinite)) {
    try {
      const candidate = new MahjongEngine({ seed: saved.seed });
      if (!candidate.start()) throw new Error('恢复开局失败');
      for (const step of saved.journal) {
        if (step === null ? !candidate.advance()
          : (!Array.isArray(step) || !candidate.submit(step[0], step[1]))) throw new Error('恢复动作失败');
      }
      const restored = candidate.snapshot(0);
      if (candidate.revision !== saved.revision || restored.players.some((p, i) => p.score !== saved.scores[i])) {
        throw new Error('恢复结果与存档不一致');
      }
      engine = candidate;
      matchSeed = saved.seed;
      journal = saved.journal;
      publicLog = Array.isArray(saved.publicLog) ? saved.publicLog : [];
      if (Number.isSafeInteger(saved.previousRound?.number) && typeof saved.previousRound.content === 'string') previousRound = saved.previousRound;
      pendingReplies = Array.isArray(saved.pendingReplies) ? saved.pendingReplies : [];
      lastSyncedScores = saved.scores.slice();
      seenEvent = restored.events.at(-1)?.id ?? 0;
      if (engine.phase === 'jieju') jiejuSettledRevision = engine.revision;
      if (engine.phase === 'hule') settlementReadyRevision = engine.revision;
      resumed = true;
    } catch (error) { console.warn('麻将续局存档不可用：', error.message); }
  }
  function saveMatch() {
    if (seed === undefined && engine.phase !== 'ready') {
      writeGameSave('mahjong', slot, { seed: matchSeed, journal, revision: engine.revision, scores: lastSyncedScores, publicLog, pendingReplies, previousRound });
    }
  }
  function submitMove(player, action) {
    if (!engine.submit(player, action)) return false;
    journal.push([player, action]);
    return true;
  }
  function showModelSpeech({ seat, text }, snapshot, names) {
    publicLog.push({ type: 'speech', seat, text });
    const player = snapshot.players[seat];
    onModelSpeech?.({ name: names[seat], text, avatar: player?.face ?? player?.avatar });
  }
  const modelChat = createModelChat({
    request: (text, isCurrent, signal) => requestMahjongChat({
      getSnapshot: (seat) => engine.snapshot(seat), events: publicLog.slice(), text, isCurrent, signal,
    }),
    publish: (reply) => {
      const state = engine.snapshot(0);
      const names = mahjongNames(state);
      for (const message of reply.messages) showModelSpeech(message, state, names);
      saveMatch();
      window.dispatchEvent(new Event('casino2d-table-info-changed'));
    },
  });
  function advanceMatch() {
    const before = engine.snapshot(0);
    const last = before.events.at(-1)?.id ?? 0;
    if (!engine.advance()) return false;
    journal.push(null);
    const snapshot = engine.snapshot(0);
    for (const event of snapshot.events.filter((item) => item.id > last)) {
      if (event.type === 'start') modelChat.cancel();
      if (event.type === 'start' && before.handId > 0) {
        previousRound = {
          number: before.handId, label: `${before.round} · ${before.honba} 本场`, status: 'finished',
          content: formatMahjongInfo('log', before, 0, publicLog),
        };
        publicLog = [];
      }
      const items = mahjongEventItems(event);
      if (!items) continue;
      publicLog.push({ type: 'action', seat: event.player, items });
      const index = pendingReplies.findIndex((item) => item.seat === event.player && item.type === items[0]);
      if (index >= 0) {
        const [{ messages }] = pendingReplies.splice(index, 1);
        const names = mahjongNames(snapshot);
        for (const message of messages) showModelSpeech(message, snapshot, names);
      }
    }
    pendingReplies = [];
    return true;
  }
  const onSpeech = ({ detail }) => {
    if (detail?.game !== 'mahjong' || typeof detail.text !== 'string' || !detail.text.trim()) return;
    publicLog.push({ type: 'speech', seat: 0, text: detail.text.trim() });
    saveMatch();
    window.dispatchEvent(new Event('casino2d-table-info-changed'));
  };
  window.addEventListener('casino2d-public-table-speech', onSpeech);
  setMahjongInfoReader((kind) => formatMahjongInfo(kind, engine.snapshot(0), 0, publicLog));
  setMahjongRoundsReader(() => {
    const state = engine.snapshot(0);
    const history = previousRound ? [previousRound] : [];
    if (state.handId > 0) history.push({
      number: state.handId, label: `${state.round} · ${state.honba} 本场`, current: true,
      status: ['hule', 'pingju', 'jieju'].includes(state.phase) ? 'finished' : 'playing',
      content: formatMahjongInfo('log', state, 0, publicLog),
    });
    return history;
  });
  const walletKeyForSeat = (seat) => (
    seat === 0 ? 'self' : (PARTICIPANTS[seat]?.character || `mahjong-seat-${seat}`)
  );
  function ensureMatchBuyIn() {
    if (getBalance('self') < 200) setBalance('self', 200);
    for (let seat = 1; seat < 4; seat += 1) {
      const key = walletKeyForSeat(seat);
      if (getBalance(key) < 200) setBalance(key, DEFAULT_CHIPS);
    }
  }
  function syncScoresToWallet(state) {
    if (!state || state.phase === 'ready' || !Array.isArray(state.players)) return;
    for (let seat = 0; seat < 4; seat += 1) {
      const currentScore = Number(state.players[seat]?.score ?? 25000);
      const deltaPoints = currentScore - lastSyncedScores[seat];
      if (deltaPoints !== 0) {
        lastSyncedScores[seat] = currentScore;
        addBalance(walletKeyForSeat(seat), mahjongPointsToChips(deltaPoints));
      }
    }
    if (state.phase === 'jieju' && jiejuSettledRevision !== state.revision && Array.isArray(state.result?.points)) {
      jiejuSettledRevision = state.revision;
      for (let seat = 0; seat < 4; seat += 1) {
        const totalMatchChips = Math.round(Number(state.result.points[seat]) * 10 * 100) / 100;
        const alreadySettledChips = mahjongPointsToChips((state.players[seat]?.score ?? 25000) - 25000);
        const bonusChips = Math.round((totalMatchChips - alreadySettledChips) * 100) / 100;
        if (bonusChips !== 0) addBalance(walletKeyForSeat(seat), bonusChips);
      }
      if (getBalance('self') < 200) setBalance('self', 200);
    }
  }
  const delayedVoiceTimers = new Set();
  const ui = { riichi: false };
  const audio = createAudio();
  window.__mahjongAudio = audio;
  // 启动时读取通用设置中的音效与语音音量
  try {
    const g = window.Casino2dSettings?.store?.get?.()?.generalSettings;
    if (g) {
      if (Number.isFinite(Number(g.sfxVolume))) audio.setVolume('sfx', Math.max(0, Math.min(1, Number(g.sfxVolume) / 100)));
      if (Number.isFinite(Number(g.voiceVolume))) audio.setVolume('voice', Math.max(0, Math.min(1, Number(g.voiceVolume) / 100)));
    }
  } catch {}
  const hud = createHud(host, {
    start,
    restart,
    next,
    act,
    setRiichi(value) {
      ui.riichi = value;
      render();
    },
    playSettlementFan: (name, pack, han) => {
      audio.unlock();
      return audio.playSettlementFan(name, pack, han);
    },
    animateScoreDeltas: (state) => stage.board.animateScoreDeltas?.(state, {
      scoresAreFinal: true,
    }),
    playSfx: (key, salt = 0) => {
      audio.unlock();
      return audio.playSfx(key, salt);
    },
    exit,
  });
  /** 离开麻将桌：清干净当前局再回到扑克玩法 */
  function exit() {
    dispose();
    location.href = returnUrl || `?game=${returnGame}`;
  }
  function cancel() {
    if (timer !== null) clearTimeout(timer);
    for (const id of delayedVoiceTimers) clearTimeout(id);
    delayedVoiceTimers.clear();
    timer = null;
    modelBatch?.abort();
    modelBatch = null;
    generation++;
  }
  function consumeAudioWithWinDelay(events) {
    const immediate = [];
    for (const event of events) {
      if (event.type !== 'tsumo' && event.type !== 'ron') {
        immediate.push(event);
        continue;
      }
      const token = generation;
      const delay = winCalloutDelay(event.type === 'tsumo');
      const id = setTimeout(() => {
        delayedVoiceTimers.delete(id);
        if (disposed || token !== generation) return;
        audio.unlock();
        audio.playActionVoice(event.type, event.player);
      }, delay);
      delayedVoiceTimers.add(id);
    }
    if (immediate.length) audio.consume(immediate);
  }
  function waitForEffects() {
    if (!effects?.busy) return false;
    const token = generation;
    effects.whenIdle().then(() => {
      if (disposed || token !== generation) return;
      settlementReadyRevision = engine.revision;
      render();
      schedule();
    });
    return true;
  }
  function render() {
    if (disposed) return;
    const state = engine.snapshot(0, { revealHands: true });
    // 立直后自动摸切：只剩 discard 行动时自动提交，玩家不能选牌
    if (state.players[0].riichi && !ui.riichi) {
      const actions = state.legalActions;
      const onlyDiscards = actions.length > 0 && actions.every((a) => a.type === 'discard');
      if (onlyDiscards) {
        submitMove(0, actions[0].id);
        if (!engine.pendingSeats.length) advanceMatch();
        schedule();
        return render();
      }
    }
    const freshEvents = [];
    for (const event of state.events) {
      if (event.id <= seenEvent) continue;
      seenEvent = event.id;
      freshEvents.push(event);
    }
    const hasFreshWinEvent = freshEvents.some(event => event.type === 'tsumo' || event.type === 'ron');
    const isWinResult = state.result?.kind === 'win';
    if (state.revision !== lastRevision) {
      ui.riichi = false;
      lastRevision = state.revision;
      syncScoresToWallet(state);
      saveMatch();
      stage.board.update(state);
    } else {
      saveMatch();
    }
    // 立直选牌、吃/碰后的强制出牌阶段，以及已经副露后的后续每一巡，
    // 都可预览“打出这张后听什么”。否则吃/碰那一次能看到待张，下一巡
    // 回到 zimo/dapai 普通弃牌阶段后提示会消失。
    const ownPlayer = state.players[0];
    const hasOpenMeld = Boolean(ownPlayer?.melds?.length);
    const previewWaits = ui.riichi || state.phase === 'fulou' || hasOpenMeld;
    const discardType = ui.riichi ? 'riichi' : 'discard';
    stage.board.setInput({
      legalTileIds: state.legalActions.filter(a => a.type === discardType).map(a => a.tileId),
      discard: commit,
      dimOthers: ui.riichi,
      // 有吃/碰/大明杠选项时，标记牌河里被叫的那张弃牌
      callTileId:
        state.legalActions.some((a) => ['chi', 'pon'].includes(a.type))
        || (state.legalActions.some((a) => a.type === 'kan')
          && state.legalActions.some((a) => a.type === 'pass'))
          ? state.lastDiscardId
          : null,
      // 悬停合法出牌时，按该物理牌对应的规则代码计算打出后的待张。
      hover: previewWaits
        ? (tileId) => {
            if (tileId == null) return hud.wait.hide();
            const action = state.legalActions.find(
              a => a.type === discardType && a.tileId === tileId,
            );
            const waits = action ? engine.waitsAfterDiscard(0, action.code) : [];
            if (waits.length) hud.wait.show(waits);
            else hud.wait.hide();
          }
        : null,
      sfx: (key, salt) => audio.playSfx(key, salt),
    });
    if (!previewWaits) hud.wait.hide();
    hud.update(state, {
      ...ui,
      settlementReady: !isWinResult || (settlementReadyRevision === state.revision && !effects?.busy && !hasFreshWinEvent),
    });
    const startedEffects = effects?.consume(state, freshEvents);
    if (hasFreshWinEvent || startedEffects) settlementReadyRevision = -1;
    consumeAudioWithWinDelay(freshEvents);
    stage.requestRender();
    stage.container.dataset.phase = state.phase;
    window.dispatchEvent(new Event('casino2d-table-info-changed'));
  }
  function safely(callback) {
    if (disposed) return;
    try {
      callback();
    } catch (error) {
      cancel();
      console.error(error);
    }
  }
  function schedule() {
    if (disposed || timer !== null || modelBatch) return;
    /*
     * 流局没有结算面板，演出结束后自动进入下一局。
     * 和牌会弹结算演出，由面板按钮调用 next()。
     *
     * 兜底说明：和牌前置演出由 effects.consume() 异步驱动；正常情况下
     * waitForEffects() 会在演出结束后把 settlementReadyRevision 标为当前 revision。
     * 但如果浏览器计时器、页面切换、资源加载或动作演出 Promise 没有按预期回调，
     * phase 会停在 hule，而旧逻辑直接 return，结算面板永远不会显示。
     * 所以 hule 阶段加一个只显示结算、不自动下一局的兜底计时器。
     * 整场结束（jieju）暂不做面板也不自动重开，出路是菜单栏。
     */
    if (engine.phase === 'hule') {
      if (effects?.busy) waitForEffects();
      if (settlementReadyRevision === engine.revision) return;
      const settleToken = generation,
        settleRevision = engine.revision;
      timer = setTimeout(() => {
        timer = null;
        if (disposed || settleToken !== generation || settleRevision !== engine.revision) return;
        settlementReadyRevision = engine.revision;
        render();
      }, 4200);
      return;
    }
    if (waitForEffects()) return;
    if (engine.phase === 'pingju') {
      if (settlementReadyRevision === engine.revision) {
        next();
        return;
      }
      const settleToken = generation,
        settleRevision = engine.revision;
      timer = setTimeout(() => {
        timer = null;
        if (disposed || settleToken !== generation || settleRevision !== engine.revision) return;
        next();
      }, SETTLE_DELAY);
      return;
    }
    if (['ready', 'jieju'].includes(engine.phase)) return;
    const seats = engine.pendingSeats.filter((id) => id !== 0);
    if (!seats.length && engine.pendingSeats.includes(0)) return;
    const token = generation, revision = engine.revision;
    timer = setTimeout(() => {
      timer = null;
      if (disposed || token !== generation || revision !== engine.revision) return;
      if (!seats.length) {
        safely(() => { advanceMatch(); render(); schedule(); });
        return;
      }
      void collectModelReplies(seats, token, revision);
    }, ['kaiju', 'qipai'].includes(engine.phase) ? 250 : AI_DELAY);
  }
  async function collectModelReplies(seats, token, revision) {
    const controller = new AbortController();
    modelBatch = controller;
    const active = () => !disposed && token === generation && revision === engine.revision && !controller.signal.aborted;
    const events = publicLog.slice();
    try {
      const decisions = await Promise.all(seats.map(async (seat) => {
        const snapshot = engine.snapshot(seat);
        try { return await requestMahjongAction(snapshot, seat, events, active, controller.signal); }
        catch (error) { console.warn('麻将模型动作失败：', error.message); return null; }
      }));
      if (!active()) return;
      safely(() => {
        for (const [i, seat] of seats.entries()) {
          const reply = decisions[i];
          const id = reply?.id ?? chooseAction(engine.snapshot(seat), seat);
          if (!submitMove(seat, id)) throw new Error('AI 行动已失效');
          if (reply?.type !== 'pass' && reply?.messages?.length) pendingReplies.push({ seat, type: reply.type, messages: reply.messages });
        }
        if (!engine.pendingSeats.length) advanceMatch();
        render();
      });
    } finally {
      if (modelBatch === controller) {
        modelBatch = null;
        if (!disposed && token === generation) schedule();
      }
    }
  }

  function start() {
    audio.unlock();
    safely(() => {
      ensureMatchBuyIn();
      lastSyncedScores = [25000, 25000, 25000, 25000];
      jiejuSettledRevision = -1;
      if (engine.start()) {
        render();
        schedule();
      }
    });
  }
  function act(actionId) {
    audio.unlock();
    safely(() => {
      if (submitMove(0, actionId)) {
        ui.riichi = false;
        if (!engine.pendingSeats.length) advanceMatch();
        render();
        schedule();
      }
    });
  }
  function commit(tileId) {
    const action = engine
      .snapshot(0)
      .legalActions.find(
        (a) => a.type === (ui.riichi ? 'riichi' : 'discard') && a.tileId === tileId,
      );
    if (action) act(action.id);
  }
  function next() {
    if (!['hule', 'pingju'].includes(engine.phase)) return;
    effects?.stop();
    cancel();
    safely(() => {
      advanceMatch();
      render();
      schedule();
    });
  }
  function restart() {
    modelChat.cancel();
    effects?.stop();
    cancel();
    audio.reset();
    matchSeed = freshSeed();
    journal = [];
    publicLog = [];
    previousRound = null;
    pendingReplies = [];
    if (seed === undefined) writeGameSave('mahjong', slot, null);
    engine = new MahjongEngine({ seed: matchSeed });
    // 新引擎的 handId 从头计数，显式重置照片牌，避免首局编号重复跳过动画。
    stage.board.resetSeatPlates?.();
    seenEvent = 0;
    settlementReadyRevision = -1;
    jiejuSettledRevision = -1;
    lastSyncedScores = [25000, 25000, 25000, 25000];
    lastRevision = -1;
    ui.riichi = false;
    start();
  }
  const resize = new ResizeObserver(() => {
    requestAnimationFrame(() => {
      if (!disposed) render();
    });
  });
  resize.observe(stage.container);
  function dispose() {
    if (disposed) return;
    disposed = true;
    modelChat.cancel();
    window.removeEventListener('casino2d-public-table-speech', onSpeech);
    setMahjongInfoReader(null);
    setMahjongRoundsReader(null);
    effects?.stop();
    cancel();
    resize.disconnect();
    hud.dispose();
    audio.dispose();
  }

  render();
  if (resumed) schedule();
  return {
    askChat: modelChat.ask,
    start,
    restart,
    next,
    act,
    exit,
    /**
     * 顶栏音效按钮的适配器（js/ui/game-nav.js 定义的那四个方法）。
     * 麻将的音频是 WebAudio + 增益节点，没有 muted 字段，所以在这里包一层，
     * 让切换栏不需要知道是扑克还是麻将。
     */
    sound: {
      isMuted: () => audio.isMuted(),
      setMuted: (value) => {
        audio.unlock();
        audio.setMuted(value);
      },
      play: () => {
        audio.unlock();
        audio.playSfx('ui-appear');
      },
      unlock: () => audio.unlock(),
    },
    playSettlementFan: (name, pack, han) => {
      audio.unlock();
      return audio.playSettlementFan(name, pack, han);
    },
    playActionVoice: (type, player = 0) => {
      audio.unlock();
      return audio.playActionVoice(type, player);
    },
    playSfx: (key, salt = 0) => {
      audio.unlock();
      return audio.playSfx(key, salt);
    },
    getSnapshot: () => engine.snapshot(0, { revealHands: true }),
    pauseAutomation: cancel,
    getAudioDiagnostics: audio.getDiagnostics,
    dispose,
  };
}
