/**
 * main-chat-settings.js —— 主聊天设置板块
 *
 * 【模块职责】
 * 1. 配置从酒馆（SillyTavern）主聊天提取的 AI 上下文层数（contextN）与用户消息层数（userN）。
 * 2. 管理 XML 标签过滤规则网格：支持新增/删除规则、点击循环切换过滤模式
 *    （recent 保留最近 N 层 / exclude 排除最近 N 层 / floor 指定楼层）。
 * 3. preview 视图：按楼层折叠卡片形式实时预览过滤后的主聊天消息。
 */

import { settingsStore } from '../settings-store.js';
import { mainChatContext } from '../../sillytavern/main-chat-context.js';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;
window.Casino2dMainChat = mainChatContext;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
const state = { view: 'edit' };

function getSettings() {
  const data = exports.store.get();
  return data.mainChatSettings || { contextN: '10', userN: '', xmlRules: [] };
}

function getRules(settings = getSettings()) {
  return Array.isArray(settings.xmlRules) ? settings.xmlRules : [];
}

function field(label, key, value, hint) {
  return `
    <label class="cs-api-field cs-main-chat-field">
      <span class="cs-api-field__title">${esc(label)}</span>
      <span class="cs-api-input-card cs-main-chat-input-card">
        <input class="cs-api-input-card__input" type="number" min="0" max="99" step="1" inputmode="numeric" value="${esc(value)}" data-main-chat-field="${esc(key)}" autocomplete="off" spellcheck="false">
      </span>
      <span class="cs-main-chat-field-hint">${esc(hint)}</span>
    </label>
  `;
}

function getRuleModeLabel(mode) {
  if (mode === 'exclude') return '排除最近N楼';
  if (mode === 'floor') return '指定楼层';
  return '最近N楼';
}

function renderRule(rule, index) {
  return `
    <div class="cs-main-chat-rule" data-main-chat-rule-index="${index}">
      <div class="cs-main-chat-rule__top">
        <span class="cs-api-input-card cs-main-chat-rule__tag">
          <input class="cs-api-input-card__input" type="text" maxlength="24" value="${esc(rule?.tag || '')}" placeholder="标签名" data-main-chat-rule-field="tag" data-main-chat-rule-index="${index}" autocomplete="off" spellcheck="false">
        </span>
        <button class="cs-main-chat-rule__delete" type="button" data-main-chat-action="delete-rule" data-main-chat-rule-index="${index}" aria-label="删除规则">×</button>
      </div>
      <div class="cs-main-chat-rule__bottom">
        <button class="cs-btn cs-main-chat-rule__mode" type="button" data-main-chat-action="toggle-rule-mode" data-main-chat-rule-index="${index}">${esc(getRuleModeLabel(rule?.mode))}</button>
        <span class="cs-api-input-card cs-main-chat-rule__n">
          <input class="cs-api-input-card__input" type="number" min="0" max="999" step="1" inputmode="numeric" value="${esc(rule?.n || '')}" placeholder="N" data-main-chat-rule-field="n" data-main-chat-rule-index="${index}" autocomplete="off" spellcheck="false">
        </span>
      </div>
    </div>
  `;
}

function renderPreview() {
  const messages = window.Casino2dMainChat?.buildPreviewMessages?.() || [];
  const rows = messages.map((message) => `
    <section class="cs-preset-preview-block" data-main-chat-preview-block>
      <h4 class="cs-preset-preview-block-name cs-preset-preview-block-name--${esc(message.role === 'user' ? 'user' : 'assistant')}" role="button" tabindex="0" data-main-chat-preview-toggle aria-expanded="true">${message.role === 'user' ? '用户' : 'AI'} · 第${esc(String(message.floor))}楼</h4>
      <pre class="cs-preset-preview-block-content">${esc(message.content)}</pre>
    </section>`).join('<div class="cs-preset-preview-separator" aria-hidden="true"></div>');
  return `<section class="cs-main-chat-page" data-main-chat-host data-main-chat-mode="preview" aria-label="主聊天预览">
    <div class="cs-main-chat-inner">
      <div class="cs-main-chat-preview-body">
        <div class="cs-preset-preview-text">${rows || '<section class="cs-preset-preview-block"><pre class="cs-preset-preview-block-content">暂无匹配内容</pre></section>'}</div>
      </div>
      <div class="cs-preset-actions" aria-label="主聊天预览操作区">
        <button class="cs-btn cs-main-chat-action-left" type="button" data-main-chat-action="back">返回</button>
      </div>
    </div>
  </section>`;
}

