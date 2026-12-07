/**
 * 斗地主专属音效与男女声语音模块
 *
 * 素材来源：./assets/doudizhu/audio/（复制自 素材/斗地主素材/音效包）
 *   - effects/：deal, reveal, play, turn, bomb, plane, straight, warning, win, lose, menu
 *   - voices/{male|female}/：bid, pass, single, pair, trio, type, beat, alert, msgs, misc
 */

import { getDoudizhuSeatAgent, getDoudizhuSeatAvatar, getDoudizhuSeatName } from './players.js';
import { detectCombo } from './rules.mjs';

const AUDIO_ROOT = './assets/doudizhu/audio';

const EFFECT_FILES = {
  bomb: `${AUDIO_ROOT}/effects/bomb.mp3`,
  plane: `${AUDIO_ROOT}/effects/plane.mp3`,
  straight: `${AUDIO_ROOT}/effects/straight.mp3`,
  warning: `${AUDIO_ROOT}/effects/warning.mp3`,
  win: `${AUDIO_ROOT}/effects/win.mp3`,
  lose: `${AUDIO_ROOT}/effects/lose.mp3`,
  menu: `${AUDIO_ROOT}/effects/menu.mp3`,
};

const RANK_VOICE_KEY = {
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
  15: '2',
  16: 'joker_small',
  17: 'joker_big',
};

const COMBO_TYPE_VOICE = {
  'triple-single': 'type/type_trio_single',
  'triple-pair': 'type/type_trio_pair',
  straight: 'type/type_straight',
  'pair-chain': 'type/type_pairstraight',
  airplane: 'type/type_plane',
  'four-two-single': 'type/type_four_two',
  'four-two-pair': 'type/type_four_twopair',
  bomb: 'type/type_bomb',
  rocket: 'type/type_rocket',
};

const PASS_VOICES = {
  male: ['pass/pass', 'pass/pass_buyao', 'pass/pass_guo', 'pass/pass_peng'],
  female: ['pass/pass_buyao', 'pass/pass_guo', 'pass/pass_kan', 'pass/pass_yaobuqi'],
};

const GRAB_VOICES = ['bid/bid_grab', 'bid/bid_grab2', 'bid/bid_grab3'];
const BEAT_VOICES = ['beat/beat', 'beat/beat_bigger', 'beat/beat_cover'];

const FEMALE_HINTS = [
  'hermione', 'luna', 'ginny', 'yumeko', 'kirari', 'mary', 'midari', 'ryza',
  '赫敏', '卢娜', '金妮', '梦子', '绮罗莉', '芽亚里', '生志摩妄', '莱莎', '女',
];

const MALE_HINTS = [
  'harry', 'ron', 'draco', 'arthur', 'cedric', 'gintoki', 'katsura', 'sakamoto', 'takasugi', 'akagi', 'washizu',
  '哈利', '罗恩', '德拉科', '亚瑟', '塞德里克', '银时', '桂', '辰马', '高杉', '赤木', '鹫巢', '男',
];

/**
 * 根据座位角色配置（头像 / 名称 / ID）自动推断男女声：
 *   - 默认 0 号位（哈利）男声、1 号位（赫敏）女声、2 号位（罗恩）男声；
 *   - 若在设置中更换了座位角色或头像，自动按角色特征切换男女声。
 */
export function resolveSeatGender(seat = 0) {
  const idx = Number(seat) || 0;
  const agent = idx === 0 ? null : getDoudizhuSeatAgent(idx);
  const avatar = String(getDoudizhuSeatAvatar(idx) || '').toLowerCase();
  const name = String(getDoudizhuSeatName(idx) || '').toLowerCase();
  const rawGender = String(agent?.gender || '').toLowerCase();
  if (rawGender === 'female' || rawGender === 'f' || rawGender === '女') return 'female';
  if (rawGender === 'male' || rawGender === 'm' || rawGender === '男') return 'male';

  const haystack = [
    agent?.id,
    agent?.avatar,
    agent?.name,
    agent?.defaultName,
    avatar,
    name,
  ].filter(Boolean).join(' ').toLowerCase();

  for (const token of FEMALE_HINTS) {
    if (haystack.includes(token)) return 'female';
  }
  for (const token of MALE_HINTS) {
    if (haystack.includes(token)) return 'male';
  }
  return idx === 1 ? 'female' : 'male';
}

