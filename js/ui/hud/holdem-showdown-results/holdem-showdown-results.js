const CARD_ROOT = './assets/cards/showdown-gif';
const SUIT_NAMES = { S: '黑桃', H: '红桃', D: '方块', C: '梅花' };
const HAND_CLASS = [
  'high-card', 'one-pair', 'two-pair', 'trips', 'straight',
  'flush', 'full-house', 'quads', 'straight-flush',
];
const HAND_ENGLISH = [
  'HIGH CARD', 'ONE PAIR', 'TWO PAIR', 'THREE OF A KIND', 'STRAIGHT',
  'FLUSH', 'FULL HOUSE', 'FOUR OF A KIND', 'STRAIGHT FLUSH',
];
const BOARD_CARD_FIRST_DELAY = 240;
const BOARD_CARD_STEP_GAP = 250;
const FIRST_ROW_DELAY = 1680;
const ROW_DELAY_STEP = 920;
const ROW_ENTER_DURATION = 380;
const WINNINGS_DURATION = 1400;
// 先让全屏暗幕缓慢落稳，再播放公共牌框与玩家排行，避免复杂牌桌背景影响阅读。
const PANEL_REVEAL_DELAY = 650;
const BOARD_MUTE_NOTES = [45, 52, 57, 59, 60];

// 2~7 人独立设计的纯正原声西部木吉他编曲（锁定中低音黄金甜区 MIDI 40~69，0电子振荡器，带防破音软限幅）
const SHOWDOWN_PROFILES = {
  2: {
    damping: 0.9965, bodyMix: 0.68, pickHardness: 0.56, verb: 0.26,
    stages: [
      { bass: 40, notes: [47, 52, 55],     arpGap: 0.060, vel: 0.66 },
      { bass: 45, notes: [52, 57, 61, 64], arpGap: 0.050, vel: 0.78 },
    ],
  },
  3: {
    damping: 0.9965, bodyMix: 0.68, pickHardness: 0.58, verb: 0.28,
    stages: [
      { bass: 50, notes: [53, 57, 62],     arpGap: 0.058, vel: 0.62 },
      { bass: 40, notes: [52, 56, 59],     arpGap: 0.052, vel: 0.70 },
      { bass: 45, notes: [52, 57, 60, 64], arpGap: 0.046, vel: 0.78 },
    ],
  },
  4: {
    damping: 0.9965, bodyMix: 0.68, pickHardness: 0.58, verb: 0.28,
    stages: [
      { bass: 45, notes: [52, 57, 60],     arpGap: 0.058, vel: 0.58 },
      { bass: 48, notes: [55, 60, 64],     arpGap: 0.054, vel: 0.65 },
      { bass: 50, notes: [57, 62, 65],     arpGap: 0.050, vel: 0.72 },
      { bass: 45, notes: [52, 57, 61, 64], arpGap: 0.045, vel: 0.80 },
    ],
  },
  5: {
    damping: 0.9965, bodyMix: 0.66, pickHardness: 0.60, verb: 0.28,
    stages: [
      { bass: 45, notes: [52, 57],         arpGap: 0.060, vel: 0.56 },
      { bass: 48, notes: [55, 60],         arpGap: 0.056, vel: 0.62 },
      { bass: 50, notes: [57, 62, 65],     arpGap: 0.052, vel: 0.68 },
      { bass: 40, notes: [52, 56, 59, 64], arpGap: 0.048, vel: 0.74 },
      { muteIntro: [40, 45], bass: 45, notes: [52, 57, 61, 64], arpGap: 0.042, vel: 0.80 },
    ],
  },
  6: {
    damping: 0.9965, bodyMix: 0.66, pickHardness: 0.60, verb: 0.28,
    stages: [
      { bass: 40, notes: [47, 52],         arpGap: 0.060, vel: 0.54 },
      { bass: 43, notes: [50, 55, 59],     arpGap: 0.056, vel: 0.60 },
      { bass: 45, notes: [52, 57, 60],     arpGap: 0.054, vel: 0.65 },
      { bass: 48, notes: [55, 60, 64],     arpGap: 0.050, vel: 0.70 },
      { bass: 47, notes: [54, 59, 63],     arpGap: 0.048, vel: 0.75 },
      { muteIntro: [40, 47], bass: 40, notes: [52, 56, 59, 64], arpGap: 0.042, vel: 0.80 },
    ],
  },
  7: {
    damping: 0.9965, bodyMix: 0.66, pickHardness: 0.60, verb: 0.28,
    stages: [
      { bass: 45, notes: [52, 57],         arpGap: 0.062, vel: 0.52 },
      { bass: 48, notes: [55, 60],         arpGap: 0.058, vel: 0.57 },
      { bass: 50, notes: [57, 62],         arpGap: 0.055, vel: 0.62 },
      { bass: 41, notes: [53, 57, 60],     arpGap: 0.052, vel: 0.67 },
      { bass: 48, notes: [55, 60, 64],     arpGap: 0.048, vel: 0.71 },
      { bass: 40, notes: [52, 56, 59, 64], arpGap: 0.045, vel: 0.76 },
      { muteIntro: [45, 52], bass: 45, notes: [52, 57, 61, 64, 69], arpGap: 0.042, vel: 0.80 },
    ],
  },
};

