/**
 * settings-store.js —— 赌博达人（Casino2d）核心设置状态仓库
 *
 * 【模块职责】
 * 1. 统一管理 7 大设置板块的数据结构与 localStorage 持久化（键名 `Casino2d.settings`）。
 * 2. 对输入数据进行严格归一化校验（API 配置、德州/21点/麻将/UNO 四套 Agent 角色、角色绑定的
 *    麻将自定义皮肤方案 `mahjongCustomSkins`、通用设置 `generalSettings`、预设、信息块、
 *    主聊天设置等）。
 * 3. `syncExternalStores()`：在设置保存时自动将麻将场景参数同步至 `localStorage['mahjong-look-v6']`，
 *    将麻将四家座位角色与皮肤同步至 `localStorage['mahjong-character-selection-v1']`，
 *    若当前处于麻将 3D 舞台（`window.__mahjong?.stage`）还会实时驱动场景更新。
 * 4. `bootstrapFromDataFolder()`：启动时自动从 `./data/`（兼容 `../data/`）加载默认角色人设、
 *    预设、信息块与世界书，仅补齐用户尚未修改的默认项。
 */

import { normalizeChannel, DEFAULT_CLAUDE_TOKENS } from '../core/api-adapters.mjs';
import { worldBookStore } from './worldbook-store.js';
import { resolveDoudizhuCardSkin } from '../core/atlas.js';

window.Casino2dSettings = window.Casino2dSettings || {};

const STORE_KEY = 'Casino2d.settings';
const clone = (val) => JSON.parse(JSON.stringify(val));
const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * 生成默认 API 端点配置对象
 * @param {object} [overrides={}]
 */
export const defaultApi = (overrides = {}) => ({
  id: 'default-api',
  name: '默认 API',
  url: '',
  key: '',
  model: '',
  modelCache: [],
  maxOutputTokens: DEFAULT_CLAUDE_TOKENS,
  sendTemperature: false,
  temperature: '1',
  sendTopP: false,
  topP: '1',
  streamModeEnabled: true,
  toolCallingEnabled: false,
  requestQueueMode: 'serial',
  antiTruncationEnabled: false,
  deepseekEnabled: false,
  deepseekThinkingEnabled: false,
  deepseekReasoningEffort: 'high',
  geminiSafetyEnabled: false,
  geminiSafety: {
    harassment: 'BLOCK_NONE',
    hateSpeech: 'BLOCK_NONE',
    sexuallyExplicit: 'BLOCK_NONE',
    dangerousContent: 'BLOCK_NONE',
  },
  ...overrides,
  sourceType: normalizeChannel(overrides?.sourceType),
});

/**
 * 规范化单个预设对象及其消息块数组
 */
export function normalizePreset(preset) {
  const blocks = Array.isArray(preset?.blocks)
    ? preset.blocks
    : [{ role: 'system', name: '消息块 1', content: preset?.content || preset?.prompt || '' }];
  return {
    id: preset?.id || uid('preset'),
    name: String(preset?.name || '预设 1').slice(0, 24),
    blocks: blocks.map((block, index) => {
      const normalized = {
        id: block?.id || uid('block'),
        role: block?.role || 'system',
        name: block?.name || `消息块 ${index + 1}`,
        content: block?.content || block?.text || '',
        enabled: block?.enabled !== false,
      };
      if (block?.messageRole != null) normalized.messageRole = block.messageRole;
      if (block?.sourceId != null) normalized.sourceId = String(block.sourceId || '').trim();
      if (block?.sourceName != null) normalized.sourceName = String(block.sourceName || '').trim();
      if (block?.sourceScope != null) normalized.sourceScope = String(block.sourceScope || '').trim();
      if (block?.sourceType != null) normalized.sourceType = String(block.sourceType || '').trim();
      return normalized;
    }),
  };
}

/** 德州扑克默认角色列表（1~6号位 + 默认配置卡） */
export const DEFAULT_AGENTS = [
  { id: 'agent-default', name: '默认', defaultName: '默认', avatar: '', seat: '', bio: '', isDefault: true, apiId: 'default-api', presetId: '' },
  { id: 'npc-hermione', name: '赫敏', defaultName: '赫敏', avatar: 'hermione', seat: '1', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'npc-ron', name: '罗恩', defaultName: '罗恩', avatar: 'ron', seat: '2', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'npc-draco', name: '德拉科', defaultName: '德拉科', avatar: 'draco', seat: '3', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'npc-luna', name: '卢娜', defaultName: '卢娜', avatar: 'luna', seat: '4', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'npc-ginny', name: '金妮', defaultName: '金妮', avatar: 'ginny', seat: '5', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'npc-arthur', name: '亚瑟', defaultName: '亚瑟', avatar: 'arthur', seat: '6', bio: '', isDefault: false, apiId: '', presetId: '' },
];

