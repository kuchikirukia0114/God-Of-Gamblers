# API 渠道配置

在「设置 → API 配置」打开卡片，选渠道、填写 URL／Key／模型 ID，再在 Agent 卡绑定。老卡没有渠道字段时按 OpenAI Chat Completions 读取，不改原来的地址、模型或绑定。可点「连接」拉列表，再到「模型列表」选择；服务不提供列表时，直接填写模型 ID。

| 渠道 | 地址填写 | 认证 |
| --- | --- | --- |
| OpenAI Chat Completions | 兼容服务基址或完整 `/chat/completions` 端点；OpenRouter 可填 `https://openrouter.ai/api/v1` | Bearer Key；无鉴权的本地服务可留空 |
| OpenAI Responses | 可留空使用官方 `https://api.openai.com/v1`，也可填兼容服务基址或 `/responses` | Bearer Key |
| Claude Messages | 可留空使用官方 `https://api.anthropic.com/v1`，也可填兼容服务基址或 `/messages` | `x-api-key`；卡片「最大输出 Token」填正整数（默认 4096），这是 Claude 请求必填字段，不是等待时限 |
| Gemini generateContent · AI Studio | 可留空使用 `https://generativelanguage.googleapis.com/v1beta` | Google API Key |
| Gemini generateContent · Vertex AI | 填实际项目和地区的 Vertex 地址，如 `https://us-central1-aiplatform.googleapis.com/v1/projects/项目ID/locations/us-central1/publishers/google` | Key 栏填已取得的 OAuth Access Token，不接收服务账号私钥 JSON，也不会自动刷新令牌 |

用「进场.bat」启动游戏。所有 API 卡（包括已保存的旧卡）统一经同源本地代理发送，不用另外设置连接方式，也不依赖 API 允许浏览器跨域（CORS）。若 BAT 已在运行，先关闭旧启动窗口，再重新打开，这样本地服务才会加载代理。代理转发拉模型和生成请求，保留流式响应；不记录 Key，也不向其他网页开放。API 重定向到不同站点时不会替你转发密钥，请直接填最终地址。

平台不提供模型列表时可手填模型 ID。代理只解决跨域，不会修复上游鉴权或模型名错误。Key 保存在当前浏览器的设置中，使用代理时由本地服务转给你配置的 API。

DeepSeek 在 OpenAI Chat 渠道开启专用选项后才发送 `thinking`，思考开启时附 `reasoning_effort`。只建议对明确支持这些字段的 DeepSeek 端点打开。没有移植 SillyPhone 的酒馆代理、分卷／链式传输、签名回放或 Gemini 安全等级设置。

## Gemini 防截断（Only Tool）

在 Gemini 渠道的 API 卡「配置」中开启「防截断（Only Tool）」。开启后会强制使用本次的牌桌工具，不用再开通用「工具调用」，不会执行正文里的 JSON。遇到 `MAX_TOKENS`、无效工具调用，或流式回复未收到 `STOP` 或 `[DONE]` 就结束，会丢弃本次回复并按通用设置重试。重试使用原局面重新请求，不拼接截断的参数，也不回放 Gemini 签名。这个模式不能解除上游 Token 上限。

## 工具调用（可选）

在 API 卡的「配置」中开启「工具调用」。旧卡默认关闭，继续收普通 JSON。开启后，五桌只允许用一次 `submit_action` 提交 `action` 与可选的 `messages`；斗地主和 UNO 的独立聊天请求只允许用 `submit_chat` 提交 `messages`。工具参数沿用原有规则校验；工具名不符、多次调用、参数不合法都不会推进牌局，按已有设置重试或回到本地 AI。

四种渠道都适配了普通与流式工具回复，但还需要所选模型及中转支持函数调用（包括指定工具）。若接口不支持，关闭工具调用即可回到普通 JSON。不引入 MCP，不回放工具调用、工具结果或 Gemini 思考签名。
