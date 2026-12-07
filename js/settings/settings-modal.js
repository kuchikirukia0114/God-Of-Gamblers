/**
 * settings-modal.js —— 赌博达人（Casino2d）设置弹窗外壳与导航主控制器
 *
 * 【模块职责】
 * 1. 统一装配设置弹窗外壳（.casino-settings-host / .casino-settings-window）、
 *    左侧手撕切角导航栏（.casino-settings-index）与右侧 7 大板块面板容器。
 * 2. 自动初始化并绑定全部 7 个独立板块模块：
 *    - general   （通用设置：自动重试 / 美化 / 音量 / 玩家信息 / 当前玩法场景）
 *    - api       （API配置：四级视图 + 模型拉取 + 高级参数）
 *    - agent     （Agent配置：德州 / 21点 / 麻将 / UNO 四玩法角色与自定义皮肤/头像裁剪）
 *    - preset    （预设：六级视图 + 导入导出 + 拖拽排序 + 动态信息块预览）
 *    - mainChat  （主聊天：上下文层数 + XML 过滤规则 + 楼层预览）
 *    - worldBook （世界书：IndexedDB 存储 + 酒馆/文件导入 + 四级视图）
 *    - infoBlock （信息块：通用 / 德州 / 21点 / 麻将 四分类只读动态信息块）
 * 3. 记忆上次打开的板块（`localStorage['Casino2d.settings.lastSection']`），
 *    支持触发按钮联动、遮罩点击关闭、Esc 快捷键关闭与 `dispose()` 销毁清理。
 */

import { settingsStore } from './settings-store.js';
import { bindSettingsAudio, playSettingsSfx } from './sound-helper.js';
import { generalSection, applyLiveAppearanceAndAudio } from './sections/general-settings.js';
import { apiSection } from './sections/api-settings.js';
import { agentSection } from './sections/agent-settings.js';
import { presetSection } from './sections/preset-settings.js';
import { mainChatSection } from './sections/main-chat-settings.js';
import { worldBookSection } from './sections/world-book-settings.js';
import { infoBlockSection } from './sections/info-block-settings.js';

export const SETTINGS_SECTIONS = [
  { id: 'general',   label: '通用设置', en: 'GENERAL',    desc: '自动重试、美化、音量、玩家信息与当前玩法的场景配置。' },
  { id: 'api',       label: 'API配置',  en: 'API CONFIG', desc: '管理多个模型端点卡片、密钥、模型拉取与 Temperature / 流式 / 思考强度等参数。' },
  { id: 'agent',     label: 'Agent配置', en: 'AGENTS',    desc: '配置德州、21点、麻将与 UNO 的角色座位、皮肤、头像与 AI 绑定。' },
  { id: 'preset',    label: '预设',     en: 'PRESETS',    desc: '导入/导出/新建预设，编排 system / user / assistant 与主聊天、世界书、信息块消息序列。' },
  { id: 'mainChat',  label: '主聊天',   en: 'MAIN CHAT',  desc: '配置酒馆主聊天上下文层数、用户消息层数及 XML 标签过滤规则与实时预览。' },
  { id: 'worldBook', label: '世界书',   en: 'WORLDBOOK',  desc: '管理与导入世界书条目、常驻蓝灯 / 关键词绿灯触发与内容预览。' },
  { id: 'infoBlock', label: '信息块',   en: 'INFO BLOCK', desc: '查看牌桌动态信息块与编辑自定义信息块，供预设按需引用。' },
];

const SECTION_COMPONENTS = {
  general: generalSection,
  api: apiSection,
  agent: agentSection,
  preset: presetSection,
  mainChat: mainChatSection,
  worldBook: worldBookSection,
  infoBlock: infoBlockSection,
};

function renderEmptyStage(section) {
  return `
    <div class="cs-empty-stage">
      <div class="cs-empty-stage__title">${section.label} · ${section.en}</div>
      <p class="cs-empty-stage__desc">${section.desc}</p>
    </div>
  `;
}

/**
 * 创建并挂载设置弹窗实例
 * @param {object} [options]
 * @param {HTMLElement|null} [options.trigger] 顶栏齿轮触发按钮
 * @param {HTMLElement|null} [options.toolbarTrigger] 备用触发按钮
 * @param {object|null} [options.audio] 主工程音频实例（可选）
 */
