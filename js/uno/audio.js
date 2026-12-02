// js/uno/audio.js —— UNO 果冻按钮与提示弹窗/语音音效模块
// 1. 所有果冻按钮（DRAW / PASS / 重开 / 音效开关 / 设置 / NEXT ROUND? / 模式切换 / 四色方块 / 7换牌对手键）
//    提供 pointerdown（软糯下陷）与 pointerup（Q弹回弹）两段式 WebAudio 合成音效。
// 2. 各提示弹窗与动画（UNO! 播报、4色选色弹出、CHOOSE YOUR COLOR 轮盘弹窗、SWAP HANDS WITH 换牌弹窗、
//    YOU WIN! 彩虹字结算、25张手牌爆牌淘汰）提供专属触发音效。
// 3. UNO! 喊声使用 `./assets/uno/sounds/莱莎喊UNO_元气原声.mp3`（回退兼容 `../素材/莱莎喊UNO_元气原声.mp3`）。

const UNO_VOICE_URLS = [
  './assets/uno/sounds/莱莎喊UNO_元气原声.mp3',
  '../素材/莱莎喊UNO_元气原声.mp3',
];

const BUTTON_PROFILES = {
  draw:          { preset: 'gummy',   pitch: 1.00 },
  pass:          { preset: 'pudding', pitch: 0.88 },
  restart:       { preset: 'bubble',  pitch: 1.06 },
  sound:         { preset: 'candy',   pitch: 1.04 },
  settings:      { preset: 'squish',  pitch: 0.96 },
  'next-round':  { preset: 'candy',   pitch: 1.12 },
  'mercy-on':    { preset: 'juicy',   pitch: 1.14 },
  'mercy-off':   { preset: 'gummy',   pitch: 0.94 },
  'cube-green':  { preset: 'pudding', pitch: 1.00 },
  'cube-blue':   { preset: 'pudding', pitch: 1.125 },
  'cube-yellow': { preset: 'pudding', pitch: 1.25 },
  'cube-red':    { preset: 'pudding', pitch: 1.50 },
  'swap-1':      { preset: 'candy',   pitch: 1.00 },
  'swap-2':      { preset: 'candy',   pitch: 1.12 },
  'swap-3':      { preset: 'candy',   pitch: 1.25 },
  default:       { preset: 'gummy',   pitch: 1.00 },
};

const ALL_PRESETS = ['gummy', 'pudding', 'bubble', 'squish', 'candy', 'slime', 'marimba', 'juicy'];