/** 21点默认角色列表（1~4号位 + 荷官 + 替补 + 默认配置卡） */
export const DEFAULT_BLACKJACK_AGENTS = [
  { id: 'bj-default', name: '默认', defaultName: '默认', avatar: '', seat: '', bio: '', isDefault: true, apiId: 'default-api', presetId: '' },
  { id: 'bj-hermione', name: '赫敏', defaultName: '赫敏', avatar: 'hermione', seat: '1', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'bj-ron', name: '罗恩', defaultName: '罗恩', avatar: 'ron', seat: '2', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'bj-luna', name: '卢娜', defaultName: '卢娜', avatar: 'luna', seat: '3', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'bj-ginny', name: '金妮', defaultName: '金妮', avatar: 'ginny', seat: '4', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'bj-arthur', name: '亚瑟', defaultName: '亚瑟', avatar: 'arthur', seat: 'dealer', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'bj-draco', name: '德拉科', defaultName: '德拉科', avatar: 'draco', seat: '', bio: '', isDefault: false, apiId: '', presetId: '' },
];

/** 四人立直麻将默认角色列表（0=自家, 1=下家, 2=对家, 3=上家） */
export const DEFAULT_MAHJONG_AGENTS = [
  { id: 'mj-default', name: '默认', defaultName: '默认', avatar: '', seat: '', voiceChar: 'gintoki', skin: 'default', bio: '', isDefault: true, apiId: 'default-api', presetId: '' },
  { id: 'mj-gintoki', name: '坂田银时', defaultName: '坂田银时', avatar: '', seat: '0', voiceChar: 'gintoki', skin: 'default', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'mj-katsura', name: '桂小太郎', defaultName: '桂小太郎', avatar: '', seat: '1', voiceChar: 'katsura', skin: 'default', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'mj-sakamoto', name: '坂本辰马', defaultName: '坂本辰马', avatar: '', seat: '2', voiceChar: 'sakamoto', skin: 'default', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'mj-takasugi', name: '高杉晋助', defaultName: '高杉晋助', avatar: '', seat: '3', voiceChar: 'takasugi', skin: 'default', bio: '', isDefault: false, apiId: '', presetId: '' },
];

/** UNO 默认角色列表（1~3号位 + 默认配置卡；0号位是玩家自己） */
export const DEFAULT_UNO_AGENTS = [
  { id: 'uno-default', name: '默认', defaultName: '默认', avatar: '', seat: '', bio: '', isDefault: true, apiId: 'default-api', presetId: '' },
  { id: 'uno-hermione', name: '赫敏', defaultName: '赫敏', avatar: 'hermione', seat: '1', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'uno-ron', name: '罗恩', defaultName: '罗恩', avatar: 'ron', seat: '2', bio: '', isDefault: false, apiId: '', presetId: '' },
  { id: 'uno-draco', name: '德拉科', defaultName: '德拉科', avatar: 'draco', seat: '3', bio: '', isDefault: false, apiId: '', presetId: '' },
];

const DEFAULT_DOUDIZHU_AGENTS = DEFAULT_UNO_AGENTS.slice(0, 3).map((agent) => ({
  ...agent,
  id: agent.id.replace(/^uno-/, 'dz-'),
}));

function normalizePokerAgents(rawAgents, defaults, defaultId = 'agent-default') {
  const list = Array.isArray(rawAgents) && rawAgents.length ? rawAgents : defaults;
  const defaultRaw = list.find((item) => item?.id === defaultId || item?.isDefault) || defaults[0];
  const normalizedDefault = {
    id: defaultId,
    name: '默认',
    defaultName: '默认',
    avatar: '',
    seat: '',
    bio: '',
    isDefault: true,
    apiId: String(defaultRaw.apiId ?? 'default-api').trim(),
    presetId: String(defaultRaw.presetId ?? '').trim(),
  };

  const npcList = list
    .filter((item) => item && item.id !== defaultId && !item.isDefault)
    .map((item, idx) => {
      const baseMatch = defaults.find((b) => b.id === item.id);
      const fallbackName = baseMatch?.defaultName || `角色 ${idx + 1}`;
      const cleanName = String(item.name ?? fallbackName).trim().slice(0, 24) || fallbackName;
      return {
        id: String(item.id || uid('npc')).trim(),
        name: cleanName,
        defaultName: String(item.defaultName || fallbackName).trim(),
        avatar: String(item.avatar ?? baseMatch?.avatar ?? 'hermione').trim(),
        seat: String(item.seat ?? baseMatch?.seat ?? '').trim(),
        bio: String(item.bio ?? '').slice(0, 20000),
        isDefault: false,
        apiId: String(item.apiId ?? '').trim(),
        presetId: String(item.presetId ?? '').trim(),
      };
    });

  return [normalizedDefault, ...npcList];
}