/**
 * 德州扑克摊牌结果面板。
 * 玩法层提供最终评分与奖金，本模块负责排序、入场时序、牌面和奖金滚动。
 */
export function createHoldemShowdownResults(host, audio = null) {
  if (!host) throw new Error('德州摊牌结算面板缺少挂载节点');

  const root = document.createElement('section');
  root.className = 'holdem-showdown-results is-hidden';
  root.setAttribute('aria-label', '摊牌拼牌结果');
  root.setAttribute('aria-hidden', 'true');

  const backdrop = document.createElement('div');
  backdrop.className = 'holdem-showdown-results__backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  const boardElement = document.createElement('div');
  boardElement.className = 'holdem-showdown-results__board';
  const playersElement = document.createElement('div');
  playersElement.className = 'holdem-showdown-results__players';
  root.append(boardElement, playersElement, backdrop);
  host.appendChild(root);

  let generation = 0;
  let timers = [];
  let frames = [];
  const guitarSynth = createShowdownGuitarSynth(() => Boolean(audio?.muted));

  function show({ board = [], players = [] } = {}) {
    stopAnimations();
    const token = ++generation;
    const sorted = [...players].sort(compareResultRows);

    boardElement.replaceChildren(...board.map((id) => createCardImage(id, 'holdem-showdown-results__board-card')));
    boardElement.setAttribute('aria-label', `公共牌：${board.map(cardLabel).join('、')}`);
    playersElement.replaceChildren(...sorted.map((player, index) => createPlayerRow(player, index, sorted.length)));

    root.classList.remove('is-hidden', 'is-entering');
    root.setAttribute('aria-hidden', 'false');
    void root.offsetWidth;
    root.classList.add('is-entering');

    // 1. 顶部 5 张公共牌依次落位：触发最受欢迎的 5 声西部掌心闷音低音递进
    for (let i = 0; i < board.length; i += 1) {
      const cardDelay = PANEL_REVEAL_DELAY + BOARD_CARD_FIRST_DELAY + i * BOARD_CARD_STEP_GAP;
      timers.push(setTimeout(() => guitarSynth.playBoardStep(i, sorted.length), cardDelay));
    }

    // 2. 玩家结果行从弱到强依次飞入：触发对应人数的专属西部木吉他递进和弦
    for (let step = 0; step < sorted.length; step += 1) {
      const stageDelay = PANEL_REVEAL_DELAY + FIRST_ROW_DELAY + step * ROW_DELAY_STEP;
      timers.push(setTimeout(() => guitarSynth.playPlayerStage(step, sorted.length), stageDelay));
    }

    for (const [index, player] of sorted.entries()) {
      if ((Number(player.amount) || 0) <= 0) continue;
      const delay = rowDelay(index, sorted.length) + ROW_ENTER_DURATION;
      const amountElement = playersElement.children[index].querySelector('.holdem-showdown-results__winnings');
      amountElement.textContent = '$0';
      timers.push(setTimeout(() => {
        audio?.play?.('holdem.winnerPayout');
        animateAmount(amountElement, Number(player.amount), token);
      }, delay));
    }

    const strongestDelay = sorted.length ? rowDelay(0, sorted.length) : 0;
    const completeAfter = Math.max(390, strongestDelay + ROW_ENTER_DURATION + WINNINGS_DURATION);
    return new Promise((resolve) => {
      timers.push(setTimeout(resolve, completeAfter));
    });
  }

  function hide() {
    generation += 1;
    stopAnimations();
    root.classList.add('is-hidden');
    root.classList.remove('is-entering');
    root.setAttribute('aria-hidden', 'true');
    boardElement.replaceChildren();
    playersElement.replaceChildren();
  }

  function destroy() {
    hide();
    root.remove();
  }

  function stopAnimations() {
    timers.forEach(clearTimeout);
    frames.forEach(cancelAnimationFrame);
    timers = [];
    frames = [];
  }

  function animateAmount(element, target, token) {
    const startedAt = performance.now();
    const update = (now) => {
      if (token !== generation) return;
      const progress = Math.min(1, (now - startedAt) / WINNINGS_DURATION);
      const eased = 1 - ((1 - progress) ** 3);
      element.textContent = formatMoney(Math.round(target * eased));
      if (progress < 1) frames.push(requestAnimationFrame(update));
    };
    frames.push(requestAnimationFrame(update));
  }

  return { root, show, hide, destroy };
}

