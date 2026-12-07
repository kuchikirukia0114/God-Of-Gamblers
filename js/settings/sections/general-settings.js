/**
 * general-settings.js —— 通用设置板块
 *
 * 【模块职责】
 * 1. 自动重试：开启/关闭 AI 请求失败自动重试、重试次数（0~10）与重试间隔（ms）。
 * 2. 美化：聊天字体（方正风雅宋 / 思源黑体 / 微软雅黑 / 宋体 / 楷体）与字号（12~22px），
 *    实时作用于右下角 `.table-chat` 气泡。
 * 3. 音量：音效（0~100%）与语音（0~100%）滑块，实时联动扑克与麻将音频音量。
 * 4. 玩家信息：玩家名称与玩家简介（实时联动信息块 `<user_profile>`）。
 * 5. 场景：按当前页面所属玩法显示——麻将页只显示「麻将场景」，UNO 页只显示「UNO 场景」，
 *    其余玩法两者都隐藏。麻将场景修改后实时写入 `localStorage['mahjong-look-v6']` 并驱动 3D 舞台。
 */

import { settingsStore } from '../settings-store.js';
import { showSaveFeedback } from '../save-feedback.mjs';
import { getUnoPreferences, saveUnoPreferences, UNO_DEFAULTS } from '../../uno/preferences.js';
import { createUnoAudio } from '../../uno/audio.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';
import { DOUDIZHU_FACES, DOUDIZHU_BACKS, resolveDoudizhuCardSkin } from '../../core/atlas.js';

const unoSettingsAudio = createUnoAudio();

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const FONT_OPTIONS = [
  { id: 'zhu', name: '方正风雅宋（默认）', css: '"FZFW Zhu", "Source Han Sans SC Backup", sans-serif' },
  { id: 'sans', name: '思源黑体', css: '"Source Han Sans SC Backup", "Microsoft YaHei", sans-serif' },
  { id: 'yahei', name: '微软雅黑', css: '"Microsoft YaHei", sans-serif' },
  { id: 'song', name: '宋体', css: '"SimSun", "NSimSun", serif' },
  { id: 'kai', name: '楷体', css: '"KaiTi", "STKaiti", serif' },
];

const WOOD_OPTIONS = [
  { id: 'wood-008', name: '深胡桃木 (wood-008)' },
  { id: 'wood-026', name: '暖棕原木 (wood-026)' },
];

const VIEW_OPTIONS = [
  { id: 'table', name: '对局（固定）' },
  { id: 'overhead', name: '俯视 · 自由' },
  { id: 'corner', name: '斜侧 · 自由' },
  { id: 'room', name: '房间全景 · 自由' },
];

const LIGHT_OPTIONS = [
  { id: 'day', name: '白天 · 障子天光' },
  { id: 'night', name: '夜晚 · 室内点灯' },
];

const SKY_OPTIONS = [
  { id: 'ninomaru-teien', name: '二の丸庭园 · 屋外天光' },
  { id: 'off', name: '关闭（仅室内反射）' },
];

const OPTION_MAP = {
  unoScene: [{ id: 'stranger-props', name: '怪奇物语·陈设版' }, { id: 'private', name: '小包间' }],
  unoTheme: [{ id: 'classic', name: '经典矢量' }, { id: 'modern', name: '现代 PNG' }],
  unoQuality: [{ id: 'low', name: '流畅' }, { id: 'balanced', name: '均衡' }, { id: 'high', name: '清晰' }],
  doudizhuFace: DOUDIZHU_FACES.map((f) => ({ id: f.id, name: f.name })),
  chatFont: FONT_OPTIONS,
  wood: WOOD_OPTIONS,
  view: VIEW_OPTIONS,
  lightMode: LIGHT_OPTIONS,
  sky: SKY_OPTIONS,
};

const state = {
  scrollTop: 0,
  portal: null,
  openBtn: null,
  cleanup: null,
  pendingUnoMode: null,
  pendingUnoScene: null,
  lastDzBackByFace: {
    classic: 'red',
    vintage: 'vintage-blue-small',
  },
};

function labelOf(list, id) {
  return (list || []).find((o) => o.id === id)?.name || (list?.[0]?.name || '');
}

