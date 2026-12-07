import { fetchModelApi } from './api-transport.mjs';
import { resolvePresetWorldBook } from '../settings/sections/preset-settings.js';
import { apiUrl, apiHeaders, hasModelApi, modelRequestBody, readModelResponse, geminiOnlyToolEnabled } from './api-adapters.mjs';
import { tableTool, readTableToolArguments } from './model-tools.mjs';
import { settingsStore } from '../settings/settings-store.js';
import { recordTableEvent } from './table-log.mjs';
import { beginModelOutput, trackModelRequest } from './model-output.js';

const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const xml = (tag, content) => `<${tag}>\n${content}\n</${tag}>`;

function readReply(raw, actor, speakers, validateAction, chat) {
  const text = String(raw ?? '').trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1');
  let reply;
  try { reply = JSON.parse(text); } catch { throw new Error('回复不是有效的 JSON 对象。'); }
  if (!object(reply)) throw new Error('回复必须是 JSON 对象。');
  if (!chat && !object(reply.action)) throw new Error('必须提交一个 action 对象。');
  if (!chat && reply.action.actor !== actor) throw new Error(`action.actor 必须是当前出手人 ${actor}。`);
  const messages = (Array.isArray(reply.messages) ? reply.messages : []).flatMap((message) => {
    if (typeof message?.text !== 'string' || !message.text.trim()) return [];
    const speaker = speakers.find((entry) => entry.id === message.speaker)
      ?? speakers.find((entry) => entry.name === message.speaker);
    return speaker ? [{ seat: speaker.seat, text: message.text.trim() }] : [];
  });
  if (chat) {
    if (!messages.length) throw new Error('聊天回复缺少有效的角色台词。');
    return { messages };
  }
  const error = validateAction(reply.action);
  if (error) throw new Error(error);
  return { action: reply.action, messages };
}

async function promptFor({ game, agent, name, speakers, rules, table, hand, log, preset, customInfo, chat, extraInfo, tool }) {
  const blocks = [];
  const info = {
    ...extraInfo,
    ...(table ? { [`${game}-table`]: ['table', table] } : {}),
    ...(hand ? { [`${game}-hand`]: ['hand', hand] } : {}),
    ...(log ? { [`${game}-log`]: ['log', log] } : {}),
  };
  const enabled = preset?.blocks?.filter((block) => block.enabled !== false) ?? [];
  const mainChat = enabled.some((block) => block.role === '_context')
    ? window.Casino2dMainChat?.buildContextBlock?.() : '';
  const contextText = mainChat === '暂无匹配内容' ? '' : mainChat || '';
  for (const block of enabled) {
    const role = ['system', 'user', 'assistant'].includes(block.messageRole) ? block.messageRole : 'user';
    const sourceId = block.sourceId || block.sourceName;
    if (['system', 'user', 'assistant'].includes(block.role) && typeof block.content === 'string' && block.content.trim()) {
      blocks.push({ role: block.role, content: block.content });
    } else if (block.role === '_info') {
      let content;
      if (Object.hasOwn(info, sourceId)) {
        const [tag, value] = info[sourceId];
        content = xml(`${game}_${tag}`, value);
      } else {
        const custom = customInfo.find((item) => item.id === sourceId || item.name === sourceId);
        if (custom) content = custom.content;
        else if (sourceId === 'character-profile') content = xml('character_profile', `名字：${name}\n简介：${agent.bio || ''}`);
        else if (sourceId === 'user-profile') {
          const catalog = window.Casino2dSettings?.infoBlockCatalog;
          const value = catalog?.readDynamicValue('user-profile');
          if (value) content = xml('user_profile', value);
        }
      }
      if (content) blocks.push({ role, content });
    } else if (block.role === '_context' && contextText.trim()) {
      blocks.push({ role, content: contextText });
    } else if (block.role === '_worldinfo') {
      const entries = await resolvePresetWorldBook(block, contextText);
      for (const entry of entries) blocks.push({ role: entry.role, content: entry.content });
    }
  }
  if (!preset) {
    for (const [tag, content] of Object.values(info)) blocks.push({ role: 'user', content: xml(`${game}_${tag}`, content) });
  }
  if (chat) return [
    { role: 'system', content: `你是牌桌角色 ${JSON.stringify(name)}（${agent.id}）。角色简介：${agent.bio || '未设置'}` },
    ...blocks,
    { role: 'system', content: `这次只和玩家聊天，不提交游戏动作，不受当前回合限制。${tool ? `只调用一次 ${tool.name}，把 messages 放入工具参数。` : '只返回 JSON 对象 {"messages":[{"speaker":"角色ID","text":"台词"}]}。'}至少由 ${JSON.stringify(agent.id)} 接话，其他在场 AI 也可以接话。可用角色：${JSON.stringify(speakers.map(({ id, name }) => ({ id, name })))}。不要在公开发言中泄露暗牌。` },
    { role: 'user', content: chat },
  ];
  return [
    { role: 'system', content: `你是牌桌角色 ${JSON.stringify(name)}，固定角色 ID 为 ${JSON.stringify(agent.id)}。只替自己提交游戏动作。\n角色简介：${agent.bio || '未设置'}\n${tool ? `只调用一次 ${tool.name}，参数为 action 和 messages；` : '只回复一个 JSON 对象，字段为 action 和 messages；'}action 是一个对象，actor 必须是你的固定 ID。messages 是台词数组，每项包括 speaker 和 text。可有多名角色发言；speaker 使用以下角色 ID 或名称：${JSON.stringify(speakers.map(({ id, name }) => ({ id, name })))}。不说话用 []。不要在公开发言中泄露暗牌。\n${rules}` },
    ...blocks,
    { role: 'user', content: `本次出手人：${JSON.stringify(name)}（${agent.id}）。请提交这一步的动作和可选台词。` },
  ];
}