function normalizeMahjongAgents(rawAgents) {
  const list = Array.isArray(rawAgents) && rawAgents.length ? rawAgents : DEFAULT_MAHJONG_AGENTS;
  const defaultRaw = list.find((item) => item?.id === 'mj-default' || item?.isDefault) || DEFAULT_MAHJONG_AGENTS[0];
  const normalizedDefault = {
    id: 'mj-default',
    name: '默认',
    defaultName: '默认',
    avatar: '',
    seat: '',
    voiceChar: 'gintoki',
    skin: 'default',
    bio: '',
    isDefault: true,
    apiId: String(defaultRaw.apiId ?? 'default-api').trim(),
    presetId: String(defaultRaw.presetId ?? '').trim(),
  };

  const npcList = list
    .filter((item) => item && item.id !== 'mj-default' && !item.isDefault)
    .map((item, idx) => {
      const baseMatch = DEFAULT_MAHJONG_AGENTS.find((b) => b.id === item.id);
      const fallbackName = baseMatch?.defaultName || `麻将角色 ${idx + 1}`;
      const cleanName = String(item.name ?? fallbackName).trim().slice(0, 24) || fallbackName;
      return {
        id: String(item.id || uid('mj')).trim(),
        name: cleanName,
        defaultName: String(item.defaultName || fallbackName).trim(),
        avatar: String(item.avatar ?? '').trim(),
        seat: String(item.seat ?? baseMatch?.seat ?? '').trim(),
        voiceChar: String(item.voiceChar ?? baseMatch?.voiceChar ?? 'gintoki').trim(),
        skin: String(item.skin ?? baseMatch?.skin ?? 'default').trim(),
        bio: String(item.bio ?? '').slice(0, 20000),
        isDefault: false,
        apiId: String(item.apiId ?? '').trim(),
        presetId: String(item.presetId ?? '').trim(),
      };
    });

  return [normalizedDefault, ...npcList];
}

export const defaultGeneralSettings = () => ({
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
});

const defaultData = () => ({
  apiConfigs: [defaultApi()],
  agents: clone(DEFAULT_AGENTS),
  blackjackAgents: clone(DEFAULT_BLACKJACK_AGENTS),
  mahjongAgents: clone(DEFAULT_MAHJONG_AGENTS),
  unoAgents: clone(DEFAULT_UNO_AGENTS),
  doudizhuAgents: clone(DEFAULT_DOUDIZHU_AGENTS),
  mahjongCustomSkins: [],
  userProfile: { name: '玩家', bio: '' },
  generalSettings: defaultGeneralSettings(),
  presets: [],
  infoBlocks: [],
  worldBooks: [],
  mainChatSettings: { contextN: '10', userN: '', xmlRules: [] },
});