function applyLiveAppearanceAndAudio(data) {
  const g = data?.generalSettings || {};
  const fontObj = FONT_OPTIONS.find((f) => f.id === g.chatFont) || FONT_OPTIONS[0];
  const sizePx = Math.max(12, Math.min(22, Number(g.chatFontSize) || 15));
  const chatEl = document.querySelector('.table-chat');
  if (chatEl) {
    chatEl.style.setProperty('--chat-bubble-font', fontObj.css);
    chatEl.style.setProperty('--chat-bubble-size', `${sizePx}px`);
    chatEl.querySelectorAll('.chat-item__bubble').forEach((b) => {
      b.style.fontFamily = fontObj.css;
      b.style.fontSize = `${sizePx}px`;
    });
  }
  const sfxScale = Math.max(0, Math.min(1, (Number(g.sfxVolume) ?? 75) / 100));
  const voiceScale = Math.max(0, Math.min(1, (Number(g.voiceVolume) ?? 80) / 100));
  if (window.__casinoAudio && typeof window.__casinoAudio.setVolume === 'function') {
    window.__casinoAudio.setVolume(sfxScale);
  }
  if (window.__mahjongAudio && typeof window.__mahjongAudio.setVolume === 'function') {
    window.__mahjongAudio.setVolume('sfx', sfxScale);
    window.__mahjongAudio.setVolume('voice', voiceScale);
  }
}

/**
 * 当前页面属于哪个玩法。
 *
 * UNO 走独立页面 uno.html，其余玩法由 index.html 的 ?game= 分流。
 * 通用设置里的场景段只显示当前玩法的，避免在 21 点页面上调麻将灯。
 */
function currentGameId() {
  try {
    const path = decodeURIComponent(location.pathname || '').replace(/\\/g, '/').toLowerCase();
    if (/(^|\/)uno\.html$/.test(path)) return 'uno';
    if (/(^|\/)doudizhu\.html$/.test(path)) return 'doudizhu';
    const game = new URLSearchParams(location.search).get('game');
    if (['blackjack', 'holdem', 'mahjong', 'uno', 'doudizhu'].includes(String(game))) return String(game);
  } catch {}
  return 'blackjack';
}

function renderSelectButton(key, currentVal) {
  const list = OPTION_MAP[key] || [];
  return `
    <button class="cs-select-btn" type="button" data-general-select="${esc(key)}" data-value="${esc(currentVal)}" aria-expanded="false">
      <span data-select-label>${esc(labelOf(list, currentVal))}</span>
      <span class="cs-select-btn__arrow">▼</span>
    </button>
  `;
}

