import { toolRequestFields, collectToolCalls } from './model-tools.mjs';

export const API_CHANNELS = {
  openai: { label: 'OpenAI Chat Completions', endpoint: 'chat/completions' },
  'openai-responses': { label: 'OpenAI Responses', endpoint: 'responses', url: 'https://api.openai.com/v1' },
  'claude-messages': { label: 'Claude Messages', endpoint: 'messages', url: 'https://api.anthropic.com/v1' },
  gemini: { label: 'Gemini generateContent', url: 'https://generativelanguage.googleapis.com/v1beta' },
};
export const DEFAULT_CLAUDE_TOKENS = 4096;
export const normalizeChannel = (value) => Object.hasOwn(API_CHANNELS, value) ? value : 'openai';
const channel = (api) => normalizeChannel(api.sourceType);
export const geminiOnlyToolEnabled = (api) => channel(api) === 'gemini' && api.antiTruncationEnabled === true;
const vertex = (url) => /(?:^|[.-])aiplatform\.googleapis\.com$/i.test(url.hostname);

export function apiUrl(api, models = false) {
  const type = channel(api);
  const raw = String(api.url || '').trim() || API_CHANNELS[type].url;
  if (!raw) throw new Error('请填写 API 地址。');
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('API 地址须为 HTTP(S)，不能在网址里填写账号密码。');
  url.hash = '';
  let path = url.pathname.replace(/\/+$/, '');
  if (type === 'gemini') {
    path = path.replace(/\/models(?:\/[^/]+:(?:streamGenerateContent|generateContent))?$/i, '');
    if (!path) path = vertex(url) ? '/v1/publishers/google' : '/v1beta';
    if (vertex(url) && !/\/publishers\/[^/]+$/i.test(path)) path += '/publishers/google';
    if (models) {
      url.pathname = `${path}/models`;
      if (url.searchParams.get('alt') === 'sse') url.searchParams.delete('alt');
    } else {
      const name = String(api.model || '').trim().replace(/^models\//i, '');
      if (!name) throw new Error('请填写模型 ID。');
      const stream = api.streamModeEnabled !== false;
      url.pathname = `${path}/models/${encodeURIComponent(name)}:${stream ? 'streamGenerateContent' : 'generateContent'}`;
      if (stream) url.searchParams.set('alt', 'sse');
      else if (url.searchParams.get('alt') === 'sse') url.searchParams.delete('alt');
    }
  } else {
    const suffix = API_CHANNELS[type].endpoint;
    const known = /\/(?:chat\/completions|responses|messages|models)$/i;
    if (known.test(path)) path = path.replace(known, '');
    else if (!/\/v\d+(?:beta\d*|alpha\d*)?$/i.test(path)) path += '/v1';
    url.pathname = `${path}/${models ? 'models' : suffix}`;
  }
  return url;
}

export function apiHeaders(api, url, models = false) {
  const type = channel(api);
  const key = String(api.key || '').trim();
  const headers = { Accept: 'application/json' };
  if (!models) headers['Content-Type'] = 'application/json';
  if (type === 'claude-messages') {
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    if (key) headers['x-api-key'] = key;
  } else if (key) {
    if (type === 'gemini' && !vertex(url)) headers['x-goog-api-key'] = key;
    else headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export const hasModelApi = (api) => Boolean(String(api?.model || '').trim()
  && (String(api?.url || '').trim() || API_CHANNELS[channel(api)].url));

export function parseModelList(data, api) {
  const rows = channel(api) === 'gemini' ? data?.models ?? data?.publisherModels : data?.data;
  return Array.isArray(rows) ? [...new Set(rows.filter((row) => !Array.isArray(row?.supportedGenerationMethods)
    || row.supportedGenerationMethods.includes('generateContent'))
    .map((row) => String(row?.id || row?.name || '').trim().replace(/^.*\/models\/|^models\//, '')).filter(Boolean))] : [];
}

function mergeTurns(rest) {
  const result = [];
  for (const entry of rest) {
    if (result.at(-1)?.role === entry.role) result.at(-1).content += `\n\n${entry.content}`;
    else result.push({ ...entry });
  }
  return result;
}

export function modelRequestBody(api, messages, tool) {
  const type = channel(api);
  const tools = toolRequestFields(type, tool);
  const model = String(api.model || '').trim();
  const stream = api.streamModeEnabled !== false;
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const rest = messages.filter((m) => m.role !== 'system');
  const params = {};
  if (api.sendTemperature && String(api.temperature ?? '').trim() && Number.isFinite(Number(api.temperature))) params.temperature = Number(api.temperature);
  if (api.sendTopP && String(api.topP ?? '').trim() && Number.isFinite(Number(api.topP))) params.top_p = Number(api.topP);
  if (type === 'openai-responses') return { model, input: rest, ...(system ? { instructions: system } : {}), stream, ...params, ...tools };
  if (type === 'claude-messages') {
    const max = Number(api.maxOutputTokens);
    return { model, messages: mergeTurns(rest), ...(system ? { system } : {}),
      max_tokens: Number.isSafeInteger(max) && max > 0 ? max : DEFAULT_CLAUDE_TOKENS, stream, ...params, ...tools };
  }
  if (type === 'gemini') return {
    ...tools,
    contents: mergeTurns(rest).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    ...(Object.keys(params).length ? { generationConfig: {
      ...(params.temperature == null ? {} : { temperature: params.temperature }),
      ...(params.top_p == null ? {} : { topP: params.top_p }),
    } } : {}),
  };
  return { model, messages, stream, ...params, ...tools, ...(api.deepseekEnabled ? {
    thinking: { type: api.deepseekThinkingEnabled ? 'enabled' : 'disabled' },
    ...(api.deepseekThinkingEnabled ? { reasoning_effort: api.deepseekReasoningEffort === 'max' ? 'max' : 'high' } : {}),
  } : {}) };
}

function plainText(data, type, stream) {
  if (type === 'openai-responses') {
    if (stream) return data.type === 'response.output_text.delta' ? data.delta : '';
    return data.output_text ?? (data.output ?? []).filter((item) => item.type === 'message')
      .flatMap((item) => item.content ?? []).filter((part) => part.type === 'output_text').map((part) => part.text).join('');
  }
  if (type === 'claude-messages') {
    if (stream) return data.type === 'content_block_delta' && data.delta?.type === 'text_delta' ? data.delta.text
      : data.type === 'content_block_start' && data.content_block?.type === 'text' ? data.content_block.text : '';
    return (data.content ?? []).filter((part) => part.type === 'text').map((part) => part.text).join('');
  }
  if (type === 'gemini') return (data.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? '').join('');
  return stream ? data.choices?.[0]?.delta?.content : data.choices?.[0]?.message?.content;
}

export async function readModelResponse(response, api, onText, onTools) {
  const type = channel(api);
  const onlyTool = geminiOnlyToolEnabled(api);
  let stopped = false;
  const inspectGeminiFinish = (data) => {
    if (!onlyTool) return;
    const blocked = data?.promptFeedback?.blockReason;
    if (blocked && blocked !== 'BLOCK_REASON_UNSPECIFIED') throw new Error(`Gemini 未生成工具回复（${blocked}）。`);
    const reason = data?.candidates?.[0]?.finishReason;
    if (!reason || reason === 'FINISH_REASON_UNSPECIFIED') return;
    if (reason === 'STOP') { stopped = true; return; }
    if (reason === 'MAX_TOKENS') throw new Error('Gemini 输出达到 Token 上限（MAX_TOKENS），本次工具调用未执行。');
    if (reason === 'MALFORMED_FUNCTION_CALL') throw new Error('Gemini 返回了不完整或无效的工具调用（MALFORMED_FUNCTION_CALL）。');
    throw new Error(`Gemini 未正常完成工具回复（${reason}）。`);
  };
  const calls = new Map();
  const capture = (data, stream) => {
    if (!onTools) return;
    collectToolCalls(type, data, stream, calls);
    onTools([...calls.values()]);
  };
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    const data = await response.json().catch(() => { throw new Error('模型接口返回了无法读取的响应。'); });
    if (data?.error) throw new Error('模型接口返回错误。');
    const text = Array.isArray(data) && type === 'gemini' ? data.map((item) => plainText(item, type, false)).join('') : plainText(data, type, false);
    onText(typeof text === 'string' ? text : '');
    for (const item of Array.isArray(data) && type === 'gemini' ? data : [data]) {
      capture(item, false);
      inspectGeminiFinish(item);
    }
    return;
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('模型接口没有返回流式内容。');
  const decoder = new TextDecoder();
  let pending = '', text = '', eventLines = [];
  function consume() {
    const raw = eventLines.join('\n');
    eventLines = [];
    if (!raw) return false;
    if (raw === '[DONE]') return true;
    let event;
    try { event = JSON.parse(raw); }
    catch (error) {
      if (onlyTool) throw new Error('Gemini 流式事件不是完整 JSON，本次工具调用未执行。');
      throw error;
    }
    if (event.error || ['error', 'response.failed', 'response.incomplete'].includes(event.type)) throw new Error('模型接口返回流式错误或未完整输出。');
    capture(event, true);
    const delta = plainText(event, type, true);
    if (typeof delta === 'string' && delta) { text += delta; onText(text); }
    inspectGeminiFinish(event);
    return false;
  }
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      if (done && pending) lines.push(pending);
      for (const raw of lines) {
        const line = raw.replace(/\r$/, '');
        if (line.startsWith('data:')) eventLines.push(line.slice(5).trimStart());
        else if (!line && consume()) return;
      }
      if (done) {
        const completed = consume();
        if (onlyTool && !completed && !stopped) throw new Error('Gemini 流式回复在正常结束前中断，未收到 STOP 或结束标记。');
        return;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