function getAgentApi(apiConfigs, agent, defaultAgent) {
  return apiConfigs.find((item) => item.id === (agent.apiId || defaultAgent?.apiId));
}

export function selectChatSeat(text, names, seats, getAgent, defaultAgent) {
  const { apiConfigs } = settingsStore.get();
  const candidates = seats.map((seat) => ({ seat, agent: getAgent(seat), name: names[seat] }))
    .filter(({ agent }) => agent);
  const lower = text.toLowerCase();
  const named = candidates.flatMap(({ seat, agent, name }) => [agent.id, name]
    .filter((label) => label && lower.includes(label.toLowerCase()))
    .map((label) => ({ seat, label })));
  named.sort((a, b) => b.label.length - a.label.length);
  return named[0]?.seat ?? candidates.find(({ agent }) => {
    const api = getAgentApi(apiConfigs, agent, defaultAgent);
    return hasModelApi(api);
  })?.seat;
}

export function createModelChat({ request, publish }) {
  const pending = new Set();
  return {
    async ask(text) {
      const controller = new AbortController();
      pending.add(controller);
      try {
        const reply = await request(text, () => !controller.signal.aborted, controller.signal);
        if (reply && !controller.signal.aborted) publish(reply);
      } catch (error) {
        if (!controller.signal.aborted) console.warn('牌桌聊天请求失败：', error.message);
      } finally {
        pending.delete(controller);
      }
    },
    cancel() {
      for (const controller of pending) controller.abort();
      pending.clear();
    },
  };
}

