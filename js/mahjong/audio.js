/** 麻将专用音频：资源路径只在清单，不在规则/HUD里。缺音频不阻塞对局。 */
import { PARTICIPANTS } from './config.js';
export function createAudio() {
  const manifestUrl = new URL('../../assets/mahjong/audio/manifest.json', import.meta.url);
  const characterBaseUrl = new URL('../../assets/mahjong/audio/', import.meta.url);
  const ready = fetch(manifestUrl)
    .then((r) => {
      if (!r.ok) throw new Error('音频清单加载失败');
      return r.json();
    })
    .catch((error) => {
      console.warn(error.message);
      return null;
    });
  const cache = new Map(),
    playing = new Set();
  const volume = { sfx: 0.55, voice: 0.8 };
  /*
   * 静音只把输出增益拉到 0，不改 volume 里的用户设定，
   * 所以取消静音后能直接回到设置页滑块的音量。
   */
  let muted = false;
  let context = null,
    gains = null,
    disposed = false,
    epoch = 0,
    voice = null,
    lastEvent = 0,
    voiceSerial = 0;
  function applyGain(channel) {
    if (gains) gains[channel].gain.value = muted ? 0 : volume[channel];
  }
  function unlock() {
    if (disposed) return;
    if (!context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      context = new AudioContext();
      gains = { sfx: context.createGain(), voice: context.createGain() };
      for (const channel of ['sfx', 'voice']) {
        applyGain(channel);
        gains[channel].connect(context.destination);
      }
    }
    context.resume().catch(() => {});
  }
  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function loadBuffer(relative) {
    const url = resourceUrl(relative);
    if (!cache.has(url))
      cache.set(
        url,
        fetch(url)
          .then((r) => {
            if (!r.ok) throw new Error(relative);
            return r.arrayBuffer();
          })
          .then((b) => context.decodeAudioData(b)),
      );
    return cache.get(url);
  }
  function resourceUrl(relative) {
    if (/^https?:\/\//i.test(relative)) return relative;
    if (relative.startsWith('../characters/')) return new URL(relative, characterBaseUrl).href;
    return new URL(relative, manifestUrl).href;
  }
  function resolveVoiceAction(voiceConfig, manifest, type) {
    if (typeof voiceConfig === 'string') return manifest.voices[voiceConfig]?.actions?.[type];
    if (voiceConfig?.kind === 'character') {
      const rel = voiceConfig.actions?.[type];
      return rel ? `${voiceConfig.root ?? '../characters/'}${rel}` : null;
    }
    return null;
  }
  function resolveSettlementVoice(voiceConfig, name, han = 0) {
    if (typeof voiceConfig === 'string') {
      const legacy = legacySettlementFile(name, han);
      return legacy ? `voices/${voiceConfig}/fan/${legacy}` : null;
    }
    if (voiceConfig?.kind !== 'character') return null;
    const hit = characterSettlementFile(name, han);
    if (!hit) return null;
    const dir = hit.gameEnd
      ? voiceConfig.gameEndDir ?? 'voice/gameend'
      : voiceConfig.yakuDir ?? 'voice/yaku';
    return `${voiceConfig.root ?? '../characters/'}${dir}/${hit.file}`;
  }
  /*
   * 结算大字（滿貫～六倍役滿、流局满贯）在 voice/gameend/，与逐役报番分开：
   * 同一句「役滿」在两处的语气不同，素材本身就是两条。
   * 文字来自 hud/settlement.js 的 rankLabel，用的是繁体，这里两种写法都收。
   */
  const GAME_END_VOICE = {
    滿貫: 'mangan', 満貫: 'mangan', 满贯: 'mangan',
    跳滿: 'haneman', 跳满: 'haneman',
    倍滿: 'baiman', 倍满: 'baiman',
    三倍滿: 'sanbaiman', 三倍满: 'sanbaiman',
    役滿: 'yakuman', 役满: 'yakuman',
    累計役滿: 'counted-yakuman', 累计役满: 'counted-yakuman',
    兩倍役滿: 'double-yakuman', 两倍役满: 'double-yakuman',
    三倍役滿: 'triple-yakuman', 三倍役满: 'triple-yakuman',
    四倍役滿: 'quadruple-yakuman', 四倍役满: 'quadruple-yakuman',
    五倍役滿: 'quintuple-yakuman', 五倍役满: 'quintuple-yakuman',
    六倍役滿: 'sextuple-yakuman', 六倍役满: 'sextuple-yakuman',
  };
  /*
   * 逐役报番：键是 hud/dom.js yakuLabel() 输出的简体名，值是 voice/yaku/ 下的文件名。
   * 每一条都对应角色包里真实存在的一句完整报番，不再拼词。
   */
  const YAKU_VOICE = {
    立直: 'riichi', 两立直: 'double-riichi',
    一发: 'ippatsu', 平和: 'pinfu', 断幺九: 'all-simples',
    门前清自摸和: 'tsumo',
    一杯口: 'pure-double-sequence', 二杯口: 'twice-pure-double-sequence',
    岭上开花: 'after-a-kan', 抢杠: 'robbing-a-kan',
    海底摸月: 'under-the-sea', 河底捞鱼: 'under-the-river',
    三色同顺: 'mixed-triple-sequence', 三色同刻: 'triple-triplets',
    一气通贯: 'pure-straight',
    混全带幺九: 'half-outside-hand', 纯全带幺九: 'fully-outside-hand',
    七对子: 'seven-pairs', 对对和: 'all-triplets',
    三暗刻: 'three-concealed-triplets', 三杠子: 'three-quads', 四杠子: 'four-quads',
    混老头: 'all-terminals-and-honors', 小三元: 'little-three-dragons',
    混一色: 'half-flush', 清一色: 'full-flush',
    天和: 'blessing-of-heaven', 地和: 'blessing-of-earth',
    国士无双: 'thirteen-orphans', 国士无双十三面听: 'thirteen-wait-thirteen-orphans',
    四暗刻: 'four-concealed-triplets', 四暗刻单骑: 'single-wait-four-concealed-triplets',
    大三元: 'big-three-dragons', 小四喜: 'four-little-winds', 大四喜: 'four-big-winds',
    绿一色: 'all-green', 清老头: 'all-terminals', 字一色: 'all-honors',
    九莲宝灯: 'nine-gates', 纯正九莲宝灯: 'true-nine-gates',
    流局满贯: 'mangan-at-draw',
  };
  // 三元牌按具体牌报（白/发/中），不是笼统的「役牌」。
  const HONOR_VOICE = { 东: 'east', 南: 'south', 西: 'west', 北: 'north', 白: 'white', 发: 'green', 中: 'red' };
  function characterSettlementFile(name, han = 0) {
    const end = GAME_END_VOICE[name];
    if (end) return { file: `${end}.mp3`, gameEnd: true };
    /*
     * 宝牌按枚数选句：1 枚是 dora，2~12 枚是 dora-N，超过 12 枚用 lots-of-dora。
     * 赤宝牌与里宝牌角色包没有独立句子，复用同一组——这是有意近似，不是漏写。
     */
    if (['宝牌', '赤宝牌', '里宝牌'].includes(name)) {
      const count = Math.max(1, Number(han) || 1);
      if (count > 12) return { file: 'lots-of-dora.mp3', gameEnd: false };
      return { file: count === 1 ? 'dora.mp3' : `dora-${count}.mp3`, gameEnd: false };
    }
    /*
     * 场风与自风重合（连风）时规则库仍分两条输出，这里都播单张风牌。
     * 素材虽有 east-repeat 等连风句，但没有可靠信号判断，猜错会报错役。
     */
    const honor = name.match(/(?:役牌|场风|自风)\s*([东南西北白发中])/);
    if (honor) return { file: `${HONOR_VOICE[honor[1]]}.mp3`, gameEnd: false };
    const yaku = YAKU_VOICE[name];
    return yaku ? { file: `${yaku}.mp3`, gameEnd: false } : null;
  }

  function legacySettlementFile(name, han = 0) {
    const FAN = {
      立直: 'fan_liqi.mp3', 双立直: 'fan_dliqi.mp3', 两立直: 'fan_dliqi.mp3', 一发: 'fan_yifa.mp3', 门前清自摸和: 'fan_zimo.mp3', 自摸: 'fan_zimo.mp3',
      平和: 'fan_pinghu.mp3', 断幺九: 'fan_duanyao.mp3', 断幺: 'fan_duanyao.mp3', 一杯口: 'fan_yibeikou.mp3', 二杯口: 'fan_erbeikou.mp3',
      岭上开花: 'fan_lingshang.mp3', 抢杠: 'fan_qianggang.mp3', 海底摸月: 'fan_haidi.mp3', 河底捞鱼: 'fan_hedi.mp3',
      三色同顺: 'fan_sansetongshun.mp3', 三色同刻: 'fan_sansetongke.mp3', 一气通贯: 'fan_yiqitongguan.mp3',
      混全带幺九: 'fan_hunquandaiyaojiu.mp3', 纯全带幺九: 'fan_chunquandaiyaojiu.mp3',
      七对子: 'fan_qiduizi.mp3', 对对和: 'fan_duiduihu.mp3', 三暗刻: 'fan_sananke.mp3', 三杠子: 'fan_sangangzi.mp3',
      混老头: 'fan_hunlaotou.mp3', 小三元: 'fan_xiaosanyuan.mp3', 混一色: 'fan_hunyise.mp3', 清一色: 'fan_qingyise.mp3',
      天和: 'fan_tianhu.mp3', 地和: 'fan_dihu.mp3', 国士无双: 'fan_guoshiwushuang.mp3', 国士无双十三面: 'fan_guoshishisanmian.mp3', 国士无双十三面听: 'fan_guoshishisanmian.mp3',
      四暗刻: 'fan_sianke.mp3', 四暗刻单骑: 'fan_siankedanqi.mp3', 大三元: 'fan_dasanyuan.mp3', 字一色: 'fan_ziyise.mp3',
      绿一色: 'fan_lvyise.mp3', 清老头: 'fan_qinglaotou.mp3', 九莲宝灯: 'fan_jiulianbaodeng.mp3', 纯正九莲宝灯: 'fan_chunzhengjiulianbaodeng.mp3',
      四杠子: 'fan_sigangzi.mp3', 小四喜: 'fan_xiaosixi.mp3', 大四喜: 'fan_dasixi.mp3',
      东: 'fan_dong.mp3', 南: 'fan_nan.mp3', 西: 'fan_xi.mp3', 北: 'fan_bei.mp3', 白: 'fan_bai.mp3', 发: 'fan_fa.mp3', 中: 'fan_zhong.mp3',
      连东: 'fan_doubledong.mp3', 连南: 'fan_doublenan.mp3', 连西: 'fan_doublexi.mp3', 连北: 'fan_doublebei.mp3',
      流局满贯: 'fan_liujumanguan.mp3', 累计役满: 'gameend_leijiyiman.mp3',
      满贯: 'gameend_manguan.mp3', 跳满: 'gameend_tiaoman.mp3', 倍满: 'gameend_beiman.mp3', 三倍满: 'gameend_sanbeiman.mp3', 役满: 'gameend_yiman1.mp3',
      滿貫: 'gameend_manguan.mp3', 跳滿: 'gameend_tiaoman.mp3', 倍滿: 'gameend_beiman.mp3', 三倍滿: 'gameend_sanbeiman.mp3', 役滿: 'gameend_yiman1.mp3',
    };
    const dora = ['宝牌', '赤宝牌', '里宝牌'].includes(name) ? `fan_dora${Math.max(1, Math.min(13, Number(han) || 1))}.mp3` : null;
    const wind = name.match(/(?:役牌|场风|自风)\s*([东南西北白发中])/);
    return wind ? ({ 东: 'fan_dong.mp3', 南: 'fan_nan.mp3', 西: 'fan_xi.mp3', 北: 'fan_bei.mp3', 白: 'fan_bai.mp3', 发: 'fan_fa.mp3', 中: 'fan_zhong.mp3' }[wind[1]]) : (dora ?? FAN[name]);
  }
  async function play(relative, channel, token, serial = 0, gainScale = 1) {
    if (!relative || !context || disposed || !volume[channel] || muted) return;
    try {
      const buffer = await loadBuffer(relative);
      if (!disposed && token === epoch && context.state === 'suspended') {
        await context.resume().catch(() => {});
      }
      if (
        disposed ||
        token !== epoch ||
        (channel === 'voice' && serial !== voiceSerial)
      )
        return;
      if (channel === 'voice') {
        try {
          voice?.stop();
        } catch {}
      }
      const node = context.createBufferSource();
      node.buffer = buffer;
      if (gainScale !== 1) {
        const localGain = context.createGain();
        localGain.gain.value = Math.max(0, gainScale);
        node.connect(localGain);
        localGain.connect(gains[channel]);
      } else {
        node.connect(gains[channel]);
      }
      playing.add(node);
      node.onended = () => {
        playing.delete(node);
        node.disconnect();
        if (voice === node) voice = null;
      };
      if (channel === 'voice') voice = node;
      node.start();
    } catch (error) {
      cache.delete(resourceUrl(relative));
      if (!disposed) console.warn('麻将音频跳过：', error.message);
    }
  }
  async function playAndWait(relative, channel = 'voice') {
    if (!relative || !context || disposed || !volume[channel] || muted) return wait(450);
    const token = epoch;
    const serial = channel === 'voice' ? ++voiceSerial : 0;
    try {
      const buffer = await loadBuffer(relative);
      if (!disposed && token === epoch && context.state === 'suspended') {
        await context.resume().catch(() => {});
      }
      if (disposed || token !== epoch) return wait(450);
      if (channel === 'voice' && serial !== voiceSerial) return wait(450);
      if (channel === 'voice') {
        try { voice?.stop(); } catch {}
      }
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(gains[channel]);
      playing.add(node);
      const done = new Promise((resolve) => {
        let resolved = false;
        const finish = () => {
          if (resolved) return;
          resolved = true;
          playing.delete(node);
          try { node.disconnect(); } catch {}
          if (voice === node) voice = null;
          resolve();
        };
        node.onended = finish;
        setTimeout(finish, Math.max(300, buffer.duration * 1000 + 120));
      });
      if (channel === 'voice') voice = node;
      node.start();
      await done;
    } catch (error) {
      cache.delete(resourceUrl(relative));
      if (!disposed) console.warn('麻将报番语音跳过：', error.message);
      await wait(450);
    }
  }
  return {
    getDiagnostics: () => ({
      state: context?.state ?? 'not-created',
      cached: cache.size,
      active: playing.size,
      lastEvent,
    }),
    unlock,
    setVolume(channel, value) {
      if (!(channel in volume)) return;
      volume[channel] = Math.max(0, Math.min(1, value));
      applyGain(channel);
    },
    /** 顶栏音效按钮：只切输出，不动用户音量 */
    isMuted: () => muted,
    setMuted(value) {
      muted = Boolean(value);
      applyGain('sfx');
      applyGain('voice');
    },
    consume(events) {
      for (const event of events) {
        if (event.id <= lastEvent) continue;
        lastEvent = event.id;
        const token = epoch;
        ready.then((manifest) => {
          if (!manifest || disposed || token !== epoch) return;
          const key =
            event.type === 'start'
              ? 'tile-shuffle'
              : event.type === 'dora'
                ? 'dora-open'
                : ['riichi', 'double-riichi'].includes(event.type)
                  ? 'stick-place'
                  : ['chi', 'pon'].includes(event.type)
                    ? 'call-meld'
                    : event.type === 'kan'
                      ? 'kan-action'
                      : null;
          const choices = manifest.sfx[key]?.files;
          if (choices) play(choices[event.id % choices.length], 'sfx', token);
          const voiceConfig = PARTICIPANTS[event.player]?.voice;
          const file = resolveVoiceAction(voiceConfig, manifest, event.type);
          if (file) voiceSerial = event.id;
          play(file, 'voice', token, event.id);
        });
      }
    },
    playActionVoice(type, player = 0) {
      const token = epoch;
      ready.then((manifest) => {
        if (!manifest || disposed || token !== epoch) return;
        const voiceConfig = PARTICIPANTS[player]?.voice;
        const file = resolveVoiceAction(voiceConfig, manifest, type);
        if (!file) return;
        const serial = ++voiceSerial;
        play(file, 'voice', token, serial);
      });
    },
    /** 由3D动画的真实关键帧触发音效，例如自摸牌实际触桌的那一帧。 */
    playSfx(key, salt = 0) {
      const token = epoch;
      ready.then((manifest) => {
        if (!manifest || disposed || token !== epoch) return;
        const entry = manifest.sfx[key];
        const choices = entry?.files;
        if (!choices?.length) return;
        play(choices[Math.abs(Number(salt) || 0) % choices.length], 'sfx', token, 0, entry.volume ?? 1);
      });
    },
    playSettlementFan(name, pack = 'voice_sigonghuiye', han = 0) {
      return playAndWait(resolveSettlementVoice(pack, name, han), 'voice');
    },
    reset() {
      epoch++;
      lastEvent = 0;
      voiceSerial = 0;
      for (const node of playing) {
        try {
          node.stop();
        } catch {}
      }
      playing.clear();
      voice = null;
    },
    dispose() {
      this.reset();
      disposed = true;
      cache.clear();
      context?.close().catch(() => {});
    },
  };
}