export function createSettingsModal({ trigger = null, toolbarTrigger = null, audio = null, triggerSound = true } = {}) {
  const LAST_KEY = 'Casino2d.settings.lastSection';

  if (audio) {
    window.__casinoAudio = audio;
    bindSettingsAudio(audio);
  }

  // 若页面中已存在旧的设置弹窗容器，先移除避免重复挂载
  document.querySelectorAll('.casino-settings-host').forEach((oldEl) => oldEl.remove());

  const host = document.createElement('div');
  host.className = 'casino-settings-host';
  host.hidden = true;

  host.innerHTML = `
    <section class="casino-settings-window" role="dialog" aria-modal="true" aria-label="系统设置">
      <header class="casino-settings-header">
        <div class="casino-settings-title-wrap">
          <h2 class="casino-settings-title">设置</h2>
          <span class="casino-settings-title-en">SETTINGS</span>
        </div>
        <button class="casino-settings-close" type="button" aria-label="关闭设置" title="关闭 (Esc)">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="casino-settings-view">
        <aside class="casino-settings-index" aria-label="设置索引">
          ${SETTINGS_SECTIONS.map((s, i) => `
            <button class="casino-settings-index-item ${i === 0 ? 'is-active' : ''}" type="button" data-settings-section="${s.id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${s.label}</button>
          `).join('')}
        </aside>
        <section class="casino-settings-main" aria-label="设置内容">
          ${SETTINGS_SECTIONS.map((s, i) => {
            const comp = SECTION_COMPONENTS[s.id];
            return `
              <div class="casino-settings-panel ${i === 0 ? 'is-active' : ''}" data-settings-panel="${s.id}" ${i === 0 ? '' : 'hidden'}>
                ${comp ? comp.render() : renderEmptyStage(s)}
              </div>
            `;
          }).join('')}
        </section>
      </div>
    </section>
  `;

  document.body.appendChild(host);

  // 绑定 7 大板块交互事件
  Object.values(SECTION_COMPONENTS).forEach((comp) => comp?.bind?.(host));

  // 启动时立即应用一次通用设置中的聊天字体、字号与音量
  applyLiveAppearanceAndAudio(settingsStore.get());

  function syncTriggers(isOpen) {
    trigger?.classList.toggle('is-open', isOpen);
    trigger?.setAttribute('aria-expanded', String(isOpen));
    toolbarTrigger?.classList.toggle('is-active', isOpen);
  }

  function switchTo(id, withSound = false) {
    if (withSound) playSettingsSfx('nav.switch');
    try { localStorage.setItem(LAST_KEY, id); } catch {}
    host.querySelectorAll('[data-settings-section]').forEach((btn) => {
      const active = btn.dataset.settingsSection === id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    host.querySelectorAll('[data-settings-panel]').forEach((panel) => {
      const active = panel.dataset.settingsPanel === id;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });
    if (id === 'general') {
      generalSection?.refresh?.(host);
    }
    if (id === 'agent') {
      agentSection?.refresh?.(host);
    }
    if (id === 'infoBlock') {
      infoBlockSection?.refresh?.(host);
    }
    if (id === 'preset') presetSection?.refresh?.(host);
  }

  function open() {
    host.hidden = false;
    syncTriggers(true);
    try {
      const last = localStorage.getItem(LAST_KEY);
      if (last && SETTINGS_SECTIONS.some((s) => s.id === last)) {
        switchTo(last, false);
      }
    } catch {}
    generalSection?.refresh?.(host);
    agentSection?.refresh?.(host);
    infoBlockSection?.refresh?.(host);
    if (!host.querySelector('[data-settings-panel="preset"]')?.hidden) presetSection?.refresh?.(host);
  }

  function close() {
    host.hidden = true;
    syncTriggers(false);
  }

  function toggle() {
    if (triggerSound) playSettingsSfx('nav.settings');
    if (host.hidden) open();
    else close();
  }

  const onTriggerClick = (e) => {
    e?.preventDefault?.();
    toggle();
  };

  trigger?.addEventListener('click', onTriggerClick);
  toolbarTrigger?.addEventListener('click', onTriggerClick);

  host.querySelector('.casino-settings-close')?.addEventListener('click', () => {
    playSettingsSfx('nav.settings');
    close();
  });

  host.addEventListener('mousedown', (e) => {
    if (e.target === host) {
      playSettingsSfx('nav.settings');
      close();
    }
  });

  const onKeydown = (e) => {
    if (e.key === 'Escape' && !host.hidden) {
      e.stopPropagation();
      playSettingsSfx('nav.settings');
      close();
    }
  };
  document.addEventListener('keydown', onKeydown);

  host.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-settings-section]');
    if (navBtn) {
      switchTo(navBtn.dataset.settingsSection, true);
    }
  });

  function dispose() {
    trigger?.removeEventListener('click', onTriggerClick);
    toolbarTrigger?.removeEventListener('click', onTriggerClick);
    document.removeEventListener('keydown', onKeydown);
    host.remove();
  }

  return {
    open,
    close,
    toggle,
    switchTo,
    dispose,
    element: host,
    store: settingsStore,
  };
}