export function createDoudizhuAudio({ getMuted = () => false } = {}) {
  const pool = new Map();
  const lastVariant = new Map();
  const activeAudios = new Set();
  const timers = new Set();
  const history = [];

  function isMuted() {
    try {
      return Boolean(getMuted());
    } catch {
      return false;
    }
  }

  function getVolumeScale(channel = 'sfx') {
    try {
      const g = window.Casino2dSettings?.store?.get?.()?.generalSettings;
      if (g) {
        const raw = Number(channel === 'voice' ? (g.voiceVolume ?? 80) : (g.sfxVolume ?? 75));
        if (Number.isFinite(raw)) return Math.max(0, Math.min(1, raw / 100));
      }
    } catch {}
    return channel === 'voice' ? 0.8 : 0.75;
  }

  function pickVariant(key, list) {
    if (!Array.isArray(list) || !list.length) return null;
    if (list.length === 1) return list[0];
    let idx = Math.floor(Math.random() * list.length);
    if (idx === lastVariant.get(key)) {
      idx = (idx + 1) % list.length;
    }
    lastVariant.set(key, idx);
    return list[idx];
  }

  function schedule(fn, delayMs) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!isMuted()) fn();
    }, delayMs);
    timers.add(id);
    return id;
  }

  function grabAudio(url) {
    let list = pool.get(url);
    if (!list) {
      list = [];
      pool.set(url, list);
    }
    const free = list.find((a) => a.paused || a.ended);
    if (free) return free;
    if (list.length >= 4) {
      const reused = list[0];
      reused.pause();
      reused.currentTime = 0;
      return reused;
    }
    const audio = new Audio(url);
    audio.preload = 'auto';
    list.push(audio);
    return audio;
  }

  function playUrl(url, { channel = 'sfx', volume = 1, rate = 1, loop = false, tag = '', seat = null, gender = null } = {}) {
    if (!url || isMuted() || typeof Audio === 'undefined') return null;
    const scale = getVolumeScale(channel);
    if (scale <= 0) return null;

    const audio = grabAudio(url);
    audio.loop = Boolean(loop);
    audio.volume = Math.max(0, Math.min(1, scale * volume));
    audio.playbackRate = rate;
    audio.currentTime = 0;
    activeAudios.add(audio);

    const cleanup = () => activeAudios.delete(audio);
    audio.addEventListener('ended', cleanup, { once: true });
    audio.addEventListener('pause', cleanup, { once: true });
    audio.addEventListener('error', cleanup, { once: true });

    history.push({
      tag: tag || url.split('/').pop()?.replace(/\.mp3$/i, '') || 'sound',
      channel,
      url,
      seat,
      gender,
      time: Math.round(performance.now()),
    });
    if (history.length > 80) history.shift();

    audio.play().catch(() => cleanup());
    return audio;
  }

  function voiceUrl(gender, relPath) {
    const clean = String(relPath).replace(/\.mp3$/i, '');
    const g = gender === 'female' ? 'female' : 'male';
    return `${AUDIO_ROOT}/voices/${g}/${clean}.mp3`;
  }

  function playEffect(name, { volume = 0.9, rate = 1 } = {}) {
    const url = EFFECT_FILES[name];
    if (!url) return null;
    return playUrl(url, { channel: 'sfx', volume, rate, tag: `effect:${name}` });
  }

  function playVoice(seat, relPath, { volume = 0.95 } = {}) {
    const gender = resolveSeatGender(seat);
    const url = voiceUrl(gender, relPath);
    return playUrl(url, {
      channel: 'voice',
      volume,
      tag: `voice:${gender}:${String(relPath).replace(/\.mp3$/i, '')}`,
      seat: Number(seat) || 0,
      gender,
    });
  }

  function stopAll() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const audio of [...activeAudios]) {
      try {
        audio.loop = false;
        audio.pause();
        audio.currentTime = 0;
      } catch {}
    }
    activeAudios.clear();
  }

  /**
   * 叫牌 / 抢地主 / 加倍 / 不出 语音播报
   */
  function playCallout(seat = 0, textOrAction = '') {
    const key = String(textOrAction || '').trim();
    if (!key) return null;
    const gender = resolveSeatGender(seat);

    if (key === '叫地主' || key === 'call' || key === 'bid_call') {
      return playVoice(seat, 'bid/bid_call');
    }
    if (key === '不叫' || key === 'nocall' || key === 'bid_nocall') {
      return playVoice(seat, 'bid/bid_nocall');
    }
    if (key === '抢地主' || key === '我抢' || key === 'grab' || key === 'bid_grab') {
      const chosen = pickVariant(`grab:${gender}`, GRAB_VOICES);
      return playVoice(seat, chosen);
    }
    if (key === '不抢' || key === 'nograb' || key === 'bid_nograb') {
      return playVoice(seat, 'bid/bid_nograb');
    }
    if (key === '加倍' || key === 'double') {
      return playVoice(seat, 'bid/double');
    }
    if (key === '不加倍' || key === 'nodouble') {
      return playVoice(seat, 'bid/nodouble');
    }
    if (key === '不出' || key === '不要' || key === '过' || key === '要不起' || key === 'pass') {
      const list = PASS_VOICES[gender] || PASS_VOICES.male;
      const chosen = pickVariant(`pass:${gender}`, list);
      return playVoice(seat, chosen);
    }
    return null;
  }

  function resolveComboVoicePath(combo) {
    if (!combo?.type) return null;
    const rankKey = RANK_VOICE_KEY[combo.rank];
    if (combo.type === 'single' && rankKey) return `single/single_${rankKey}`;
    if (combo.type === 'pair' && rankKey) return `pair/pair_${rankKey}`;
    if (combo.type === 'triple' && rankKey) return `trio/trio_${rankKey}`;
    return COMBO_TYPE_VOICE[combo.type] || null;
  }

  /**
   * 剩余 1 张 / 2 张手牌警报音效 + 报单/报双语音
   */
  function playAlert(seat = 0, remainingCount = 1) {
    const n = Number(remainingCount);
    if (n !== 1 && n !== 2) return null;
    playEffect('warning', { volume: 0.88 });
    return playVoice(seat, n === 1 ? 'alert/last1' : 'alert/last2');
  }

  /**
   * 压牌语音（大你 / 管上 / 压死）
   */
  function playBeat(seat = 0) {
    const gender = resolveSeatGender(seat);
    const chosen = pickVariant(`beat:${gender}`, BEAT_VOICES);
    return playVoice(seat, chosen);
  }

  /**
   * 出牌组合音效：特殊牌型特效音（顺子/连对/飞机/炸弹/王炸） + 牌型人声报牌 + 剩1~2张警报
   */
  function playCombo(seat = 0, comboOrCards = null, {
    isFollow = false,
    remainingCards = null,
    preferBeatVoice = false,
  } = {}) {
    const combo = Array.isArray(comboOrCards) ? detectCombo(comboOrCards) : comboOrCards;
    if (!combo) return null;

    if (combo.type === 'bomb' || combo.type === 'rocket') {
      playEffect('bomb', { volume: 0.92 });
    } else if (combo.type === 'airplane') {
      playEffect('plane', { volume: 0.9 });
    } else if (combo.type === 'straight' || combo.type === 'pair-chain') {
      playEffect('straight', { volume: 0.88 });
    }

    let voiceAudio = null;
    if (preferBeatVoice && isFollow && combo.type !== 'bomb' && combo.type !== 'rocket') {
      voiceAudio = playBeat(seat);
    } else {
      const voicePath = resolveComboVoicePath(combo);
      if (voicePath) {
        voiceAudio = playVoice(seat, voicePath);
      }
    }

    if (Number(seat) > 0 && (remainingCards === 1 || remainingCards === 2)) {
      schedule(() => {
        playAlert(seat, remainingCards);
      }, 360);
    }

    return voiceAudio;
  }

  function playTurn() {
    return null;
  }

  function playResult(won = true) {
    return playEffect(won ? 'win' : 'lose', { volume: 0.9 });
  }

  function playQuickMessage(seat = 0, msgKey = 'hello') {
    return playVoice(seat, `msgs/${msgKey}`);
  }

  return {
    playEffect,
    playVoice,
    playCallout,
    playCombo,
    playBeat,
    playAlert,
    playTurn,
    playResult,
    playQuickMessage,
    stopAll,
    resolveSeatGender,
    clearHistory() {
      history.length = 0;
    },
    diagnostics: () => ({
      muted: isMuted(),
      sfxScale: getVolumeScale('sfx'),
      voiceScale: getVolumeScale('voice'),
      seatGenders: [0, 1, 2].map((s) => resolveSeatGender(s)),
      activeCount: activeAudios.size,
      history: history.slice(),
    }),
  };
}