function normalize(raw) {
  const base = defaultData();
  const next = raw && typeof raw === 'object' ? raw : {};
  const gBase = base.generalSettings;
  const gNext = next.generalSettings && typeof next.generalSettings === 'object' ? next.generalSettings : {};
  const lookNext = gNext.mahjongLook && typeof gNext.mahjongLook === 'object' ? gNext.mahjongLook : {};
  const dzLookNext = gNext.doudizhuLook && typeof gNext.doudizhuLook === 'object' ? gNext.doudizhuLook : {};
  const dzResolved = resolveDoudizhuCardSkin(dzLookNext);
  const dzFace = dzResolved.face;
  const dzBack = dzResolved.back;

  const normMahjongAgents = normalizeMahjongAgents(next.mahjongAgents);
  const normUnoAgents = normalizePokerAgents(next.unoAgents, DEFAULT_UNO_AGENTS, 'uno-default');
  // 老版本两席借用 UNO 的角色。仅在没有斗地主配置时复制当时可见的名字和头像。
  const legacyDoudizhuAgents = DEFAULT_DOUDIZHU_AGENTS.map((fallback) => {
    if (fallback.isDefault) return fallback;
    const old = normUnoAgents.find((agent) => !agent.isDefault && agent.seat === fallback.seat);
    if (!old) return fallback;
    return {
      ...fallback,
      id: `dz-${old.id.replace(/^uno-/, '')}`,
      name: old.name,
      defaultName: old.defaultName,
      avatar: old.avatar,
    };
  });
  const normCustomSkins = Array.isArray(next.mahjongCustomSkins)
    ? next.mahjongCustomSkins
        .filter((s) => s && typeof s === 'object' && s.id && s.name)
        .map((s) => {
          const sid = String(s.id).trim();
          let ownerId = String(s.agentId || '').trim();
          if (!ownerId) {
            const usedBy = normMahjongAgents.find((a) => !a.isDefault && a.skin === sid);
            ownerId = usedBy?.id || normMahjongAgents.find((a) => !a.isDefault)?.id || 'mj-gintoki';
          }
          return {
            id: sid,
            agentId: ownerId,
            name: String(s.name).trim().slice(0, 24),
            smallhead: String(s.smallhead || ''),
            bighead: String(s.bighead || ''),
            full: String(s.full || ''),
          };
        })
    : [];

  // 确保每个麻将角色不会引用其他角色名下的专属自定义皮肤方案
  normMahjongAgents.forEach((a) => {
    if (a.isDefault) return;
    const matchedCustom = normCustomSkins.find((s) => s.id === a.skin);
    if (matchedCustom && matchedCustom.agentId && matchedCustom.agentId !== a.id) {
      a.skin = 'default';
    }
  });

  return {
    ...base,
    ...next,
    apiConfigs: Array.isArray(next.apiConfigs) && next.apiConfigs.length
      ? next.apiConfigs.map((api) => defaultApi(api))
      : base.apiConfigs,
    agents: normalizePokerAgents(next.agents, DEFAULT_AGENTS, 'agent-default'),
    blackjackAgents: normalizePokerAgents(next.blackjackAgents, DEFAULT_BLACKJACK_AGENTS, 'bj-default'),
    mahjongAgents: normMahjongAgents,
    unoAgents: normUnoAgents,
    doudizhuAgents: normalizePokerAgents(next.doudizhuAgents ?? legacyDoudizhuAgents, DEFAULT_DOUDIZHU_AGENTS, 'dz-default'),
    mahjongCustomSkins: normCustomSkins,
    userProfile: {
      name: String(next.userProfile?.name ?? base.userProfile.name).trim().slice(0, 24),
      bio: String(next.userProfile?.bio ?? base.userProfile.bio).slice(0, 10000),
    },
    generalSettings: {
      retryEnabled: gNext.retryEnabled !== false,
      retryCount: Math.max(0, Math.min(10, Number.isFinite(Number(gNext.retryCount)) ? Math.trunc(Number(gNext.retryCount)) : gBase.retryCount)),
      retryIntervalMs: Math.max(0, Math.min(60000, Number.isFinite(Number(gNext.retryIntervalMs)) ? Math.trunc(Number(gNext.retryIntervalMs)) : gBase.retryIntervalMs)),
      chatFont: ['zhu', 'sans', 'yahei', 'song', 'kai'].includes(String(gNext.chatFont || '')) ? String(gNext.chatFont) : gBase.chatFont,
      chatFontSize: Math.max(12, Math.min(22, Number.isFinite(Number(gNext.chatFontSize)) ? Math.trunc(Number(gNext.chatFontSize)) : gBase.chatFontSize)),
      sfxVolume: Math.max(0, Math.min(100, Number.isFinite(Number(gNext.sfxVolume)) ? Math.trunc(Number(gNext.sfxVolume)) : gBase.sfxVolume)),
      voiceVolume: Math.max(0, Math.min(100, Number.isFinite(Number(gNext.voiceVolume)) ? Math.trunc(Number(gNext.voiceVolume)) : gBase.voiceVolume)),
      mahjongLook: {
        wood: ['wood-008', 'wood-026'].includes(String(lookNext.wood || '')) ? String(lookNext.wood) : gBase.mahjongLook.wood,
        view: ['table', 'overhead', 'corner', 'room'].includes(String(lookNext.view || '')) ? String(lookNext.view) : gBase.mahjongLook.view,
        lightMode: ['day', 'night'].includes(String(lookNext.lightMode || '')) ? String(lookNext.lightMode) : gBase.mahjongLook.lightMode,
        sky: ['ninomaru-teien', 'off'].includes(String(lookNext.sky || '')) ? String(lookNext.sky) : gBase.mahjongLook.sky,
        brightness: Math.max(0.4, Math.min(2.0, Number.isFinite(Number(lookNext.brightness)) ? Number(Number(lookNext.brightness).toFixed(2)) : gBase.mahjongLook.brightness)),
        envIntensity: Math.max(0, Math.min(1.2, Number.isFinite(Number(lookNext.envIntensity)) ? Number(Number(lookNext.envIntensity).toFixed(2)) : gBase.mahjongLook.envIntensity)),
        skyRotation: Math.max(0, Math.min(360, Number.isFinite(Number(lookNext.skyRotation)) ? Math.trunc(Number(lookNext.skyRotation)) : gBase.mahjongLook.skyRotation)),
      },
      doudizhuLook: {
        face: dzFace,
        back: dzBack,
      },
    },
    presets: Array.isArray(next.presets)
      ? next.presets.map(normalizePreset)
      : base.presets,
    infoBlocks: Array.isArray(next.infoBlocks) ? next.infoBlocks : base.infoBlocks,
    worldBooks: Array.isArray(next.worldBooks) ? next.worldBooks : base.worldBooks,
    mainChatSettings: {
      contextN: String(next.mainChatSettings?.contextN ?? base.mainChatSettings.contextN).trim(),
      userN: String(next.mainChatSettings?.userN ?? base.mainChatSettings.userN).trim(),
      xmlRules: Array.isArray(next.mainChatSettings?.xmlRules)
        ? next.mainChatSettings.xmlRules.map((rule) => ({
            tag: String(rule?.tag || '').trim().slice(0, 24),
            mode: ['recent', 'exclude', 'floor'].includes(String(rule?.mode || '').trim()) ? String(rule.mode).trim() : 'recent',
            n: String(rule?.n || '').trim().slice(0, 3),
          }))
        : [],
    },
  };
}

