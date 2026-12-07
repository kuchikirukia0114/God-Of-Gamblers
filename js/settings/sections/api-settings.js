/**
 * api-settings.js —— API配置板块（四级视图）
 *
 * 【模块职责】
 * 1. list 视图：展示所有已配置的模型端点卡片列表，支持新建与删除端点卡片。
 * 2. detail 视图：编辑端点名称、URL（支持点击 /v1 自动补全 /chat/completions）、
 *    API_Key（支持点击标题切换明文/密文）及连接拉取 /v1/models 模型列表。
 * 3. model-list 视图：展示拉取缓存的模型列表，点击即可回填模型名称。
 * 4. config 视图：配置 Temperature、Top_P、流式传输、并发/串行队列、防截断、
 *    DeepSeek 思考模式与推理强度、Gemini 四分类安全拦截阈值（Portal 下拉）。
 */

import { settingsStore } from '../settings-store.js';
import { showSaveFeedback } from '../save-feedback.mjs';
import { playSettingsSfx as playSfx } from '../sound-helper.js';

const exports = window.Casino2dSettings = window.Casino2dSettings || {};
exports.store = settingsStore;

import { fetchModelApi } from '../../core/api-transport.mjs';
import { API_CHANNELS, normalizeChannel, apiUrl, apiHeaders, parseModelList } from '../../core/api-adapters.mjs';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const state = { view: 'list', activeId: '', keyVisible: false, scrollTop: 0, connectingId: '' };

const GEMINI_SAFETY = [
  { key: 'harassment', label: '骚扰' },
  { key: 'hateSpeech', label: '仇恨' },
  { key: 'sexuallyExplicit', label: '色情' },
  { key: 'dangerousContent', label: '危险' },
];

const GEMINI_SAFETY_LEVELS = [
  { value: 'BLOCK_NONE', label: 'Block none' },
  { value: 'BLOCK_LOW_AND_ABOVE', label: 'Block low' },
  { value: 'BLOCK_MEDIUM_AND_ABOVE', label: 'Block medium' },
  { value: 'BLOCK_HIGH_ONLY', label: 'Block high' },
];

function modelTone(modelName) {
  const model = String(modelName || '').toLowerCase();
  if (model.includes('gpt') || model.includes('openai')) return ' cs-api-card__model--gpt';
  if (model.includes('deepseek')) return ' cs-api-card__model--deepseek';
  if (model.includes('gemini')) return ' cs-api-card__model--gemini';
  if (model.includes('claude')) return ' cs-api-card__model--claude';
  if (model.includes('grok')) return ' cs-api-card__model--grok';
  return '';
}

function getActive(data) {
  if (!state.activeId || !data.apiConfigs.some((api) => api.id === state.activeId)) {
    state.activeId = data.apiConfigs[0]?.id || '';
  }
  return data.apiConfigs.find((api) => api.id === state.activeId) || null;
}

function renderList(data) {
  return `
    <div class="cs-api-card-list" data-api-list>
      ${data.apiConfigs.map((api) => `
        <button class="cs-api-card" type="button" data-api-open="${esc(api.id)}">
          <span class="cs-api-card__name">${esc(api.name || '示例API')}</span>
          <span class="cs-api-card__model${modelTone(api.model)}">${esc(api.model || '未配置模型')}</span>
          <span class="cs-api-card__delete" role="button" tabindex="0" data-api-delete-card="${esc(api.id)}" aria-label="删除API卡片" title="删除">×</span>
        </button>
      `).join('')}
      <button class="cs-api-card cs-api-card--add" type="button" data-api-create aria-label="新增API卡片">
        <span class="cs-api-card__plus">＋</span>
      </button>
    </div>
  `;
}

function field(label, key, value, options = {}) {
  const type = options.type || 'text';
  const readonly = options.readonly ? 'readonly' : '';
  const titleAttr = options.titleAttr || '';
  const pickerAttr = options.pickerAttr || '';
  return `
    <label class="cs-api-field">
      <span class="cs-api-field__title" ${titleAttr}>${label}</span>
      <span class="cs-api-input-card${pickerAttr ? ' cs-api-input-card--picker' : ''}" ${pickerAttr}>
        <input class="cs-api-input-card__input" type="${type}" value="${esc(value)}" data-cs-api-field="${key}" placeholder="${esc(options.placeholder || '')}" autocomplete="off" spellcheck="false" ${readonly}>
      </span>
    </label>
  `;
}