export async function requestModelTurn({ game, agent, defaultAgent, name, speakers, rules, table, hand, log, isCurrent, validateAction, signal: ownerSignal, chat, retryHint = '', extraInfo }) {
  if (!agent || (!chat && (!table || !hand)) || !isCurrent() || ownerSignal?.aborted) return null;
  const { apiConfigs, presets, generalSettings, infoBlocks } = settingsStore.get();
  const api = getAgentApi(apiConfigs, agent, defaultAgent);
  const updateOutput = beginModelOutput(game, agent.id);
  if (!hasModelApi(api)) {
    updateOutput({ status: chat ? '未发送聊天请求' : '使用本地 AI', error: '尚未配置可用的 API 地址和模型。' });
    return null;
  }
  const controller = new AbortController();
  const signal = controller.signal;
  const abortFromOwner = () => controller.abort();
  ownerSignal?.addEventListener('abort', abortFromOwner, { once: true });
  if (ownerSignal?.aborted) abortFromOwner();
  const untrack = trackModelRequest(game, agent.id, controller, chat ? 'chat' : 'turn');
  const preset = presets.find((item) => item.id === (agent.presetId || defaultAgent?.presetId));
  const lastAttempt = generalSettings.retryEnabled === false ? 0 : generalSettings.retryCount;
  let feedback = '';
  try {
    const endpoint = apiUrl(api);
    const tool = api.toolCallingEnabled === true || geminiOnlyToolEnabled(api) ? tableTool(game, chat) : null;
    const prompt = await untilAborted(signal, () => promptFor({ game, agent, name, speakers, rules, table, hand, log, preset, customInfo: infoBlocks, chat, extraInfo, tool }));
    for (let attempt = 0; attempt <= lastAttempt && isCurrent() && !signal?.aborted; attempt += 1) {
      let raw = '', calls = [];
      try {
        updateOutput({ status: `正在请求（第 ${attempt + 1}/${lastAttempt + 1} 次）` });
        const messages = feedback ? [...prompt, { role: 'user', content: feedback }] : prompt;
        const headers = apiHeaders(api, endpoint);
        const body = modelRequestBody(api, messages, tool);
        const response = await untilAborted(signal, () => fetchModelApi(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal }));
        if (!response.ok) throw new Error(`模型接口返回 HTTP ${response.status}。`);
        await untilAborted(signal, () => readModelResponse(response, api, (text) => { raw = text; }, tool ? (value) => { calls = value; } : undefined));
        if (signal?.aborted || !isCurrent()) return null;
        if (tool && calls.length) raw = JSON.stringify(calls, null, 2);
        const payload = tool ? readTableToolArguments(calls, tool.name) : raw;
        const result = readReply(payload, agent.id, speakers, validateAction, chat);
        updateOutput({ text: raw, error: '', status: chat ? '聊天回复' : '校验通过' });
        return result;
      } catch (error) {
        if (signal?.aborted || !isCurrent()) return null;
        if (tool && calls.length) raw = JSON.stringify(calls, null, 2);
        updateOutput({ ...(raw ? { text: raw } : {}), error: error.message,
          status: attempt < lastAttempt ? `第 ${attempt + 1} 次失败，准备重试` : (chat ? '聊天请求失败' : '请求失败，使用本地 AI') });
        console.warn(`[${game}] ${chat ? '模型聊天' : '模型动作'}第 ${attempt + 1} 次失败：${error.message}`);
        feedback = chat
          ? `上一份聊天回复无效：${error.message} ${tool ? '请只重新调用一次 submit_chat。' : '请只重新提交含 messages 的 JSON。'}`
          : `上一份回复未执行：${error.message}${retryHint ? ` ${retryHint}` : ''} ${tool ? '请在同一局面重新调用一次 submit_action，不要解释。' : '请在同一局面重新提交完整 JSON，不要解释。'}`;
        if (attempt < lastAttempt) await waitForRetry(generalSettings.retryIntervalMs, signal);
      }
    }
  } catch (error) {
    if (!signal?.aborted && isCurrent()) {
      updateOutput({ status: chat ? '聊天请求失败' : '请求失败，使用本地 AI', error: error.message });
      console.warn(`[${game}] 模型动作未执行：${error.message}`);
    }
  } finally {
    if (signal?.aborted || !isCurrent()) {
      const manual = signal.aborted && !ownerSignal?.aborted && isCurrent();
      updateOutput({ status: chat ? '聊天请求已取消' : manual ? '已停止等待，使用本地 AI' : '回合已取消' });
    }
    ownerSignal?.removeEventListener('abort', abortFromOwner);
    untrack();
  }
  return null;
}

function untilAborted(signal, task) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => {
      if (signal.aborted) throw signal.reason;
      return task();
    }).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function waitForRetry(ms, signal) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

// 只有动作真正提交成功后才记录对白，避免失败或重试的回复留下台词。
export function publishModelMessages(state, reply) {
  const messages = reply?.messages ?? [];
  for (const { seat, text } of messages) recordTableEvent(state, { type: 'speech', seat, text });
  return messages;
}