function renderPage(data) {
  const g = data.generalSettings || {};
  const look = g.mahjongLook || {};
  const dzSkin = resolveDoudizhuCardSkin(g.doudizhuLook);
  state.lastDzBackByFace[dzSkin.face] = dzSkin.back;
  const dzBacks = DOUDIZHU_BACKS.filter((b) => b.face === dzSkin.face);
  const uno = getUnoPreferences();
  const unoMode = state.pendingUnoMode ?? uno.mode;
  const game = currentGameId();
  const isPokerGame = ['doudizhu', 'holdem', 'blackjack'].includes(game);
  const pokerSectionTitle = game === 'holdem' ? '德州扑克' : game === 'blackjack' ? '21点' : '斗地主';
  const profile = data.userProfile || { name: '玩家', bio: '' };
  return `
    <div class="cs-page" data-general-page>
      <div class="cs-scroll" data-general-scroll>
        <!-- 1. 自动重试 -->
        <section class="cs-section" aria-label="自动重试">
          <div class="cs-section__head">
            <div class="cs-section__title-group">
              <h3 class="cs-section__title">自动重试</h3>
            </div>
            <label class="cs-switch" aria-label="自动重试开关">
              <input class="cs-switch__input" type="checkbox" data-general-retry-enabled ${g.retryEnabled !== false ? 'checked' : ''}>
              <span class="cs-switch__track"><span class="cs-switch__thumb"></span></span>
            </label>
          </div>
          <div class="cs-fields">
            <label class="cs-field">
              <span class="cs-field__label"><span>重试次数</span></span>
              <input class="cs-input" type="number" min="0" max="10" step="1" data-general-retry-count value="${esc(g.retryCount ?? 2)}">
            </label>
            <label class="cs-field">
              <span class="cs-field__label"><span>重试间隔 (ms)</span></span>
              <input class="cs-input" type="number" min="0" max="60000" step="100" data-general-retry-interval value="${esc(g.retryIntervalMs ?? 1000)}">
            </label>
          </div>
        </section>

        <!-- 2. 美化（字体与字号选择） -->
        <section class="cs-section" aria-label="美化">
          <div class="cs-section__head">
            <div class="cs-section__title-group">
              <h3 class="cs-section__title">美化</h3>
            </div>
          </div>
          <div class="cs-fields">
            <div class="cs-field">
              <span class="cs-field__label"><span>聊天字体</span></span>
              ${renderSelectButton('chatFont', g.chatFont || 'zhu')}
            </div>
            <label class="cs-field">
              <span class="cs-field__label"><span>聊天字号 (px)</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="12" max="22" step="1" value="${esc(g.chatFontSize ?? 15)}" data-general-range="chatFontSize">
                <span class="cs-slider-val" data-general-range-val="chatFontSize">${esc(g.chatFontSize ?? 15)}px</span>
              </div>
            </label>
          </div>
        </section>

        <!-- 3. 音量（音效与语音） -->
        <section class="cs-section" aria-label="音量">
          <div class="cs-section__head">
            <div class="cs-section__title-group">
              <h3 class="cs-section__title">音量</h3>
            </div>
          </div>
          <div class="cs-fields">
            <label class="cs-field">
              <span class="cs-field__label"><span>音效</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="0" max="100" step="1" value="${esc(g.sfxVolume ?? 75)}" data-general-range="sfxVolume">
                <span class="cs-slider-val" data-general-range-val="sfxVolume">${esc(g.sfxVolume ?? 75)}%</span>
              </div>
            </label>
            <label class="cs-field">
              <span class="cs-field__label"><span>语音</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="0" max="100" step="1" value="${esc(g.voiceVolume ?? 80)}" data-general-range="voiceVolume">
                <span class="cs-slider-val" data-general-range-val="voiceVolume">${esc(g.voiceVolume ?? 80)}%</span>
              </div>
            </label>
          </div>
        </section>

        <!-- 4. 玩家信息 -->
        <section class="cs-section" aria-label="玩家信息">
          <div class="cs-section__head">
            <div class="cs-section__title-group">
              <h3 class="cs-section__title">玩家信息</h3>
            </div>
          </div>
          <div class="cs-fields">
            <label class="cs-field cs-field--full">
              <span class="cs-field__label"><span>玩家名称</span></span>
              <input class="cs-input" type="text" maxlength="24" data-general-user-name placeholder="玩家" value="${esc(profile.name || '')}">
            </label>
            <label class="cs-field cs-field--full">
              <span class="cs-field__label"><span>玩家简介</span></span>
              <textarea class="cs-textarea" rows="3" data-general-user-bio placeholder="输入玩家人设与牌风简介…">${esc(profile.bio || '')}</textarea>
            </label>
          </div>
        </section>

        <!-- 5. 麻将场景（只在麻将页显示） -->
        <section class="cs-section" aria-label="麻将场景" data-mahjong-scene ${game === 'mahjong' ? '' : 'hidden'}>
          <div class="cs-section__head">
            <div class="cs-section__title-group">
              <h3 class="cs-section__title">麻将场景</h3>
            </div>
          </div>
          <div class="cs-fields">
            <div class="cs-field">
              <span class="cs-field__label"><span>桌子木材</span></span>
              ${renderSelectButton('wood', look.wood || 'wood-008')}
            </div>
            <div class="cs-field">
              <span class="cs-field__label"><span>镜头</span></span>
              ${renderSelectButton('view', look.view || 'table')}
            </div>
            <div class="cs-field">
              <span class="cs-field__label"><span>照明</span></span>
              ${renderSelectButton('lightMode', look.lightMode || 'day')}
            </div>
            <div class="cs-field">
              <span class="cs-field__label"><span>屋外天空</span></span>
              ${renderSelectButton('sky', look.sky || 'ninomaru-teien')}
            </div>
            <label class="cs-field">
              <span class="cs-field__label"><span>亮度</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="0.4" max="2" step="0.05" value="${esc(look.brightness ?? 1)}" data-general-range="brightness">
                <span class="cs-slider-val" data-general-range-val="brightness">${Number(look.brightness ?? 1).toFixed(2)}</span>
              </div>
            </label>
            <label class="cs-field">
              <span class="cs-field__label"><span>环境光</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="0" max="1.2" step="0.01" value="${esc(look.envIntensity ?? 0.65)}" data-general-range="envIntensity">
                <span class="cs-slider-val" data-general-range-val="envIntensity">${Number(look.envIntensity ?? 0.65).toFixed(2)}</span>
              </div>
            </label>
            <label class="cs-field cs-field--full">
              <span class="cs-field__label"><span>天空方位</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="0" max="360" step="5" value="${esc(look.skyRotation ?? 0)}" data-general-range="skyRotation">
                <span class="cs-slider-val" data-general-range-val="skyRotation">${esc(look.skyRotation ?? 0)}°</span>
              </div>
            </label>
          </div>
        </section>
        <section class="cs-section" aria-label="UNO 场景" data-uno-scene ${game === 'uno' ? '' : 'hidden'}>
          <div class="cs-section__head">
            <div class="cs-section__title-group"><h3 class="cs-section__title">UNO 场景</h3></div>
            <button id="mercy-toggle" type="button" class="jelly-btn jelly-btn--mode jelly-mercy ${unoMode === 'nomercy' ? '' : 'is-off'} jelly-no-gloss" data-uno-mode-toggle data-uno-mode-value="${unoMode}" title="${unoMode === 'nomercy' ? '当前：No Mercy（点击切换 Standard，保存后应用）' : '当前：Standard（点击切换 No Mercy，保存后应用）'}" aria-pressed="${unoMode === 'nomercy' ? 'true' : 'false'}">
              <span class="jelly-cap">
                <span id="mercy-label" class="jelly-label" data-uno-mode-label>${unoMode === 'nomercy' ? 'NO MERCY' : 'STANDARD'}</span>
              </span>
            </button>
          </div>
          <div class="cs-fields">
            <div class="cs-field cs-field--full"><span class="cs-field__label"><span>房间（保存后切换，并重新开局）</span></span>
              ${renderSelectButton('unoScene', state.pendingUnoScene ?? uno.scene)}
            </div>
            <div class="cs-field"><span class="cs-field__label"><span>牌面</span></span>
              ${renderSelectButton('unoTheme', uno.theme)}
            </div>
            <div class="cs-field"><span class="cs-field__label"><span>画质</span></span>
              ${renderSelectButton('unoQuality', uno.quality)}
            </div>
            <label class="cs-field"><span class="cs-field__label"><span>亮度</span></span>
              <div class="cs-slider-wrap">
                <input class="cs-slider" type="range" min="0.25" max="1" step="0.01" value="${uno.exposure}" data-uno-exposure>
                <span class="cs-slider-val" data-uno-exposure-value>${uno.exposure.toFixed(2)}</span>
              </div>
            </label>
          </div>
        </section>
        <section class="cs-section" aria-label="${esc(pokerSectionTitle)}" data-doudizhu-scene data-poker-scene ${isPokerGame ? '' : 'hidden'}>
          <div class="cs-section__head">
            <div class="cs-section__title-group">
              <h3 class="cs-section__title">${esc(pokerSectionTitle)}</h3>
            </div>
          </div>
          <div class="cs-fields">
            <div class="cs-field cs-field--full">
              <span class="cs-field__label">
                <span>牌面</span>
              </span>
              <div class="cs-dz-card-grid cs-dz-card-grid--faces" role="radiogroup" aria-label="扑克牌面选择">
                ${DOUDIZHU_FACES.map((face) => {
                  const active = face.id === dzSkin.face;
                  return `
                    <button type="button" class="cs-dz-card-option ${active ? 'is-selected' : ''}" data-dz-face="${esc(face.id)}" role="radio" aria-checked="${active ? 'true' : 'false'}">
                      <span class="cs-dz-card-option__thumb">
                        <img src="${esc(face.previewUrl)}" alt="${esc(face.name)}牌面预览" draggable="false">
                      </span>
                      <span class="cs-dz-card-option__name">${esc(face.name)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
            <div class="cs-field cs-field--full">
              <span class="cs-field__label">
                <span>牌背</span>
              </span>
              <div class="cs-dz-card-grid cs-dz-card-grid--backs" role="radiogroup" aria-label="扑克牌背选择">
                ${dzBacks.map((back) => {
                  const active = back.id === dzSkin.back;
                  return `
                    <button type="button" class="cs-dz-card-option ${active ? 'is-selected' : ''}" data-dz-back="${esc(back.id)}" role="radio" aria-checked="${active ? 'true' : 'false'}">
                      <span class="cs-dz-card-option__thumb">
                        <img src="${esc(back.url)}" alt="${esc(back.name)}预览" draggable="false">
                      </span>
                      <span class="cs-dz-card-option__name">${esc(back.name)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="cs-actions">
        <button class="cs-btn cs-btn--danger" type="button" data-general-reset>恢复默认</button>
        <button class="cs-btn" type="button" data-general-save>保存</button>
      </div>
    </div>
  `;
}

function rememberScroll(host) {
  const sc = host?.querySelector('[data-general-scroll]');
  if (sc) state.scrollTop = sc.scrollTop || 0;
}

function restoreScroll(host) {
  const apply = () => {
    const sc = host?.querySelector('[data-general-scroll]');
    if (sc) sc.scrollTop = Number(state.scrollTop) || 0;
  };
  apply();
  requestAnimationFrame(apply);
}

function closePortal() {
  state.cleanup?.();
  state.cleanup = null;
  state.portal?.remove();
  state.portal = null;
  if (state.openBtn) {
    state.openBtn.setAttribute('aria-expanded', 'false');
    state.openBtn = null;
  }
}

function openSelectPortal(host, btn) {
  const key = btn.dataset.generalSelect;
  const options = OPTION_MAP[key] || [];
  const currentVal = btn.dataset.value;
  closePortal();

  const portal = document.createElement('div');
  portal.className = 'cs-dropdown-portal';
  portal.innerHTML = options.map((opt) => `
    <button class="cs-dropdown-option ${opt.id === currentVal ? 'is-selected' : ''}" type="button" data-general-opt="${esc(opt.id)}">${esc(opt.name)}</button>
  `).join('');

  const rect = btn.getBoundingClientRect();
  portal.style.left = `${rect.left}px`;
  portal.style.top = `${rect.bottom + 4}px`;
  portal.style.width = `${rect.width}px`;

  portal.addEventListener('click', (e) => {
    const optBtn = e.target.closest('[data-general-opt]');
    if (!optBtn) return;
    playSfx('nav.switch');
    const val = optBtn.dataset.generalOpt;
    rememberScroll(host);
    if (key === 'unoScene') {
      state.pendingUnoScene = val;
      btn.dataset.value = val;
      btn.querySelector('[data-select-label]').textContent = labelOf(options, val);
      closePortal();
      return;
    }
    if (key === 'unoTheme' || key === 'unoQuality') {
      saveUnoPreferences({ [key === 'unoTheme' ? 'theme' : 'quality']: val });
      btn.dataset.value = val;
      btn.querySelector('[data-select-label]').textContent = labelOf(options, val);
      closePortal();
      return;
    }
    exports.store.update((draft) => {
      if (key === 'chatFont') {
        draft.generalSettings.chatFont = val;
      } else if (key === 'doudizhuFace') {
        const faceObj = DOUDIZHU_FACES.find((f) => f.id === val) || DOUDIZHU_FACES[0];
        const nextBack = state.lastDzBackByFace[faceObj.id] || faceObj.defaultBack;
        draft.generalSettings.doudizhuLook = { face: faceObj.id, back: nextBack };
      } else {
        draft.generalSettings.mahjongLook[key] = val;
        if (key === 'lightMode') {
          draft.generalSettings.mahjongLook.envIntensity = val === 'night' ? 0.08 : 0.65;
        }
      }
    });
    applyLiveAppearanceAndAudio(exports.store.get());
    paint(host);
  });

  document.body.appendChild(portal);
  btn.setAttribute('aria-expanded', 'true');
  state.portal = portal;
  state.openBtn = btn;
  const onOutside = (e) => {
    if (portal.contains(e.target) || btn.contains(e.target)) return;
    closePortal();
  };
  document.addEventListener('pointerdown', onOutside, true);
  state.cleanup = () => document.removeEventListener('pointerdown', onOutside, true);
}

function collectAndSave(host) {
  const retryEnabled = Boolean(host.querySelector('[data-general-retry-enabled]')?.checked);
  const retryCount = Number(host.querySelector('[data-general-retry-count]')?.value ?? 2);
  const retryIntervalMs = Number(host.querySelector('[data-general-retry-interval]')?.value ?? 1000);
  const userName = String(host.querySelector('[data-general-user-name]')?.value ?? '').trim();
  const userBio = String(host.querySelector('[data-general-user-bio]')?.value ?? '');

  const saved = exports.store.update((draft) => {
    draft.generalSettings.retryEnabled = retryEnabled;
    draft.generalSettings.retryCount = retryCount;
    draft.generalSettings.retryIntervalMs = retryIntervalMs;
    draft.userProfile.name = userName || '玩家';
    draft.userProfile.bio = userBio;
  });
  applyLiveAppearanceAndAudio(exports.store.get());
  return saved;
}

function ensureUnoJellyFilters() {
  if (typeof document === 'undefined' || document.getElementById('uno-deboss')) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = `<svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true">
    <defs>
      <filter id="uno-deboss" x="-20%" y="-35%" width="140%" height="170%" color-interpolation-filters="sRGB">
        <feFlood flood-color="#ffffff" flood-opacity="1" result="whiteFlood"/>
        <feComposite in="whiteFlood" in2="SourceAlpha" operator="in" result="jellyWhite"/>
        <feFlood flood-color="#000000" flood-opacity="0.52" result="lipColor"/>
        <feComposite in="lipColor" in2="SourceAlpha" operator="in" result="lipMask"/>
        <feOffset in="lipMask" dx="0" dy="-1.1" result="lipOffset"/>
        <feOffset in="SourceAlpha" dx="0" dy="0.7" result="aoShift"/>
        <feGaussianBlur in="aoShift" stdDeviation="0.65" result="aoBlur"/>
        <feComposite in="SourceAlpha" in2="aoBlur" operator="out" result="aoMask"/>
        <feFlood flood-color="#001020" flood-opacity="0.36" result="aoDark"/>
        <feComposite in="aoDark" in2="aoMask" operator="in" result="aoShadow"/>
        <feOffset in="SourceAlpha" dx="0" dy="2.1" result="innerShift"/>
        <feGaussianBlur in="innerShift" stdDeviation="1.0" result="innerBlur"/>
        <feComposite in="SourceAlpha" in2="innerBlur" operator="out" result="innerMask"/>
        <feFlood flood-color="#000c18" flood-opacity="0.62" result="innerDark"/>
        <feComposite in="innerDark" in2="innerMask" operator="in" result="innerShadow"/>
        <feMerge>
          <feMergeNode in="lipOffset"/>
          <feMergeNode in="jellyWhite"/>
          <feMergeNode in="aoShadow"/>
          <feMergeNode in="innerShadow"/>
        </feMerge>
      </filter>
      <filter id="uno-deboss-color" x="-20%" y="-35%" width="140%" height="170%" color-interpolation-filters="sRGB">
        <feFlood flood-color="#000000" flood-opacity="0.52" result="lipColor"/>
        <feComposite in="lipColor" in2="SourceAlpha" operator="in" result="lipMask"/>
        <feOffset in="lipMask" dx="0" dy="-1.2" result="lipOffset"/>
        <feOffset in="SourceAlpha" dx="0" dy="0.8" result="aoShift"/>
        <feGaussianBlur in="aoShift" stdDeviation="0.7" result="aoBlur"/>
        <feComposite in="SourceAlpha" in2="aoBlur" operator="out" result="aoMask"/>
        <feFlood flood-color="#001020" flood-opacity="0.38" result="aoDark"/>
        <feComposite in="aoDark" in2="aoMask" operator="in" result="aoShadow"/>
        <feOffset in="SourceAlpha" dx="0" dy="2.3" result="innerShift"/>
        <feGaussianBlur in="innerShift" stdDeviation="1.05" result="innerBlur"/>
        <feComposite in="SourceAlpha" in2="innerBlur" operator="out" result="innerMask"/>
        <feFlood flood-color="#000c18" flood-opacity="0.64" result="innerDark"/>
        <feComposite in="innerDark" in2="innerMask" operator="in" result="innerShadow"/>
        <feMerge>
          <feMergeNode in="lipOffset"/>
          <feMergeNode in="SourceGraphic"/>
          <feMergeNode in="aoShadow"/>
          <feMergeNode in="innerShadow"/>
        </feMerge>
      </filter>
    </defs>
  </svg>`;
  const svg = wrap.firstElementChild;
  if (svg) document.body.appendChild(svg);
}

function syncUnoModeButton(host, mode = state.pendingUnoMode ?? getUnoPreferences().mode) {
  const btn = host?.querySelector('[data-uno-mode-toggle]');
  if (!btn) return;
  const on = mode === 'nomercy';
  btn.dataset.unoModeValue = on ? 'nomercy' : 'standard';
  btn.classList.toggle('is-off', !on);
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? '当前：No Mercy（点击切换 Standard，保存后应用）' : '当前：Standard（点击切换 No Mercy，保存后应用）';
  const label = btn.querySelector('[data-uno-mode-label]');
  if (label) label.textContent = on ? 'NO MERCY' : 'STANDARD';
}

function bindUnoModeJellyPress(host) {
  let pressTimer = 0;
  let bounceTimer = 0;
  host.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-uno-mode-toggle]');
    if (!btn || e.button !== 0 || btn.disabled) return;
    clearTimeout(pressTimer);
    clearTimeout(bounceTimer);
    btn.classList.remove('is-bouncing');
    btn.classList.add('is-pressed');
    const willBeMercy = (state.pendingUnoMode ?? getUnoPreferences().mode) !== 'nomercy';
    unoSettingsAudio.buttonDown(willBeMercy ? 'mercy-on' : 'mercy-off');
    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      pressTimer = setTimeout(() => {
        btn.classList.remove('is-pressed');
        btn.classList.add('is-bouncing');
        unoSettingsAudio.buttonUp(willBeMercy ? 'mercy-on' : 'mercy-off');
        bounceTimer = setTimeout(() => btn.classList.remove('is-bouncing'), 260);
      }, 95);
    };
    window.addEventListener('pointerup', release, { once: true });
    window.addEventListener('pointercancel', release, { once: true });
  });
}

