const string = { type: 'string' };
const integer = { type: 'integer' };
const strings = { type: 'array', items: string };
const actionFields = {
  holdem: { to: integer }, blackjack: { amount: integer },
  doudizhu: { cards: strings }, uno: { cardId: integer, color: string, swapTarget: integer },
  mahjong: { tile: string, tiles: strings },
};

export function tableTool(game, chat) {
  return {
    name: chat ? 'submit_chat' : 'submit_action',
    description: chat ? '提交公开台词，不执行任何游戏动作。' : '提交当前角色的一个合法游戏动作及可选公开台词。',
    parameters: {
      type: 'object',
      required: chat ? ['messages'] : ['action'],
      properties: {
        ...(chat ? {} : { action: { type: 'object', required: ['actor', 'type'], properties: { actor: string, type: string, ...actionFields[game] } } }),
        messages: { type: 'array', items: { type: 'object', required: ['speaker', 'text'], properties: { speaker: string, text: string } } },
      },
    },
  };
}

export function toolRequestFields(channel, tool) {
  if (!tool) return {};
  const { name, description, parameters } = tool;
  if (channel === 'openai-responses') return {
    tools: [{ type: 'function', name, description, parameters, strict: false }],
    tool_choice: { type: 'function', name }, parallel_tool_calls: false,
  };
  if (channel === 'claude-messages') return {
    tools: [{ name, description, input_schema: parameters }],
    tool_choice: { type: 'tool', name, disable_parallel_tool_use: true },
  };
  if (channel === 'gemini') return {
    tools: [{ functionDeclarations: [{ name, description, parameters }] }],
    toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [name] } },
  };
  return {
    tools: [{ type: 'function', function: { name, description, parameters } }],
    tool_choice: { type: 'function', function: { name } },
  };
}

// 新窗口只读取工具参数，不回放上轮调用或 Gemini 签名。
export function collectToolCalls(channel, data, stream, calls) {
  const put = (key, name, args, append = false) => {
    const prior = calls.get(key) ?? { name: '', arguments: '' };
    const value = typeof args === 'string' ? args : args == null ? undefined : JSON.stringify(args);
    calls.set(key, {
      name: name || prior.name,
      arguments: value == null ? prior.arguments : append ? prior.arguments + value : value,
    });
  };
  if (channel === 'gemini') {
    for (const part of data.candidates?.[0]?.content?.parts ?? []) {
      const call = part.functionCall;
      if (call && !part.thought) put(call.id ? `id:${call.id}` : `part:${calls.size}`, call.name, call.args);
    }
  } else if (channel === 'claude-messages') {
    if (!stream) (data.content ?? []).forEach((item, index) => {
      if (item.type === 'tool_use') put(index, item.name, item.input);
    });
    else if (data.type === 'content_block_start' && data.content_block?.type === 'tool_use') {
      const { name, input } = data.content_block;
      put(data.index, name, input && Object.keys(input).length ? input : '');
    } else if (data.type === 'content_block_delta' && data.delta?.type === 'input_json_delta') {
      put(data.index, '', data.delta.partial_json, true);
    }
  } else if (channel === 'openai-responses') {
    const output = !stream ? data.output : data.type === 'response.completed' ? data.response?.output : null;
    if (output) output.forEach((item, index) => {
      if (item.type === 'function_call') put(index, item.name, item.arguments);
    });
    else if (data.item?.type === 'function_call' && ['response.output_item.added', 'response.output_item.done'].includes(data.type)) {
      put(data.output_index, data.item.name, data.item.arguments);
    } else if (data.type === 'response.function_call_arguments.delta') put(data.output_index, '', data.delta, true);
    else if (data.type === 'response.function_call_arguments.done') put(data.output_index, data.name, data.arguments);
  } else {
    const choice = data.choices?.[0];
    const items = stream ? choice?.delta?.tool_calls : choice?.message?.tool_calls;
    (items ?? []).forEach((item, i) => put(stream ? item.index ?? i : i, item.function?.name, item.function?.arguments, stream));
  }
}

export function readTableToolArguments(calls, name) {
  if (calls.length !== 1 || calls[0].name !== name) throw new Error(`必须且只能调用一次 ${name}。`);
  const raw = calls[0].arguments;
  let args;
  try { args = JSON.parse(raw); } catch { throw new Error(`${name} 的参数不是有效 JSON。`); }
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error(`${name} 的参数必须是 JSON 对象。`);
  const allowed = name === 'submit_chat' ? ['messages'] : ['action', 'messages'];
  if (Object.keys(args).some((key) => !allowed.includes(key))) throw new Error(`${name} 只接受 ${allowed.join('、')}。`);
  return raw;
}