function renderPage() {
  const settings = getSettings();
  const rules = getRules(settings);
  return `<section class="cs-main-chat-page" data-main-chat-host aria-label="主聊天设置">
    <div class="cs-main-chat-inner">
      <div class="cs-main-chat-content" aria-label="主聊天上下文区域">
        <div class="cs-main-chat-fields">
          ${field('最近AI消息范围', 'contextN', settings.contextN, '空=全部，0=不读取，数字=最近N条AI消息')}
          ${field('最近用户消息范围', 'userN', settings.userN, '空=全部，0=不发送，数字=最近N条用户消息')}
        </div>
        <div class="cs-main-chat-rules" data-main-chat-rules>${rules.length ? rules.map(renderRule).join('') : ''}</div>
      </div>
      <div class="cs-preset-actions" aria-label="主聊天操作区">
        <button class="cs-btn cs-btn--primary cs-main-chat-action-left" type="button" data-main-chat-action="add-rule">新增规则</button>
        <button class="cs-btn" type="button" data-main-chat-action="preview">预览</button>
      </div>
    </div>
  </section>`;
}

function updateSettings(mutator) {
  exports.store.update((data) => {
    data.mainChatSettings = data.mainChatSettings || { contextN: '10', userN: '', xmlRules: [] };
    data.mainChatSettings.xmlRules = Array.isArray(data.mainChatSettings.xmlRules) ? data.mainChatSettings.xmlRules : [];
    mutator(data.mainChatSettings);
  });
}

function paint(host) {
  host.outerHTML = state.view === 'preview' ? renderPreview() : renderPage();
}

function addRule(host) {
  updateSettings((settings) => {
    settings.xmlRules.push({ tag: '', mode: 'recent', n: '3' });
  });
  host.outerHTML = renderPage();
}

function deleteRule(host, index) {
  updateSettings((settings) => {
    settings.xmlRules = settings.xmlRules.filter((_, ruleIndex) => ruleIndex !== index);
  });
  host.outerHTML = renderPage();
}

function toggleRuleMode(host, index) {
  updateSettings((settings) => {
    const rule = settings.xmlRules[index];
    if (rule) rule.mode = rule.mode === 'recent' ? 'exclude' : (rule.mode === 'exclude' ? 'floor' : 'recent');
  });
  host.outerHTML = renderPage();
}

function saveRuleField(index, key, value) {
  const normalizedKey = String(key || '').trim();
  if (!['tag', 'n'].includes(normalizedKey)) return;
  updateSettings((settings) => {
    const rule = settings.xmlRules[index];
    if (rule) rule[normalizedKey] = String(value || '').trim();
  });
}

exports.mainChatSection = {
  render() {
    state.view = 'edit';
    return renderPage();
  },
  bind(modal) {
    modal.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-main-chat-preview-toggle]');
      if (toggle) {
        event.preventDefault();
        playSfx('nav.sound');
        const block = toggle.closest('[data-main-chat-preview-block]');
        const collapsed = block && block.classList.toggle('is-collapsed');
        toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        return;
      }
      const host = event.target.closest('[data-main-chat-host]');
      if (!host) return;
      const action = event.target.closest('[data-main-chat-action]');
      if (!action) return;
      event.preventDefault();
      const type = action.dataset.mainChatAction;
      const index = Number(action.dataset.mainChatRuleIndex);
      if (type === 'add-rule') { playSfx('nav.switch'); addRule(host); }
      else if (type === 'delete-rule') { playSfx('nav.sound'); deleteRule(host, index); }
      else if (type === 'toggle-rule-mode') { playSfx('nav.sound'); toggleRuleMode(host, index); }
      else if (type === 'preview') { playSfx('nav.switch'); state.view = 'preview'; paint(host); }
      else if (type === 'back') { playSfx('nav.switch'); state.view = 'edit'; paint(host); }
    });

    modal.addEventListener('input', (event) => {
      const host = event.target.closest('[data-main-chat-host]');
      if (!host) return;
      const input = event.target.closest('[data-main-chat-field]');
      if (input) {
        const normalizedKey = String(input.dataset.mainChatField || '').trim();
        if (['contextN', 'userN'].includes(normalizedKey)) {
          updateSettings((settings) => { settings[normalizedKey] = String(input.value || '').trim(); });
        }
        return;
      }
      const ruleInput = event.target.closest('[data-main-chat-rule-field]');
      if (!ruleInput) return;
      saveRuleField(Number(ruleInput.dataset.mainChatRuleIndex), ruleInput.dataset.mainChatRuleField, ruleInput.value);
    });
  },
};

export const mainChatSection = exports.mainChatSection;