function renderDetail(api) {
  if (!api) return renderList(exports.store.get());
  const isConnecting = state.connectingId === api.id;
  const type = normalizeChannel(api.sourceType);
  return `
    <div class="cs-api-blank-page" data-api-detail>
      <div class="cs-api-fields">
        ${field('名称', 'name', api.name)}
        <label class="cs-api-field"><span class="cs-api-field__title">API 渠道</span>
          <select class="cs-api-input-card__input cs-api-input-card" data-cs-api-field="sourceType">
            ${Object.entries(API_CHANNELS).map(([key, item]) => `<option value="${key}" ${key === type ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>
        </label>
        ${field('URL端点', 'url', api.url, { placeholder: API_CHANNELS[type].url || '兼容端点或基址' })}
        ${field('API_Key', 'key', api.key, { type: state.keyVisible ? 'text' : 'password', titleAttr: 'data-api-key-visibility title="点击切换密钥明文/密文"' })}
        ${field('模型 ID', 'model', api.model)}
        ${type === 'claude-messages' ? field('最大输出 Token', 'maxOutputTokens', api.maxOutputTokens, { type: 'number' }) : ''}
      </div>
      <div class="cs-api-actions" aria-label="API配置操作区">
        <button class="cs-btn" type="button" data-api-model-picker>模型列表</button>
        <button class="cs-btn cs-api-btn--config" type="button" data-api-action="config">配置</button>
        <button class="cs-btn" type="button" data-api-action="connect" ${isConnecting ? 'disabled' : ''}>${isConnecting ? '连接中' : '连接'}</button>
        <button class="cs-btn cs-btn--primary" type="button" data-api-action="save">保存</button>
        <button class="cs-btn" type="button" data-api-action="back">返回</button>
      </div>
    </div>
  `;
}

function paramField(title, toggleKey, fieldKey, value, min, max, step, enabled) {
  return `
    <div class="cs-api-field cs-api-field--short">
      <label class="cs-api-field__title cs-api-param-title${enabled ? ' is-enabled' : ''}">
        <span>${title}</span>
        <input class="cs-api-param-toggle" type="checkbox" data-api-param-toggle="${toggleKey}" ${enabled ? 'checked' : ''}>
        <span class="cs-api-param-toggle-box" aria-hidden="true"></span>
      </label>
      <span class="cs-api-input-card cs-api-input-card--short">
        <input class="cs-api-input-card__input" type="number" min="${min}" max="${max}" step="${step}" inputmode="decimal" value="${esc(value)}" data-api-config-field="${fieldKey}" ${enabled ? '' : 'disabled'}>
      </span>
    </div>
  `;
}

function renderModelList(api) {
  const models = Array.isArray(api?.modelCache) ? api.modelCache : [];
  return `
    <div class="cs-api-model-page" data-api-model-page>
      <div class="cs-api-model-list" aria-label="模型列表">
        ${models.length ? models.map((model) => `
          <button class="cs-api-model-card ${model === api.model ? 'is-selected' : ''}" type="button" data-api-model-option="${esc(model)}">
            <span class="cs-api-model-card__name">${esc(model)}</span>
          </button>
        `).join('') : `
          <div class="cs-api-model-empty">暂无已拉取模型</div>
        `}
      </div>
      <div class="cs-api-actions" aria-label="模型选择操作区">
        <button class="cs-btn" type="button" data-api-action="model-back">返回</button>
      </div>
    </div>
  `;
}

function renderConfig(api) {
  return `
    <div class="cs-api-config-page-inner" data-api-config-page>
      <div class="cs-api-config-content">
        <div class="cs-api-param-row">
          ${paramField('Temperature', 'sendTemperature', 'temperature', api.temperature, 0, 2, 0.1, api.sendTemperature)}
          ${paramField('Top_P', 'sendTopP', 'topP', api.topP, 0, 1, 0.1, api.sendTopP)}
        </div>
        <div class="cs-api-runtime-panel">
          <div class="cs-api-runtime-row">
            <span class="cs-api-runtime-title">流式模式</span>
            <label class="cs-switch" aria-label="流式模式">
              <input class="cs-switch__input" type="checkbox" data-api-config-check="streamModeEnabled" ${api.streamModeEnabled ? 'checked' : ''}>
              <span class="cs-switch__track" aria-hidden="true"><span class="cs-switch__thumb"></span></span>
            </label>
          </div>
          <div class="cs-api-runtime-row">
            <span class="cs-api-runtime-title">工具调用</span>
            <label class="cs-switch" aria-label="工具调用" title="仅在模型支持函数调用时开启">
              <input class="cs-switch__input" type="checkbox" data-api-config-check="toolCallingEnabled" ${api.toolCallingEnabled === true ? 'checked' : ''}>
              <span class="cs-switch__track" aria-hidden="true"><span class="cs-switch__thumb"></span></span>
            </label>
          </div>
          <div class="cs-api-request-mode">
            <span class="cs-api-runtime-title">请求模式</span>
            <span class="cs-api-request-options" aria-label="请求模式选项">
              <button class="cs-api-request-option${api.requestQueueMode !== 'parallel' ? ' is-active' : ''}" type="button" data-api-request-mode="serial">串行</button>
              <button class="cs-api-request-option${api.requestQueueMode === 'parallel' ? ' is-active' : ''}" type="button" data-api-request-mode="parallel">并行</button>
            </span>
          </div>
        </div>
        <div class="cs-api-provider-panels">
          <div class="cs-api-deepseek-panel${api.deepseekEnabled ? ' is-enabled' : ''}" ${normalizeChannel(api.sourceType) === 'openai' ? '' : 'hidden'}>
            <label class="cs-api-field__title cs-api-param-title cs-api-deepseek-title${api.deepseekEnabled ? ' is-enabled' : ''}">
              <span>DeepSeek</span>
              <input class="cs-api-param-toggle" type="checkbox" data-api-config-check="deepseekEnabled" ${api.deepseekEnabled ? 'checked' : ''}>
              <span class="cs-api-param-toggle-box" aria-hidden="true"></span>
            </label>
            <div class="cs-api-deepseek-row">
              <span class="cs-api-deepseek-subtitle">思考模型</span>
              <label class="cs-switch" aria-label="思考模型">
                <input class="cs-switch__input" type="checkbox" data-api-config-check="deepseekThinkingEnabled" ${api.deepseekThinkingEnabled ? 'checked' : ''} ${api.deepseekEnabled ? '' : 'disabled'}>
                <span class="cs-switch__track" aria-hidden="true"><span class="cs-switch__thumb"></span></span>
              </label>
            </div>
            <div class="cs-api-deepseek-strength">
              <span class="cs-api-deepseek-subtitle">思考强度：</span>
              <span class="cs-api-deepseek-options">
                <button class="cs-api-deepseek-option${api.deepseekReasoningEffort !== 'max' ? ' is-active' : ''}" type="button" data-api-reasoning="high" ${api.deepseekEnabled && api.deepseekThinkingEnabled ? '' : 'disabled'}>High</button>
                <button class="cs-api-deepseek-option${api.deepseekReasoningEffort === 'max' ? ' is-active' : ''}" type="button" data-api-reasoning="max" ${api.deepseekEnabled && api.deepseekThinkingEnabled ? '' : 'disabled'}>Max</button>
              </span>
            </div>
          </div>
          <div class="cs-api-gemini-panel${api.geminiSafetyEnabled ? ' is-enabled' : ''}" hidden>
            <label class="cs-api-field__title cs-api-param-title cs-api-gemini-title${api.geminiSafetyEnabled ? ' is-enabled' : ''}">
              <span>Gemini</span>
              <input class="cs-api-param-toggle" type="checkbox" data-api-config-check="geminiSafetyEnabled" ${api.geminiSafetyEnabled ? 'checked' : ''}>
              <span class="cs-api-param-toggle-box" aria-hidden="true"></span>
            </label>
            <div class="cs-api-gemini-settings">
              ${GEMINI_SAFETY.map(({ key, label }) => `
                <div class="cs-api-gemini-row">
                  <span class="cs-api-gemini-subtitle">${label}</span>
                  <div class="cs-api-gemini-select">
                    <button class="cs-api-gemini-select-btn" type="button" data-gemini-safety-key="${key}" data-gemini-safety-value="${esc(api.geminiSafety?.[key] || 'BLOCK_NONE')}" ${api.geminiSafetyEnabled ? '' : 'disabled'} aria-haspopup="listbox" aria-expanded="false" title="选择拦截级别">
                      <span>${esc(GEMINI_SAFETY_LEVELS.find((l) => l.value === api.geminiSafety?.[key])?.label || 'Block none')}</span>
                    </button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
          <div class="cs-api-gemini-panel${api.antiTruncationEnabled ? ' is-enabled' : ''}" ${normalizeChannel(api.sourceType) === 'gemini' ? '' : 'hidden'}>
            <label class="cs-api-field__title cs-api-param-title cs-api-gemini-title${api.antiTruncationEnabled ? ' is-enabled' : ''}">
              <span title="只接收牌桌工具调用；发现截断时按通用设置重试，不回放签名">防截断（Only Tool）</span>
              <input class="cs-api-param-toggle" type="checkbox" data-api-config-check="antiTruncationEnabled" ${api.antiTruncationEnabled ? 'checked' : ''}>
              <span class="cs-api-param-toggle-box" aria-hidden="true"></span>
            </label>
          </div>
        </div>
      </div>
      <div class="cs-api-actions" aria-label="API配置参数操作区">
        <button class="cs-btn cs-btn--primary" type="button" data-api-action="config-save">保存</button>
        <button class="cs-btn" type="button" data-api-action="detail">返回</button>
      </div>
    </div>
  `;
}

function readDetail(root) {
  const values = {};
  root.querySelectorAll('[data-cs-api-field]').forEach((input) => {
    values[input.dataset.csApiField] = input.value.trim();
  });
  const limit = root.querySelector('[data-cs-api-field="maxOutputTokens"]');
  if (limit) {
    const value = Number(limit.value);
    if (Number.isSafeInteger(value) && value > 0) values.maxOutputTokens = value;
    else delete values.maxOutputTokens;
  }
  return values;
}

function saveDetail(root) {
  const values = readDetail(root);
  if (!getActive(exports.store.get())) return false;
  return exports.store.update((data) => {
    const api = data.apiConfigs.find((item) => item.id === state.activeId);
    if (api) Object.assign(api, values);
  });
}

function saveConfig(root) {
  const values = {};
  root.querySelectorAll('[data-api-config-field]').forEach((input) => {
    values[input.dataset.apiConfigField] = input.value.trim();
  });
  root.querySelectorAll('[data-api-param-toggle]').forEach((input) => {
    values[input.dataset.apiParamToggle] = input.checked;
  });
  root.querySelectorAll('[data-api-config-check]').forEach((input) => {
    values[input.dataset.apiConfigCheck] = input.checked;
  });
  const activeMode = root.querySelector('[data-api-request-mode].is-active')?.dataset.apiRequestMode || 'serial';
  const reasoning = root.querySelector('[data-api-reasoning].is-active')?.dataset.apiReasoning || 'high';
  values.requestQueueMode = activeMode;
  values.deepseekReasoningEffort = reasoning;
  const geminiSafety = {};
  root.querySelectorAll('[data-gemini-safety-key]').forEach((btn) => {
    geminiSafety[btn.dataset.geminiSafetyKey] = btn.dataset.geminiSafetyValue || 'BLOCK_NONE';
  });
  if (Object.keys(geminiSafety).length) values.geminiSafety = geminiSafety;
  if (!getActive(exports.store.get())) return false;
  return exports.store.update((data) => {
    const api = data.apiConfigs.find((item) => item.id === state.activeId);
    if (api) Object.assign(api, values);
  });
}

/* ── Gemini Safety 下拉 Portal ── */
const geminiDropdown = { portal: null, button: null, cleanup: null };

function closeGeminiDropdown() {
  geminiDropdown.cleanup?.();
  geminiDropdown.portal?.remove();
  geminiDropdown.button?.setAttribute('aria-expanded', 'false');
  geminiDropdown.portal = null;
  geminiDropdown.button = null;
  geminiDropdown.cleanup = null;
}

function openGeminiSafetyDropdown(root, button) {
  if (geminiDropdown.button === button) {
    closeGeminiDropdown();
    return;
  }
  closeGeminiDropdown();
  const selectedValue = button.dataset.geminiSafetyValue || 'BLOCK_NONE';
  const portal = document.createElement('div');
  portal.className = 'cs-dropdown-portal';
  portal.setAttribute('role', 'listbox');
  portal.innerHTML = GEMINI_SAFETY_LEVELS.map((level) => `
    <button class="cs-dropdown-option ${selectedValue === level.value ? 'is-selected' : ''}" type="button" role="option" data-gemini-safety-level="${esc(level.value)}">
      <span>${esc(level.label)}</span>
    </button>
  `).join('');

  portal.addEventListener('click', (e) => {
    const option = e.target.closest('[data-gemini-safety-level]');
    if (!option) return;
    e.preventDefault();
    playSfx('nav.switch');
    const level = option.dataset.geminiSafetyLevel;
    button.dataset.geminiSafetyValue = level;
    button.querySelector('span').textContent = GEMINI_SAFETY_LEVELS.find((item) => item.value === level).label;
    saveConfig(root);
    closeGeminiDropdown();
  });

  document.body.appendChild(portal);
  const rect = button.getBoundingClientRect();
  const width = Math.max(rect.width, 148);
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  portal.style.width = `${width}px`;
  portal.style.left = `${Math.min(rect.left, window.innerWidth - width - 8)}px`;
  if (spaceBelow < 140 && rect.top > spaceBelow) {
    portal.style.bottom = `${window.innerHeight - rect.top + 4}px`;
  } else {
    portal.style.top = `${rect.bottom + 4}px`;
  }

  button.setAttribute('aria-expanded', 'true');
  const onOutside = (e) => {
    if (portal.contains(e.target) || button.contains(e.target)) return;
    closeGeminiDropdown();
  };
  document.addEventListener('pointerdown', onOutside, true);
  geminiDropdown.portal = portal;
  geminiDropdown.button = button;
  geminiDropdown.cleanup = () => {
    document.removeEventListener('pointerdown', onOutside, true);
  };
}

async function connectActive(root) {
  const id = state.activeId;
  const config = { ...getActive(exports.store.get()), ...readDetail(root) };
  let endpoint;
  try { endpoint = apiUrl(config, true); }
  catch (error) { alert(`连接失败：${error.message}`); return; }
  saveDetail(root);
  state.connectingId = id;
  paint(root);
  try {
    const response = await fetchModelApi(endpoint, { headers: apiHeaders(config, endpoint, true) });
    if (!response.ok) throw new Error(`拉取模型失败（HTTP ${response.status}）`);
    const models = parseModelList(await response.json(), config);
    if (!models.length) throw new Error('未获取到模型列表，可手动填写模型 ID。');
    exports.store.update((settings) => {
      const api = settings.apiConfigs.find((item) => item.id === id);
      if (api && api.url === config.url && api.sourceType === config.sourceType && api.key === config.key) {
        if (!api.model) api.model = models[0];
        api.modelCache = models;
      }
    });
    playSfx('chat.send');
  } catch (error) {
    alert(`连接失败：${error.message}。若接口不开放模型列表，可以手动填写模型 ID。`);
  } finally {
    if (state.connectingId === id) state.connectingId = '';
    paint(root);
  }
}

function paint(root) {
  if (!root) return;
  state.scrollTop = root.scrollTop || 0;
  closeGeminiDropdown();
  const data = exports.store.get();
  const api = getActive(data);
  if (state.view === 'detail') root.innerHTML = renderDetail(api);
  else if (state.view === 'config') root.innerHTML = renderConfig(api || exports.store.defaultApi({ id: state.activeId }));
  else if (state.view === 'model-list') root.innerHTML = renderModelList(api || exports.store.defaultApi({ id: state.activeId }));
  else root.innerHTML = renderList(data);
  root.scrollTop = Number(state.scrollTop) || 0;
  requestAnimationFrame(() => { root.scrollTop = Number(state.scrollTop) || 0; });
}

exports.apiSection = {
  render() {
    return `<section class="cs-api-page" data-api-root aria-label="API配置"></section>`;
  },
  bind(modal) {
    const root = modal.querySelector('[data-api-root]');
    if (!root) return;
    paint(root);

    root.addEventListener('click', (event) => {
      const deleteBtn = event.target.closest('[data-api-delete-card]');
      if (deleteBtn) {
        event.stopPropagation();
        playSfx('nav.sound');
        const id = deleteBtn.dataset.apiDeleteCard;
        exports.store.update((data) => {
          if (data.apiConfigs.length <= 1) return;
          data.apiConfigs = data.apiConfigs.filter((api) => api.id !== id);
          for (const agent of Object.values(data.agents || {})) {
            if (agent.apiId === id) agent.apiId = data.apiConfigs[0]?.id || '';
          }
        });
        state.view = 'list';
        state.activeId = '';
        paint(root);
        return;
      }

      const openCard = event.target.closest('[data-api-open]');
      if (openCard) {
        playSfx('nav.switch');
        state.activeId = openCard.dataset.apiOpen;
        state.view = 'detail';
        paint(root);
        return;
      }

      if (event.target.closest('[data-api-create]')) {
        playSfx('nav.switch');
        const id = exports.store.uid('api');
        exports.store.update((data) => {
          data.apiConfigs.push(exports.store.defaultApi({ id, name: `示例API ${data.apiConfigs.length + 1}` }));
        });
        state.activeId = id;
        state.view = 'detail';
        paint(root);
        return;
      }

      const action = event.target.closest('[data-api-action]')?.dataset.apiAction;
      if (action) {
        if (action === 'back') { playSfx('nav.switch'); state.view = 'list'; paint(root); return; }
        if (action === 'detail') { playSfx('nav.switch'); state.view = 'detail'; paint(root); return; }
        if (action === 'model-back') { playSfx('nav.switch'); state.view = 'detail'; paint(root); return; }
        if (action === 'config') { playSfx('nav.switch'); saveDetail(root); state.view = 'config'; paint(root); return; }
        if (action === 'config-save' || action === 'save') {
          playSfx('chat.send');
          const saved = action === 'config-save' ? saveConfig(root) : saveDetail(root);
          showSaveFeedback(root.querySelector(`[data-api-action="${action}"]`), saved);
          return;
        }
        if (action === 'connect') { playSfx('nav.sound'); void connectActive(root); return; }
        return;
      }

      if (event.target.closest('[data-api-key-visibility]')) {
        event.preventDefault();
        playSfx('nav.sound');
        state.keyVisible = !state.keyVisible;
        const input = root.querySelector('[data-cs-api-field="key"]');
        if (input) input.type = state.keyVisible ? 'text' : 'password';
        return;
      }

      const modelOption = event.target.closest('[data-api-model-option]');
      if (modelOption) {
        event.preventDefault();
        playSfx('nav.switch');
        const model = modelOption.dataset.apiModelOption || '';
        exports.store.update((data) => {
          const api = data.apiConfigs.find((item) => item.id === state.activeId);
          if (api) api.model = model;
        });
        state.view = 'detail';
        paint(root);
        return;
      }

      if (event.target.closest('[data-api-model-picker]')) {
        event.preventDefault();
        playSfx('nav.switch');
        saveDetail(root);
        state.view = 'model-list';
        paint(root);
        return;
      }

      const mode = event.target.closest('[data-api-request-mode]');
      if (mode) {
        playSfx('nav.sound');
        root.querySelectorAll('[data-api-request-mode]').forEach((b) => b.classList.toggle('is-active', b === mode));
        saveConfig(root);
        return;
      }

      const reasoning = event.target.closest('[data-api-reasoning]');
      if (reasoning && !reasoning.disabled) {
        playSfx('nav.sound');
        root.querySelectorAll('[data-api-reasoning]').forEach((b) => b.classList.toggle('is-active', b === reasoning));
        saveConfig(root);
        return;
      }

      const safetyBtn = event.target.closest('[data-gemini-safety-key]');
      if (safetyBtn && !safetyBtn.disabled) {
        event.preventDefault();
        playSfx('nav.sound');
        openGeminiSafetyDropdown(root, safetyBtn);
        return;
      }
    });

    root.addEventListener('change', (event) => {
      if (event.target.matches('[data-cs-api-field="sourceType"]')) {
        saveDetail(root);
        paint(root);
        return;
      }
      if (event.target.matches('[data-api-param-toggle]')) {
        playSfx('nav.sound');
        const input = event.target.closest('.cs-api-field')?.querySelector('[data-api-config-field]');
        if (input) input.disabled = !event.target.checked;
        event.target.closest('.cs-api-param-title')?.classList.toggle('is-enabled', event.target.checked);
        return;
      }
      if (event.target.matches('[data-api-config-check]')) {
        playSfx('nav.sound');
        saveConfig(root);
        paint(root);
      }
    });

    window.addEventListener('casino2d-settings-changed', () => paint(root));
  },
};

export const apiSection = exports.apiSection;
