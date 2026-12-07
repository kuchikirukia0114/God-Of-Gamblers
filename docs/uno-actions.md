# UNO：AI 动作和台词

在「设置 → API 配置」选择[API 渠道](./api-channels.md)，填写模型和需要的 API Key，再到「Agent 配置 → UNO」给对手绑定 API。未配置角色沿用本地 AI；如果配置了 UNO 的「默认」卡，未单独配置 API 的角色也会继承。浏览器必须能跨域访问该地址；请求跟随 API 配置中的流式开关。

## 回复示例

假设罗恩手牌显示 `万能牌 #101`，他想出这张并选蓝：

```json
{
  "action": {"actor": "uno-ron", "type": "play", "cardId": 101, "color": "blue"},
  "messages": [{"speaker": "uno-ron", "text": "我换成蓝色。"}]
}
```

`actor`、`speaker` 用请求给出的固定角色 ID。一次只执行一个动作，台词可为空数组，也可以包含多名在桌角色，不限制条数或长度。动作成功后才显示台词；下一位角色在自己的回合可以接话，不额外轮询全桌。模型从独立的牌桌记录块读取按发生顺序混排的动作与公开对白；手牌块只包含自己的牌。

| `action.type` | 需要填写 | 什么时候用 |
|---|---|---|
| `play` | `cardId` 是 `#` 后的数字；普通万能牌、万能加牌等要加 `color` | 出手牌里合法的一张。叠罚抽也用 `play`，由规则核对门槛。色轮不由出牌者选色。 |
| `play`（No Mercy 的 7） | `cardId`，另加 `swapTarget`（仍在场的其他座位号，如 `2`） | 出 7 且还有手牌时交换；打出最后一张直接获胜时不要求目标。 |
| `draw` | 无 | 普通回合摸牌。待罚抽不是普通摸牌；没有牌可叠时由游戏自动罚抽。 |
| `end_after_draw` | 无 | 刚摸到可出的牌，但选择不打它。 |
| `choose_roulette_color` | `color`: `red` / `yellow` / `green` / `blue` | 只给轮到色轮选色的受罚者。之后自动翻抽，不另提动作。 |

## 重试与修改位置

比如万能牌忘了选色，模型收到「这张万能牌必须指定合法的 color」；摸过了又想摸，则收到「当前不能普通摸牌」。开启通用设置的自动重试后，模型按错误原因重交完整 JSON。游戏不设固定请求时限；接口返回错误或动作校验失败时按设置重试，重试用尽才由本地 AI 接手。重开的旧回复不执行。

- 改动作、提示和校验：[`js/uno/model-actions.js`](../js/uno/model-actions.js)。改实际摸牌、叠罚和结算规则：[`js/uno/rules.mjs`](../js/uno/rules.mjs)。
- 改 AI 回合调度和台词显示：[`js/uno/app.js`](../js/uno/app.js)。改牌号、箭头与信息块：[`js/uno/info-blocks.js`](../js/uno/info-blocks.js)。
- 改通用输出、重试、请求：[`js/core/model-turn.js`](../js/core/model-turn.js)。绑定预设后只发送启用的块，支持主聊天及匹配的世界书条目，不补回关闭或删掉的块。没有绑定预设时才自动提供基础局面。