function createPlayerRow(player, index, count) {
  const row = document.createElement('article');
  const handType = isRoyal(player.score) ? 'royal' : HAND_CLASS[player.score.category] ?? 'high-card';
  row.className = 'holdem-showdown-results__player';
  row.style.setProperty('--showdown-row-delay', `${rowDelay(index, count)}ms`);

  const name = document.createElement('div');
  name.className = 'holdem-showdown-results__name';
  name.textContent = player.name;

  const cards = document.createElement('div');
  cards.className = 'holdem-showdown-results__cards';
  cards.setAttribute('aria-label', player.hole.map(cardLabel).join('、'));
  cards.append(...player.hole.map((id) => createCardImage(id, 'holdem-showdown-results__hole-card')));

  const hand = document.createElement('div');
  hand.className = `holdem-showdown-results__hand holdem-showdown-results__hand--${handType}`;
  hand.textContent = isRoyal(player.score) ? 'ROYAL FLUSH' : HAND_ENGLISH[player.score.category] ?? 'HIGH CARD';

  const winnings = document.createElement('div');
  winnings.className = 'holdem-showdown-results__winnings';
  const amount = Number(player.amount) || 0;
  if (amount > 0) {
    winnings.textContent = formatMoney(amount);
    winnings.setAttribute('aria-label', `赢得 ${formatMoney(amount)}`);
  } else {
    winnings.setAttribute('aria-hidden', 'true');
  }

  row.append(name, cards, hand, winnings);
  return row;
}

function compareResultRows(a, b) {
  const category = b.score.category - a.score.category;
  if (category) return category;
  const length = Math.max(a.score.kickers.length, b.score.kickers.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (b.score.kickers[index] ?? 0) - (a.score.kickers[index] ?? 0);
    if (difference) return difference;
  }
  return (a.seatOrder ?? a.id ?? 0) - (b.seatOrder ?? b.id ?? 0);
}

function rowDelay(index, count) {
  return PANEL_REVEAL_DELAY + FIRST_ROW_DELAY + (count - index - 1) * ROW_DELAY_STEP;
}

function isRoyal(score) {
  return score.category === 8 && score.kickers[0] === 14;
}