/**
 * 将麻将场景与麻将四家角色配置同步写入麻将舞台的 localStorage 键，
 * 并在麻将 3D 舞台激活时实时更新场景参数。
 */
function syncExternalStores(current) {
  try {
    if (current?.generalSettings?.mahjongLook) {
      const look = current.generalSettings.mahjongLook;
      const prevLook = JSON.parse(localStorage.getItem('mahjong-look-v6') || '{}');
      localStorage.setItem('mahjong-look-v6', JSON.stringify({
        ...prevLook,
        ...look,
      }));
      // 若当前正处于麻将 3D 舞台，实时同步 3D 场景与镜头/光照
      const mjStage = window.__mahjong?.stage;
      if (mjStage && typeof mjStage.set === 'function') {
        for (const key of ['wood', 'view', 'lightMode', 'sky', 'brightness', 'envIntensity', 'skyRotation']) {
            const value = key === 'lightMode'
              ? ({ day: 'daylight', night: 'lamp' }[look[key]] || look[key])
              : look[key];
            if (value !== undefined && mjStage.state?.[key] !== value) {
              mjStage.set(key, value);
            }
        }
      }
    }
    if (Array.isArray(current?.mahjongAgents)) {
      const fallbackIds = ['gintoki', 'katsura', 'sakamoto', 'takasugi'];
      const seats = [0, 1, 2, 3].map((seatIdx) => {
        const seated = current.mahjongAgents.find((a) => !a.isDefault && String(a.seat) === String(seatIdx));
        const customSkin = seated
          ? (current.mahjongCustomSkins || []).find((s) => s.id === seated.skin && s.agentId === seated.id)
          : null;
        return {
          id: seated?.voiceChar || fallbackIds[seatIdx],
          name: seated?.name || '',
          skin: seated?.skin || 'default',
          customAvatar: seated?.avatar || '',
          customSkin: customSkin
            ? {
                id: customSkin.id,
                name: customSkin.name,
                smallhead: customSkin.smallhead || '',
                bighead: customSkin.bighead || '',
                full: customSkin.full || '',
              }
            : null,
        };
      });
      localStorage.setItem('mahjong-character-selection-v1', JSON.stringify({ version: 2, seats }));
    }
  } catch {}
}

