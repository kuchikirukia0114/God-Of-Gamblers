/**
 * main-chat-context.js —— SillyTavern 主聊天上下文解析与 XML 标签过滤引擎
 *
 * 【模块职责】
 * 1. 自动探测当前窗口 / parent / top / opener 中的 `SillyTavern.getContext()`，读取酒馆主聊天记录。
 * 2. 支持主聊天配置项：
 *    - `contextN`：提取最近 N 层 AI（assistant）消息
 *    - `userN`：提取最近 N 层用户（user）消息
 *    - `xmlRules`：按 XML 标签名进行 `recent`（保留最近 N 层）、`exclude`（排除最近 N 层）、
 *      `floor`（指定单层）过滤提取。
 * 3. 提供 `buildPreviewMessages`、`getPreviewText`、`buildContextBlock` 供「主聊天」板块预览
 *    以及「预设」板块中的 `_context` 特殊块实时注入。
 */

const escapeRegExp = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 枚举可能挂载 SillyTavern 实例的窗口对象
 * @returns {Window[]}
 */
function getWindowCandidates() {
  const candidates = [window];
  try { if (window.parent && window.parent !== window) candidates.push(window.parent); } catch {}
  try { if (window.top && window.top !== window) candidates.push(window.top); } catch {}
  try { if (window.opener && window.opener !== window) candidates.push(window.opener); } catch {}
  return candidates;
}

/**
 * 获取 SillyTavern 上下文对象（未嵌入酒馆时返回 null）
 */
export function getSillyTavernContext() {
  for (const candidate of getWindowCandidates()) {
    try {
      if (!candidate?.SillyTavern || typeof candidate.SillyTavern.getContext !== 'function') continue;
      const context = candidate.SillyTavern.getContext();
      if (context && Array.isArray(context.chat)) return context;
    } catch {}
  }
  return null;
}

function normalizeMessageText(value) {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
}

function getMessageRole(message) {
  if (!message || typeof message !== 'object') return '';
  if (message.is_user === true) return 'user';
  if (message.is_system === true) return 'system';
  const role = String(message.role || '').trim().toLowerCase();
  if (role === 'user') return 'user';
  if (role === 'system') return 'system';
  if (role === 'assistant' || role === 'model') return 'assistant';
  if (message.is_user === false) return 'assistant';
  return '';
}

function getMessageName(message, role) {
  return String(message?.name || message?.extra?.name || (role === 'user' ? '用户' : 'AI')).trim();
}

/**
 * 读取当前酒馆主聊天消息列表并计算总楼层与角色楼层
 */
export function readCurrentChatMessages(context = getSillyTavernContext()) {
  const rawMessages = context && Array.isArray(context.chat) ? context.chat : null;
  if (!rawMessages) return [];
  const roleCounts = { user: 0, assistant: 0 };
  return rawMessages.reduce((result, rawMessage, rawIndex) => {
    const role = getMessageRole(rawMessage);
    if (role !== 'user' && role !== 'assistant') return result;
    const content = normalizeMessageText(rawMessage.mes ?? rawMessage.content ?? '');
    if (!content) return result;
    roleCounts[role] += 1;
    result.push({
      role,
      content,
      name: getMessageName(rawMessage, role),
      index: rawIndex,
      floor: rawIndex + 1,
      roleFloor: roleCounts[role],
    });
    return result;
  }, []);
}

/**
 * 从文本中提取指定 XML 标签（包含开闭标签本身）
 */
export function extractTagContentWithTag(text, tagName) {
  const normalizedTag = String(tagName || '').replace(/[<>]/g, '').trim();
  if (!normalizedTag) return '';
  const regex = new RegExp(`(<${escapeRegExp(normalizedTag)}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${escapeRegExp(normalizedTag)}>)`, 'gi');
  const matches = [];
  let match = null;
  while ((match = regex.exec(String(text || ''))) !== null) {
    matches.push(String(match[1] || '').trim());
  }
  return matches.join('\n\n');
}

function normalizeRules(rules) {
  if (!Array.isArray(rules)) return [];
  return rules.map((rule) => ({
    tag: String(rule?.tag || '').trim(),
    mode: ['recent', 'exclude', 'floor'].includes(String(rule?.mode || '').trim()) ? String(rule.mode).trim() : 'recent',
    n: String(rule?.n || '').trim(),
  }));
}