function createCardImage(id, className) {
  const image = document.createElement('img');
  image.className = className;
  image.src = cardUrl(id);
  image.alt = cardLabel(id);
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

function formatMoney(value) {
  return `$${(Number(value) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function midiToFreq(m) {
  return 440 * (2 ** ((m - 69) / 12));
}

function createShowdownGuitarSynth(isMuted) {
  let actx = null;
  let master = null;
  let comp = null;
  let limiter = null;
  let dryBus = null;
  let bodyBus = null;
  let verb = null;
  let wetGain = null;

  function ensureContext() {
    if (isMuted?.()) return false;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return false;
    if (actx) {
      actx.resume?.();
      return true;
    }
    actx = new AudioCtx();

    comp = actx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 4.5;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;

    limiter = actx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < 2048; i += 1) {
      const x = (i * 2) / 2047 - 1;
      curve[i] = Math.tanh(x * 1.2) / Math.tanh(1.2);
    }
    limiter.curve = curve;
    limiter.oversample = '2x';

    master = actx.createGain();
    master.gain.value = 0.85;
    comp.connect(limiter);
    limiter.connect(master);
    master.connect(actx.destination);

    dryBus = actx.createGain();
    dryBus.gain.value = 0.78;
    dryBus.connect(comp);

    bodyBus = actx.createGain();
    bodyBus.gain.value = 0.58;
    const resonances = [
      { freq: 98,   Q: 3.8, gain: 4.8 },
      { freq: 205,  Q: 3.2, gain: 4.0 },
      { freq: 435,  Q: 2.8, gain: 3.0 },
      { freq: 1120, Q: 2.2, gain: 1.8 },
    ];
    let chain = bodyBus;
    resonances.forEach((r) => {
      const eq = actx.createBiquadFilter();
      eq.type = 'peaking';
      eq.frequency.value = r.freq;
      eq.Q.value = r.Q;
      eq.gain.value = r.gain;
      chain.connect(eq);
      chain = eq;
    });
    chain.connect(comp);

    verb = actx.createConvolver();
    verb.buffer = createImpulse(actx, 1.6, 3.0);
    wetGain = actx.createGain();
    wetGain.gain.value = 0.26;
    verb.connect(wetGain);
    wetGain.connect(comp);
    return true;
  }

  function createImpulse(ctx, dur, decay) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * dur);
    const buf = ctx.createBuffer(2, len, rate);
    const earlyTaps = [0.011, 0.019, 0.029, 0.043, 0.061, 0.083];
    for (let ch = 0; ch < 2; ch += 1) {
      const d = buf.getChannelData(ch);
      earlyTaps.forEach((tap, idx) => {
        const s = Math.floor((tap + ch * 0.0023) * rate);
        if (s < len) d[s] += (idx % 2 === 0 ? 0.35 : -0.28) * (0.82 ** idx);
      });
      let lp = 0;
      for (let i = 0; i < len; i += 1) {
        const t = i / len;
        const n = (Math.random() * 2 - 1) * ((1 - t) ** decay) * 0.40;
        lp = lp * 0.72 + n * 0.28;
        d[i] += lp;
      }
    }
    return buf;
  }

  function pluckString(freq, when = 0, opts = {}, prof = SHOWDOWN_PROFILES[7]) {
    if (!ensureContext()) return;
    const ti = actx.currentTime + when;
    const vel = opts.velocity ?? 0.75;
    const isMute = Boolean(opts.palmMute);
    const pickPos = opts.pickPos ?? 0.24;
    const sr = actx.sampleRate;
    const dur = opts.dur ?? (isMute ? 0.85 : (1.50 + Math.min(0.42, vel * 0.38)));
    const len = Math.floor(sr * dur);
    const buf = actx.createBuffer(2, len, sr);
    const detunes = [1.0 - 0.00045, 1.0 + 0.00045];

    for (let ch = 0; ch < 2; ch += 1) {
      const d = buf.getChannelData(ch);
      const f = freq * detunes[ch];
      const exactPeriod = sr / f;
      const N = Math.max(2, Math.floor(exactPeriod - 0.5));
      const frac = exactPeriod - N;
      const alpha = (1 - frac) / (1 + frac);

      const exc = new Float32Array(N);
      let pink = 0;
      const hardness = Math.min(0.90, (prof.pickHardness || 0.60) * (0.7 + vel * 0.30));
      for (let i = 0; i < N; i += 1) {
        const phase = i / N;
        const pluckShape = phase < pickPos ? (phase / pickPos) : ((1 - phase) / (1 - pickPos));
        const white = Math.random() * 2 - 1;
        pink = pink * (1 - hardness * 0.65) + white * (hardness * 0.65);
        exc[i] = pluckShape * 0.55 + pink * 0.65;
      }
      const combDelay = Math.max(1, Math.floor(N * pickPos));
      let mean = 0;
      for (let i = 0; i < N; i += 1) {
        const prev = exc[(i - combDelay + N) % N];
        d[i] = exc[i] - prev * 0.52;
        mean += d[i];
      }
      mean /= N;
      for (let i = 0; i < N; i += 1) d[i] = (d[i] - mean) * Math.min(1.10, vel);

      const clickLen = Math.min(len, Math.floor(sr * 0.0032));
      for (let i = 0; i < clickLen; i += 1) {
        const env = (1 - i / clickLen) ** 2.2;
        d[i] += (Math.random() * 2 - 1) * env * 0.26 * vel * hardness;
      }

      const pitchFactor = Math.min(1, Math.max(0, (freq - 80) / 500));
      const baseRho = isMute ? 0.982 : ((prof.damping || 0.9965) + (1 - pitchFactor) * 0.0014);
      const rho = Math.min(0.9984, baseRho);
      const stretch = isMute ? 0.48 : Math.max(0.16, 0.34 - vel * 0.16 - hardness * 0.06);

      let apPrevX = 0;
      let apPrevY = 0;
      for (let i = N; i < len; i += 1) {
        const x0 = d[i - N];
        const x1 = d[i - N + 1] ?? x0;
        const lp = (1 - stretch) * x0 + stretch * x1;
        const y = alpha * lp + apPrevX - alpha * apPrevY;
        apPrevX = lp;
        apPrevY = y;
        d[i] = rho * y;
      }

      const fade = Math.floor(sr * 0.24);
      for (let i = 0; i < fade; i += 1) {
        const k = i / fade;
        d[len - 1 - i] *= k * k;
      }
    }

    const src = actx.createBufferSource();
    src.buffer = buf;
    const panner = actx.createStereoPanner ? actx.createStereoPanner() : null;
    if (panner) panner.pan.setValueAtTime(opts.pan ?? 0, ti);

    const g = actx.createGain();
    g.gain.setValueAtTime(0.32 * vel, ti);

    if (panner) { src.connect(panner); panner.connect(g); } else { src.connect(g); }
    g.connect(dryBus); g.connect(bodyBus); g.connect(verb);
    src.start(ti); src.stop(ti + dur + 0.04);
  }

  function playBoardStep(i, totalPlayers = 7) {
    const prof = SHOWDOWN_PROFILES[Math.max(2, Math.min(7, totalPlayers || 7))] || SHOWDOWN_PROFILES[7];
    const bMidi = BOARD_MUTE_NOTES[i % BOARD_MUTE_NOTES.length];
    pluckString(midiToFreq(bMidi), 0, {
      velocity: 0.56 + i * 0.07,
      palmMute: i < 4,
      pickPos: 0.26 - i * 0.02,
      pan: -0.24 + i * 0.12,
    }, prof);
  }

  function playPlayerStage(stepIndex, totalPlayers = 7) {
    if (!ensureContext()) return;
    const clampedCount = Math.max(2, Math.min(7, totalPlayers || 7));
    const prof = SHOWDOWN_PROFILES[clampedCount] || SHOWDOWN_PROFILES[7];
    const st = prof.stages[Math.min(prof.stages.length - 1, stepIndex)];
    const progress = clampedCount <= 1 ? 1 : stepIndex / (clampedCount - 1);
    const totalStrings = 1 + st.notes.length;
    const chordNorm = Math.min(1.0, 1.85 / (totalStrings ** 0.48));
    let baseOffset = 0;

    if (st.muteIntro) {
      st.muteIntro.forEach((mMidi, idx) => {
        pluckString(midiToFreq(mMidi), idx * 0.068, {
          velocity: st.vel * 0.78,
          palmMute: true,
          pickPos: 0.26,
          pan: -0.20 + idx * 0.08,
        }, prof);
      });
      baseOffset = st.muteIntro.length * 0.068 + 0.025;
    }

    if (st.bass) {
      pluckString(midiToFreq(st.bass), baseOffset, {
        velocity: st.vel * 0.85 * chordNorm,
        pickPos: 0.25,
        pan: -0.16,
      }, prof);
    }

    st.notes.forEach((midi, idx) => {
      const isTop = idx === st.notes.length - 1;
      const delay = baseOffset + (idx + 1) * (st.arpGap || 0.048);
      const pan = ((idx % 2 === 0 ? 1 : -1) * (0.12 + idx * 0.045));
      pluckString(midiToFreq(midi), delay, {
        velocity: (isTop ? st.vel * 0.88 : st.vel * 0.78) * chordNorm,
        pickPos: 0.25 - progress * 0.03,
        pan: Math.max(-0.45, Math.min(0.45, pan)),
      }, prof);
    });
  }

  return { playBoardStep, playPlayerStage };
}