function load() {
  try {
    return normalize(JSON.parse(localStorage.getItem(STORE_KEY) || 'null'));
  } catch {
    return defaultData();
  }
}

let data = load();
syncExternalStores(data);

function save() {
  let persisted = false;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    persisted = true;
  } catch {}
  syncExternalStores(data);
  window.dispatchEvent(new CustomEvent('casino2d-settings-changed', { detail: clone(data) }));
  return persisted;
}

window.addEventListener('storage', (e) => {
  if (e.key !== STORE_KEY) return;
  data = load();
  window.dispatchEvent(new CustomEvent('casino2d-settings-changed', { detail: clone(data) }));
});

export function exportJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function readJsonFile(file) {
  return file.text().then((text) => JSON.parse(text));
}

async function fetchDataJson(relPath) {
  const bases = ['./data/', '../data/'];
  for (const base of bases) {
    try {
      const resp = await fetch(`${base}${relPath}`, { cache: 'no-store' });
      if (resp.ok) return await resp.json();
    } catch {}
  }
  return null;
}

/**
 * 从 `data/` 目录读取初始默认配置并合并进本地存储（不覆盖用户已自定义的内容）
 */
export async function bootstrapFromDataFolder() {
  let changed = false;

  // 1. 读取 data/agents.json
  const fileAgents = await fetchDataJson('agents.json');
  if (Array.isArray(fileAgents) && fileAgents.length) {
    fileAgents.forEach((fa) => {
      if (!fa || !fa.id) return;
      const target = data.agents.find((a) => a.id === fa.id);
      if (!target || target.isDefault) return;
      if ((!target.name || target.name === target.defaultName) && fa.name && fa.name !== target.name) {
        target.name = String(fa.name).trim().slice(0, 24);
        changed = true;
      }
      if (!target.bio && fa.bio) {
        target.bio = String(fa.bio).slice(0, 20000);
        changed = true;
      }
    });
  }

  // 2. 读取 data/presets/index.json
  const presetIndex = await fetchDataJson('presets/index.json');
  if (Array.isArray(presetIndex) && presetIndex.length) {
    for (const entry of presetIndex) {
      const rawPreset = typeof entry === 'string'
        ? await fetchDataJson(`presets/${entry.replace(/^\.?\//, '')}`)
        : entry;
      if (rawPreset && typeof rawPreset === 'object') {
        const norm = normalizePreset(rawPreset);
        const existing = data.presets.find((p) => p.id === norm.id) ?? data.presets.find((p) => p.name === norm.name);
        if (!existing) {
          data.presets.push(norm);
          changed = true;
        }
      }
    }
  }

  // 3. 读取 data/info-blocks.json
  const fileInfoBlocks = await fetchDataJson('info-blocks.json');
  if (Array.isArray(fileInfoBlocks) && fileInfoBlocks.length) {
    fileInfoBlocks.forEach((ib) => {
      if (ib && ib.id && !data.infoBlocks.some((existing) => existing.id === ib.id)) {
        data.infoBlocks.push(ib);
        changed = true;
      }
    });
  }

  if (changed) {
    data = normalize(data);
    save();
  }

  // 4. 读取 data/worldbooks/index.json 并同步到 IndexedDB 世界书仓库
  const wbIndex = await fetchDataJson('worldbooks/index.json');
  if (Array.isArray(wbIndex) && wbIndex.length && worldBookStore?.ready) {
    try {
      await worldBookStore.ready();
      const existingBooks = (await worldBookStore.getAll()) || [];
      for (const entry of wbIndex) {
        const rawWb = typeof entry === 'string'
          ? await fetchDataJson(`worldbooks/${entry.replace(/^\.?\//, '')}`)
          : entry;
        if (rawWb && typeof rawWb === 'object') {
          const wbName = String(rawWb.name || rawWb.comment || '').trim();
          if (!existingBooks.some((b) => (b.id && b.id === rawWb.id) || (wbName && b.name === wbName))) {
            await worldBookStore.importFromData(rawWb, wbName || '默认世界书');
          }
        }
      }
    } catch {}
  }
}

export const settingsStore = {
  uid,
  defaultApi,
  exportJson,
  readJsonFile,
  bootstrapFromDataFolder,
  get: () => clone(data),
  set(next) {
    data = normalize(next);
    save();
  },
  update(mutator) {
    mutator(data);
    data = normalize(data);
    return save();
  },
};

window.Casino2dSettings.store = settingsStore;
bootstrapFromDataFolder();