export function createUnoAudio({ getMuted = () => false } = {}) {
  let ctx = null;
  let noiseBuf = null;
  let lastPickedPreset = null;
  let activePressProfile = null;
  const masterGainScale = 0.85;
  const scheduledTimers = new Set();

  function resolveActivePreset() {
    const pool = ALL_PRESETS.filter((k) => k !== lastPickedPreset);
    const chosen = pool[Math.floor(Math.random() * pool.length)] || ALL_PRESETS[0];
    lastPickedPreset = chosen;
    return chosen;
  }

  function trackTimer(fn, delayMs) {
    const id = setTimeout(() => {
      scheduledTimers.delete(id);
      if (!isMuted()) fn();
    }, delayMs);
    scheduledTimers.add(id);
    return id;
  }

  function isMuted() {
    try { return Boolean(getMuted()); } catch { return false; }
  }

  function getSettingsScale(kind = 'sfx') {
    try {
      const g = window.Casino2dSettings?.store?.get?.()?.generalSettings;
      if (g) {
        const pct = Number(kind === 'voice' ? (g.voiceVolume ?? 80) : (g.sfxVolume ?? 75));
        if (Number.isFinite(pct)) return Math.max(0, Math.min(1, pct / 100));
      }
    } catch {}
    return 0.8;
  }

  function getAC() {
    if (typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch { return null; }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function getNoiseBuffer(ac) {
    if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
    noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.18), ac.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * 0.028));
    }
    return noiseBuf;
  }

  function buildParams(pitch = 1, vol = 1) {
    const sfxScale = getSettingsScale('sfx');
    return {
      pitch,
      wobble: 1.0,
      vol: Math.max(0, Math.min(1.2, sfxScale * masterGainScale * vol)),
    };
  }

  // ═══════════════════════════════════════════════════════════
  // 8 种果冻合成器核心（down 下压沉降 + up 弹起回弹）
  // ═══════════════════════════════════════════════════════════
  const SYNTHS = {
    gummy: {
      down(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(340 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(165 * p.pitch, t + 0.055);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.28 * p.vol, t + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
        osc.connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.07);
      },
      up(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const sub = ac.createOscillator();
        const gain = ac.createGain();
        const subGain = ac.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(240 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(640 * p.pitch, t + 0.058);
        osc.frequency.exponentialRampToValueAtTime(520 * p.pitch, t + 0.14);

        sub.type = 'triangle';
        sub.frequency.setValueAtTime(520 * p.pitch, t + 0.012);
        sub.frequency.exponentialRampToValueAtTime(1180 * p.pitch, t + 0.065);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.38 * p.vol, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.155);

        subGain.gain.setValueAtTime(0.0001, t + 0.01);
        subGain.gain.linearRampToValueAtTime(0.11 * p.vol, t + 0.022);
        subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

        osc.connect(gain).connect(ac.destination);
        sub.connect(subGain).connect(ac.destination);
        osc.start(t);
        sub.start(t + 0.01);
        osc.stop(t + 0.165);
        sub.stop(t + 0.1);
      },
    },

    pudding: {
      down(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const filter = ac.createBiquadFilter();
        const gain = ac.createGain();
        osc.type = 'triangle';
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(900, t);
        osc.frequency.setValueAtTime(300 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(140 * p.pitch, t + 0.07);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.32 * p.vol, t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
        osc.connect(filter).connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.085);
      },
      up(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        const gain = ac.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(220 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(540 * p.pitch, t + 0.055);
        osc.frequency.exponentialRampToValueAtTime(460 * p.pitch, t + 0.22);

        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(28 * Math.sqrt(p.wobble), t);
        lfoGain.gain.setValueAtTime(68 * p.wobble * p.pitch, t);
        lfoGain.gain.exponentialRampToValueAtTime(1.5, t + 0.21);
        lfo.connect(lfoGain).connect(osc.frequency);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.38 * p.vol, t + 0.009);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);

        osc.connect(gain).connect(ac.destination);
        osc.start(t);
        lfo.start(t);
        osc.stop(t + 0.24);
        lfo.stop(t + 0.24);
      },
    },

    bubble: {
      down(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(260 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(420 * p.pitch, t + 0.038);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.24 * p.vol, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
        osc.connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.05);
      },
      up(ac, p) {
        const t = ac.currentTime;
        [
          { delay: 0, f0: 290, f1: 880, dur: 0.075, amp: 0.36 },
          { delay: 0.036, f0: 480, f1: 1240, dur: 0.055, amp: 0.20 },
        ].forEach(({ delay, f0, f1, dur, amp }) => {
          const s = t + delay;
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f0 * p.pitch, s);
          osc.frequency.exponentialRampToValueAtTime(f1 * p.pitch, s + dur * 0.82);
          gain.gain.setValueAtTime(0.0001, s);
          gain.gain.linearRampToValueAtTime(amp * p.vol, s + 0.005);
          gain.gain.exponentialRampToValueAtTime(0.0001, s + dur);
          osc.connect(gain).connect(ac.destination);
          osc.start(s);
          osc.stop(s + dur + 0.01);
        });
      },
    },

    squish: {
      down(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const mod = ac.createOscillator();
        const modG = ac.createGain();
        const filt = ac.createBiquadFilter();
        const gain = ac.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(195 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(115 * p.pitch, t + 0.075);

        mod.frequency.setValueAtTime(95, t);
        modG.gain.setValueAtTime(45 * p.wobble, t);
        mod.connect(modG).connect(osc.frequency);

        filt.type = 'bandpass';
        filt.Q.setValueAtTime(4.2, t);
        filt.frequency.setValueAtTime(1100 * p.pitch, t);
        filt.frequency.exponentialRampToValueAtTime(340 * p.pitch, t + 0.075);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.36 * p.vol, t + 0.007);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

        osc.connect(filt).connect(gain).connect(ac.destination);
        osc.start(t);
        mod.start(t);
        osc.stop(t + 0.09);
        mod.stop(t + 0.09);
      },
      up(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const filt = ac.createBiquadFilter();
        const gain = ac.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(180 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(590 * p.pitch, t + 0.068);
        osc.frequency.exponentialRampToValueAtTime(470 * p.pitch, t + 0.15);

        filt.type = 'lowpass';
        filt.Q.setValueAtTime(5.5 * p.wobble, t);
        filt.frequency.setValueAtTime(380 * p.pitch, t);
        filt.frequency.exponentialRampToValueAtTime(1950 * p.pitch, t + 0.07);
        filt.frequency.exponentialRampToValueAtTime(750 * p.pitch, t + 0.16);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.38 * p.vol, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.165);

        osc.connect(filt).connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.175);
      },
    },

    candy: {
      down(ac, p) {
        SYNTHS.gummy.down(ac, p);
      },
      up(ac, p) {
        const t = ac.currentTime;
        [
          { delay: 0, fStart: 310, fPeak: 587.33, dur: 0.13, amp: 0.28 },
          { delay: 0.032, fStart: 420, fPeak: 880.0, dur: 0.15, amp: 0.28 },
        ].forEach(({ delay, fStart, fPeak, dur, amp }) => {
          const s = t + delay;
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(fStart * p.pitch, s);
          osc.frequency.exponentialRampToValueAtTime(fPeak * p.pitch, s + 0.035);
          osc.frequency.exponentialRampToValueAtTime(fPeak * 0.96 * p.pitch, s + dur);
          gain.gain.setValueAtTime(0.0001, s);
          gain.gain.linearRampToValueAtTime(amp * p.vol, s + 0.006);
          gain.gain.exponentialRampToValueAtTime(0.0001, s + dur);
          osc.connect(gain).connect(ac.destination);
          osc.start(s);
          osc.stop(s + dur + 0.01);
        });
      },
    },

    slime: {
      down(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(280 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(110 * p.pitch, t + 0.075);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.32 * p.vol, t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
        osc.connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.09);
      },
      up(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        const f = p.pitch;
        osc.frequency.setValueAtTime(160 * f, t);
        osc.frequency.exponentialRampToValueAtTime(720 * f, t + 0.045);
        osc.frequency.exponentialRampToValueAtTime(340 * f, t + 0.095);
        osc.frequency.exponentialRampToValueAtTime(590 * f, t + 0.145);
        osc.frequency.exponentialRampToValueAtTime(430 * f, t + 0.20);
        osc.frequency.exponentialRampToValueAtTime(495 * f, t + 0.25);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.38 * p.vol, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
        osc.connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.27);
      },
    },

    marimba: {
      down(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(135 * p.pitch, t + 0.032);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.30 * p.vol, t + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
        osc.connect(gain).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.045);
      },
      up(ac, p) {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const overtone = ac.createOscillator();
        const gain = ac.createGain();
        const overGain = ac.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(310 * p.pitch, t);
        osc.frequency.exponentialRampToValueAtTime(520 * p.pitch, t + 0.024);
        osc.frequency.exponentialRampToValueAtTime(485 * p.pitch, t + 0.095);

        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(1520 * p.pitch, t);
        overtone.frequency.exponentialRampToValueAtTime(980 * p.pitch, t + 0.025);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.36 * p.vol, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);

        overGain.gain.setValueAtTime(0.0001, t);
        overGain.gain.linearRampToValueAtTime(0.10 * p.vol, t + 0.002);
        overGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);

        osc.connect(gain).connect(ac.destination);
        overtone.connect(overGain).connect(ac.destination);
        osc.start(t);
        overtone.start(t);
        osc.stop(t + 0.11);
        overtone.stop(t + 0.032);
      },
    },

    juicy: {
      down(ac, p) {
        SYNTHS.pudding.down(ac, p);
      },
      up(ac, p) {
        const t = ac.currentTime;
        SYNTHS.gummy.up(ac, p);
        const noise = ac.createBufferSource();
        noise.buffer = getNoiseBuffer(ac);
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(6, t);
        bp.frequency.setValueAtTime(1400 * p.pitch, t);
        bp.frequency.exponentialRampToValueAtTime(3200 * p.pitch, t + 0.065);
        const ng = ac.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(0.18 * p.vol, t + 0.01);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
        noise.connect(bp).connect(ng).connect(ac.destination);
        noise.start(t);
        noise.stop(t + 0.075);
      },
    },
  };

  function resolveProfile(role = 'default', reuseLastPress = false) {
    const base = BUTTON_PROFILES[role] || BUTTON_PROFILES.default;
    if (reuseLastPress && activePressProfile && activePressProfile.role === role) {
      const saved = activePressProfile;
      activePressProfile = null;
      return saved;
    }
    const preset = resolveActivePreset(base.preset);
    const jitter = 0.96 + Math.random() * 0.08;
    const profile = {
      role,
      preset,
      pitch: base.pitch * jitter,
    };
    activePressProfile = profile;
    return profile;
  }

  function buttonDown(role = 'default', pitchMul = 1, force = false) {
    if (!force && isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const prof = resolveProfile(role, false);
    const synth = SYNTHS[prof.preset] || SYNTHS.gummy;
    synth.down(ac, buildParams(prof.pitch * pitchMul));
  }

  function buttonUp(role = 'default', pitchMul = 1, force = false) {
    if (!force && isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const prof = resolveProfile(role, true);
    const synth = SYNTHS[prof.preset] || SYNTHS.gummy;
    synth.up(ac, buildParams(prof.pitch * pitchMul));
  }

  // 播放外部音频文件（带多路径回退）
  function playAudioUrls(urls, volume = 0.85, rate = 1.0) {
    if (isMuted() || typeof Audio === 'undefined') return;
    const list = Array.isArray(urls) ? urls : [urls];
    let idx = 0;
    const tryNext = () => {
      if (idx >= list.length) return;
      const rawUrl = list[idx++];
      try {
        const audio = new Audio(encodeURI(rawUrl));
        audio.volume = Math.max(0, Math.min(1, volume));
        audio.playbackRate = rate;
        audio.addEventListener('error', tryNext, { once: true });
        audio.play().catch(() => {});
      } catch {
        tryNext();
      }
    };
    tryNext();
  }

  // ═══════════════════════════════════════════════════════════
  // 提示弹窗 / 播报 / 牌局事件专属触发音效
  // ═══════════════════════════════════════════════════════════

  // 1. UNO ! 喊声播报：莱莎喊UNO_元气原声.mp3 + 果冻闪光提示音
  function playUnoCalloutVoice() {
    if (isMuted()) return;
    const voiceScale = getSettingsScale('voice');
    playAudioUrls(UNO_VOICE_URLS, Math.min(1, voiceScale * masterGainScale * 1.1), 1.0);
    // 叠加轻巧的果冻闪光前奏，衬托头像滑入动画
    const ac = getAC();
    if (!ac) return;
    [1.0, 1.33, 1.66].forEach((ratio, idx) => {
      trackTimer(() => {
        SYNTHS.candy.up(ac, buildParams(ratio * 1.15, 0.42));
      }, idx * 45);
    });
  }

  // 2. 万能选色弹窗 / 轮盘选色弹窗弹出音
  function playChooseOpen(roulette = false) {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    if (roulette) {
      // CHOOSE / YOUR / COLOR 三个果冻词按 0ms / 95ms / 190ms 掉落（每词随机果冻风格）
      [0.92, 1.08, 1.28].forEach((pitch, idx) => {
        trackTimer(() => {
          const synth = SYNTHS[resolveActivePreset('pudding')] || SYNTHS.pudding;
          synth.up(ac, buildParams(pitch, 0.78));
        }, idx * 95);
      });
    }
    // 4 个 3D 果冻正方体按动画延迟依次 Pop-in
    const cubePitches = [1.0, 1.125, 1.25, 1.5];
    const stepMs = roulette ? 32 : 28;
    cubePitches.forEach((pitch, idx) => {
      trackTimer(() => {
        const synth = SYNTHS[resolveActivePreset('bubble')] || SYNTHS.bubble;
        synth.up(ac, buildParams(pitch, 0.72));
      }, idx * stepMs);
    });
  }

  // 3. 选色方块点击后四块同染 + 收缩退场
  function playChoosePick(color = 'blue') {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const colorPitch = { green: 1.0, blue: 1.125, yellow: 1.25, red: 1.5 }[color] || 1.125;
    const chosenPreset = resolveActivePreset('juicy');
    (SYNTHS[chosenPreset] || SYNTHS.juicy).up(ac, buildParams(colorPitch, 0.95));
    // 250ms 后收缩退场声
    trackTimer(() => {
      (SYNTHS[chosenPreset] || SYNTHS.bubble).down(ac, buildParams(colorPitch * 0.85, 0.65));
    }, 240);
  }

  // 4. 7 换牌 SWAP HANDS WITH 弹窗弹出音
  function playSwapOpen() {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    // SWAP / HANDS / WITH 三词掉落（0ms / 95ms / 190ms）
    [0.95, 1.12, 1.32].forEach((pitch, idx) => {
      trackTimer(() => {
        const synth = SYNTHS[resolveActivePreset('gummy')] || SYNTHS.gummy;
        synth.up(ac, buildParams(pitch, 0.75));
      }, idx * 95);
    });
    // HERMIONE / RON / DRACO 三个按钮依次弹出（50ms / 115ms / 180ms）
    [1.0, 1.12, 1.25].forEach((pitch, idx) => {
      trackTimer(() => {
        const synth = SYNTHS[resolveActivePreset('pudding')] || SYNTHS.pudding;
        synth.up(ac, buildParams(pitch, 0.72));
      }, 50 + idx * 65);
    });
  }

  // 5. 7 换牌选择对手确认 + 收缩退场
  function playSwapPick(seat = 1) {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const pitch = [1.0, 1.0, 1.12, 1.25][seat] || 1.08;
    const chosenPreset = resolveActivePreset('candy');
    (SYNTHS[chosenPreset] || SYNTHS.candy).up(ac, buildParams(pitch, 0.92));
    trackTimer(() => {
      (SYNTHS[chosenPreset] || SYNTHS.squish).down(ac, buildParams(0.88, 0.65));
    }, 235);
  }

  // 6. 胜负结算横幅（YOU WIN! / 赫敏 WIN! 彩虹字逐字掉落）
  function playWinBanner(winnerSeat = 0) {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const scaleNotes = winnerSeat === 0
      ? [1.0, 1.125, 1.25, 1.5, 1.68, 2.0, 2.25] // 玩家获胜：明亮大调上行果冻琶音
      : [1.35, 1.25, 1.125, 1.0, 0.9, 0.84, 1.0]; // AI 获胜：俏皮果冻落音
    scaleNotes.forEach((pitch, idx) => {
      trackTimer(() => {
        const synth = SYNTHS[resolveActivePreset('candy')] || SYNTHS.candy;
        synth.up(ac, buildParams(pitch, 0.82));
      }, idx * 55);
    });
  }

  // 7. No Mercy 25 张手牌过载爆牌淘汰音效
  function playBurstOverload() {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    // 前 240ms：果冻急剧充气膨胀
    [0.85, 1.02, 1.22, 1.48].forEach((pitch, idx) => {
      trackTimer(() => {
        SYNTHS.squish.up(ac, buildParams(pitch, 0.78));
      }, idx * 52);
    });
    // 260ms 爆裂瞬间：低频果冻冲击 + 漫天糖豆散落声
    trackTimer(() => {
      const t = ac.currentTime;
      const p = buildParams(0.65, 1.0);
      const boom = ac.createOscillator();
      const boomG = ac.createGain();
      boom.type = 'triangle';
      boom.frequency.setValueAtTime(190 * p.pitch, t);
      boom.frequency.exponentialRampToValueAtTime(42, t + 0.32);
      boomG.gain.setValueAtTime(0.0001, t);
      boomG.gain.linearRampToValueAtTime(0.48 * p.vol, t + 0.012);
      boomG.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      boom.connect(boomG).connect(ac.destination);
      boom.start(t);
      boom.stop(t + 0.36);

      // 散落果冻颗粒
      [1.6, 1.35, 1.8, 1.15, 1.5, 0.95].forEach((ratio, i) => {
        trackTimer(() => {
          SYNTHS.bubble.up(ac, buildParams(ratio, 0.72));
        }, i * 48);
      });
    }, 250);
  }

  // 8. 出牌（玩家点击手牌打出 / AI 出牌落桌）两段式果冻音（起手微弹 + 落桌 Q 弹回响）
  function playCardThrow(color = null) {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const basePitch = { green: 0.98, blue: 1.06, yellow: 1.14, red: 1.22 }[color] || 1.05;
    const presetName = resolveActivePreset('gummy');
    const synth = SYNTHS[presetName] || SYNTHS.gummy;
    synth.down(ac, buildParams(basePitch * 0.96, 0.72));
    trackTimer(() => {
      synth.up(ac, buildParams(basePitch, 0.88));
    }, 85);
  }

  // 9. 单音气泡音（规则弹窗出现）
  function playBubbleSingle(pitch = 1.0) {
    if (isMuted()) return;
    const ac = getAC();
    if (!ac) return;
    const p = buildParams(pitch, 0.85);
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300 * p.pitch, t);
    osc.frequency.exponentialRampToValueAtTime(860 * p.pitch, t + 0.068);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.36 * p.vol, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.082);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  return {
    buttonDown,
    buttonUp,
    playUnoCalloutVoice,
    playChooseOpen,
    playChoosePick,
    playSwapOpen,
    playSwapPick,
    playWinBanner,
    playBurstOverload,
    playCardThrow,
    playBubbleSingle,
  };
}