function getSettings(source) {
  const raw = source || window.Casino2dSettings?.store?.get?.()?.mainChatSettings || {};
  return {
    contextN: String(raw.contextN ?? raw.mainChatContextN ?? '10').trim(),
    userN: String(raw.userN ?? raw.mainChatUserN ?? '').trim(),
    xmlRules: normalizeRules(raw.xmlRules || raw.mainChatXmlRules),
  };
}

function parsePositiveInt(value) {
  const number = parseInt(String(value || '').trim(), 10);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function selectRecent(items, nText) {
  const text = String(nText ?? '').trim();
  if (text === '0') return [];
  if (text === '') return items.slice();
  const n = parsePositiveInt(text);
  if (!n) return [];
  return items.slice(Math.max(0, items.length - n));
}

function selectExcludeRecent(items, nText) {
  const text = String(nText ?? '').trim();
  if (text === '0') return items.slice();
  if (text === '') return [];
  const n = parsePositiveInt(text);
  if (!n) return [];
  return items.slice(0, Math.max(0, items.length - n));
}

function selectExactFloor(items, nText) {
  const floor = parsePositiveInt(nText);
  if (!floor) return [];
  return items.filter((item) => item.message.floor === floor || item.message.roleFloor === floor);
}

/**
 * 根据主聊天过滤规则构建筛选后的消息数组
 */
export function buildPreviewMessages(settingsSource = null, messagesSource = null) {
  const settings = getSettings(settingsSource);
  const historyMessages = Array.isArray(messagesSource) ? messagesSource : readCurrentChatMessages();
  if (!historyMessages.length) return [];

  const assistantMessages = historyMessages.map((message, index) => ({ index, message })).filter((item) => item.message.role === 'assistant');
  const userMessages = historyMessages.map((message, index) => ({ index, message })).filter((item) => item.message.role === 'user');
  const assistantInRange = {};
  const userInRange = {};
  const validRules = settings.xmlRules.filter((rule) => String(rule.tag || '').trim());

  if (validRules.length) {
    for (const rule of validRules) {
      const selected = rule.mode === 'exclude'
        ? selectExcludeRecent(assistantMessages, rule.n)
        : rule.mode === 'floor'
          ? selectExactFloor(assistantMessages, rule.n)
          : selectRecent(assistantMessages, rule.n);
      for (const item of selected) {
        if (!assistantInRange[item.index]) assistantInRange[item.index] = [];
        assistantInRange[item.index].push(rule.tag);
      }
    }
  } else {
    for (const item of selectRecent(assistantMessages, settings.contextN)) {
      assistantInRange[item.index] = ['__full__'];
    }
  }

  for (const item of selectRecent(userMessages, settings.userN)) {
    userInRange[item.index] = true;
  }

  const result = [];
  for (let index = 0; index < historyMessages.length; index += 1) {
    const message = historyMessages[index];
    if (message.role === 'user') {
      if (userInRange[index]) result.push({ ...message, content: message.content });
      continue;
    }
    if (!assistantInRange[index]) continue;
    const parts = assistantInRange[index]
      .map((tag) => (tag === '__full__' ? message.content : extractTagContentWithTag(message.content, tag)))
      .filter(Boolean);
    if (parts.length) result.push({ ...message, content: parts.join('\n\n') });
  }
  return result;
}

/**
 * 将过滤后的主聊天消息格式化为纯文本预览
 */
export function getPreviewText(messages = buildPreviewMessages()) {
  if (!messages.length) return '暂无匹配内容';
  return messages.map((message) => `${message.role === 'user' ? '用户' : 'AI'}：${message.content}`).join('\n\n');
}

/**
 * 构建用于注入预设 `_context` 块的上下文文本
 */
export function buildContextBlock(settingsSource = null) {
  const text = getPreviewText(buildPreviewMessages(settingsSource));
  return text && text !== '暂无匹配内容' ? text : '';
}

export const mainChatContext = {
  getSillyTavernContext,
  readCurrentChatMessages,
  extractTagContentWithTag,
  buildPreviewMessages,
  getPreviewText,
  buildContextBlock,
};

window.Casino2dMainChat = mainChatContext;