function paint(host) {
  if (!host) return;
  ensureUnoJellyFilters();
  closePortal();
  const data = exports.store.get();
  host.innerHTML = renderPage(data);
  restoreScroll(host);
  applyLiveAppearanceAndAudio(data);
}

exports.generalSection = {
  render() {
    return `<div data-general-host style="width:100%;height:100%;min-width:0;min-height:0"></div>`;
  },
  refresh(modal) {
    const host = modal?.querySelector?.('[data-general-host]');
    state.pendingUnoMode = getUnoPreferences().mode;
    state.pendingUnoScene = getUnoPreferences().scene;
    closePortal();
    paint(host);
  },
  bind(modal) {
    const host = modal.querySelector('[data-general-host]');
    if (!host) return;
    state.pendingUnoMode = getUnoPreferences().mode;
    state.pendingUnoScene = getUnoPreferences().scene;
    paint(host);
    bindUnoModeJellyPress(host);
    window.addEventListener('casino2d-uno-display-changed', (e) => {
      if (e?.detail?.mode) {
        state.pendingUnoMode = e.detail.mode;
        syncUnoModeButton(host, state.pendingUnoMode);
      }
    });

    host.addEventListener('click', (e) => {
      const modeBtn = e.target.closest('[data-uno-mode-toggle]');
      if (modeBtn) {
        const currentMode = state.pendingUnoMode ?? getUnoPreferences().mode;
        state.pendingUnoMode = currentMode === 'nomercy' ? 'standard' : 'nomercy';
        syncUnoModeButton(host, state.pendingUnoMode);
        return;
      }

      const dzFaceBtn = e.target.closest('[data-dz-face]');
      if (dzFaceBtn) {
        const nextFace = dzFaceBtn.dataset.dzFace;
        if (!nextFace) return;
        playSfx('nav.switch');
        rememberScroll(host);
        const faceObj = DOUDIZHU_FACES.find((f) => f.id === nextFace) || DOUDIZHU_FACES[0];
        const nextBack = state.lastDzBackByFace[faceObj.id] || faceObj.defaultBack;
        exports.store.update((draft) => {
          draft.generalSettings.doudizhuLook = {
            face: faceObj.id,
            back: nextBack,
          };
        });
        paint(host);
        return;
      }

      const dzBackBtn = e.target.closest('[data-dz-back]');
      if (dzBackBtn) {
        const nextBack = dzBackBtn.dataset.dzBack;
        if (!nextBack) return;
        playSfx('nav.switch');
        rememberScroll(host);
        const currentFace = resolveDoudizhuCardSkin(exports.store.get()?.generalSettings?.doudizhuLook).face;
        state.lastDzBackByFace[currentFace] = nextBack;
        exports.store.update((draft) => {
          draft.generalSettings.doudizhuLook = {
            face: currentFace,
            back: nextBack,
          };
        });
        paint(host);
        return;
      }

      const selectBtn = e.target.closest('[data-general-select]');
      if (selectBtn) {
        playSfx('nav.sound');
        if (state.openBtn === selectBtn) closePortal();
        else openSelectPortal(host, selectBtn);
        return;
      }

      const saveBtn = e.target.closest('[data-general-save]');
      if (saveBtn) {
        playSfx('chat.send');
        rememberScroll(host);
        const saved = collectAndSave(host);
        const targetMode = state.pendingUnoMode ?? getUnoPreferences().mode;
        const savedUno = saveUnoPreferences({ mode: targetMode, scene: state.pendingUnoScene ?? getUnoPreferences().scene });
        state.pendingUnoMode = savedUno.mode;
        syncUnoModeButton(host, savedUno.mode);
        const persistedUno = getUnoPreferences();
        showSaveFeedback(host.querySelector('[data-general-save]'),
          saved && persistedUno.mode === savedUno.mode && persistedUno.scene === savedUno.scene);
        return;
      }

      const resetBtn = e.target.closest('[data-general-reset]');
      if (resetBtn) {
        playSfx('nav.switch');
        rememberScroll(host);
        exports.store.update((draft) => {
          draft.generalSettings = {
            retryEnabled: true,
            retryCount: 2,
            retryIntervalMs: 1000,
            chatFont: 'zhu',
            chatFontSize: 15,
            sfxVolume: 75,
            voiceVolume: 80,
            mahjongLook: {
              wood: 'wood-008',
              view: 'table',
              lightMode: 'day',
              sky: 'ninomaru-teien',
              brightness: 1.0,
              envIntensity: 0.65,
              skyRotation: 0,
            },
            doudizhuLook: {
              face: 'classic',
              back: 'red',
            },
          };
        });
        state.lastDzBackByFace = { classic: 'red', vintage: 'vintage-blue-small' };
        state.pendingUnoScene = UNO_DEFAULTS.scene;
        state.pendingUnoMode = UNO_DEFAULTS.mode;
        saveUnoPreferences({ ...UNO_DEFAULTS, scene: getUnoPreferences().scene });
        paint(host);
      }
    });

    host.addEventListener('input', (e) => {
      if (e.target.matches('[data-uno-exposure]')) {
        const value = saveUnoPreferences({ exposure: Number(e.target.value) });
        host.querySelector('[data-uno-exposure-value]').textContent = value.exposure.toFixed(2);
        return;
      }
      const range = e.target.closest('[data-general-range]');
      if (range) {
        const key = range.dataset.generalRange;
        const val = Number(range.value);
        const valEl = host.querySelector(`[data-general-range-val="${key}"]`);
        if (valEl) {
          if (key === 'chatFontSize') valEl.textContent = `${val}px`;
          else if (key === 'sfxVolume' || key === 'voiceVolume') valEl.textContent = `${val}%`;
          else if (key === 'skyRotation') valEl.textContent = `${val}°`;
          else valEl.textContent = val.toFixed(2);
        }
        return;
      }
    });

    host.addEventListener('change', (e) => {
      const range = e.target.closest('[data-general-range]');
      if (range) {
        const key = range.dataset.generalRange;
        const val = Number(range.value);
        exports.store.update((draft) => {
          if (['chatFontSize', 'sfxVolume', 'voiceVolume'].includes(key)) {
            draft.generalSettings[key] = val;
          } else {
            draft.generalSettings.mahjongLook[key] = val;
          }
        });
        applyLiveAppearanceAndAudio(exports.store.get());
        return;
      }
      if (
        e.target.matches('[data-general-retry-enabled]') ||
        e.target.matches('[data-general-retry-count]') ||
        e.target.matches('[data-general-retry-interval]') ||
        e.target.matches('[data-general-user-name]') ||
        e.target.matches('[data-general-user-bio]')
      ) {
        collectAndSave(host);
      }
    });
  },
};

export { applyLiveAppearanceAndAudio };
export const generalSection = exports.generalSection;
