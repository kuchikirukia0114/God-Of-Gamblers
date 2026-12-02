/**
 * sound-helper.js —— 设置系统通用音效桥接工具
 *
 * 【模块职责】
 * 1. 为设置弹窗及 7 大板块提供统一的语义音效播放函数 `playSettingsSfx(id)`。
 * 2. 若主工程已注入 `audio` 实例（如扑克牌桌的 `createAudio()`），优先调用主工程音频池。
 * 3. 若处于独立页面或麻将舞台，则自动回退到 `./assets/sound/ui/`（兼容 `../assets/sound/ui/`）
 *    并自动读取 `Casino2d.settings.generalSettings.sfxVolume` 缩放音量。
 */

const SOUND_FILES = {
  'nav.switch': { file: 'ui/ui_lockpicking_unlock.wav', vol: 0.75 },
  'nav.sound': { file: 'ui/ui_pipboy_tab.wav', vol: 0.7 },
  'nav.settings': { file: 'ui/drs_rivetcity_small_01_open.wav', vol: 0.75 },
  'chat.send': { file: 'ui/mechanical-hover.mp3', vol: 0.8 },
};

let externalAudio = null;

/**
 * 绑定外部主工程音频实例（可选）
 * @param {object|null} audioInstance 主工程 createAudio() 返回的实例
 */
export function bindSettingsAudio(audioInstance) {
  externalAudio = audioInstance || null;
}

/**
 * 播放设置面板交互音效
 * @param {'nav.switch'|'nav.sound'|'nav.settings'|'chat.send'} id 语义音效 ID
 */
export function playSettingsSfx(id = 'chat.send') {
  const sfxPct = Number(window.Casino2dSettings?.store?.get?.()?.generalSettings?.sfxVolume ?? 75);
  const scale = Math.max(0, Math.min(1, sfxPct / 100));
  if (scale <= 0) return;

  if (externalAudio && typeof externalAudio.play === 'function') {
    if (externalAudio.muted) return;
    externalAudio.unlock?.();
    externalAudio.setVolume?.(scale);
    externalAudio.play(id);
    return;
  }

  const cfg = SOUND_FILES[id] || SOUND_FILES['chat.send'];
  const bases = ['./assets/sound/', '../assets/sound/'];
  let idx = 0;

  const tryPlay = () => {
    if (idx >= bases.length) return;
    const url = `${bases[idx]}${cfg.file}`;
    idx += 1;
    try {
      const node = new Audio(url);
      node.volume = Math.max(0, Math.min(1, cfg.vol * scale));
      node.playbackRate = 0.96 + Math.random() * 0.08;
      node.addEventListener('error', tryPlay, { once: true });
      node.play().catch(() => {});
    } catch {
      tryPlay();
    }
  };

  tryPlay();
}
