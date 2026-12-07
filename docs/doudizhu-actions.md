# 斗地主：AI 动作和台词

## 怎么启用

先在「设置 → API 配置」选择[API 渠道](./api-channels.md)，填写模型和需要的 API Key，再到「Agent 配置 → 斗地主」给对家或右家绑定 API（也可以继承该游戏的「默认」卡）。只给一个角色接模型时，注意不要给其他角色留下可用的默认 API。地址和模型没有配齐的席位继续用本地 AI。

游戏直接从浏览器发请求，接口需允许跨域。请求跟随 API 的流式开关。绑定预设后只发送启用的块（包括主聊天及匹配的世界书条目），不会补回关闭或删掉的块；未绑定预设才自动提供基础局面。独立的「牌桌记录」信息块按发生顺序混排本局动作和公开发言，不再另外附聊天块。不要在公开台词说出未公开的牌。

## 回复长什么样

地主出对 9，赫敏想接对 J：

```json
{
  "action": {"actor": "dz-hermione", "type": "play", "cards": ["SJ", "HJ"]},
  "messages": [{"speaker": "dz-hermione", "text": "这对我来接。"}]
}
```

`actor` 是本次出手角色的固定 ID，以请求给出的为准。`messages` 可以是 `[]`，也可以写多个在桌角色的台词，不限制条数或长度。出牌动作始终属于本次出手人。只有动作成功后才记录并显示台词。

| 阶段 | `action.type` | 还要填什么 |
|---|---|---|
| 叫地主 | `call_landlord` / `decline_call` | 无。三家不叫就重新发牌。 |
| 出牌 | `play` | `cards`：原样填写自己手中的牌号，例如 `["SJ", "HJ"]`。游戏不先限制候选列表。 |
| 出牌 | `pass` | 无。自由领出不能过。 |

## 报错与修改位置

例如同一张牌填两次，游戏会回「同一张牌不能重复提交」；自由领出回 `pass`，会收到「自由领出不能 pass，请从手牌选一组牌」。打开通用设置里的自动重试后，模型会收到具体原因，并重新交一份完整 JSON。游戏不设固定请求时限；接口返回错误或动作校验失败时按设置重试，重试用尽才由本地 AI 接手。旧回合或重开后的回复不会落到新一局。

- 改动作名、提示说明、合法性报错：[`js/doudizhu/model-actions.js`](../js/doudizhu/model-actions.js)。
- 改实际叫牌、牌型、过牌规则：[`js/doudizhu/rules.mjs`](../js/doudizhu/rules.mjs)；改叫牌与出牌动画衔接、台词显示：[`js/doudizhu/app.js`](../js/doudizhu/app.js)。
- 改牌桌和手牌内容：[`js/doudizhu/info-blocks.js`](../js/doudizhu/info-blocks.js)；改输出格式、API 请求、通用报错与重试：[`js/core/model-turn.js`](../js/core/model-turn.js)。
