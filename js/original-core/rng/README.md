# core/rng —— 可播种随机

**项目内禁止使用 `Math.random()`**，所有随机都必须走这里。

原因只有一个：**牌局要可复现**。
出了问题把种子贴出来就能重放同一副牌；将来做联机时两端也能算出同一个结果。

---

## API

```js
const rng = ctx.get('rng');

rng.next()               // [0, 1) 浮点
rng.int(52)              // 整数 [0, 52)
rng.between(1, 6)        // 整数 [1, 6] 闭区间
rng.float(0.8, 1.2)      // 浮点 [0.8, 1.2)
rng.bool(0.3)            // 30% 概率 true

rng.pick(arr)                       // 等概率取一个
rng.weighted(items, (x) => x.w)     // 按权重取一个
rng.sample(arr, 3)                  // 不重复抽 3 个
rng.shuffle(arr)                    // 原地洗牌（Fisher–Yates）
rng.shuffled(arr)                   // 洗牌但不改原数组
rng.gaussian(1200, 300)             // 正态分布（NPC 思考时长这类用它更自然）
```

## 子流（重要）

```js
const deckRng = rng.fork('deck');      // 洗牌专用
const aiRng   = rng.fork('ai.seat2');  // AI 抖动专用
```

子流的种子只由 **父种子 + 标签** 决定，**与父流已经消耗了多少次无关**。

> 这条性质很关键：改了 AI 的实现导致它多取了几次随机数，
> 牌序**不会**跟着变。否则每次调 AI 都要重新对一遍牌，没法调试。

## 复现一局

```
http://127.0.0.1:8888/?seed=debug-42
```

或者运行时：

```js
__casino.get('rng').reseedSession('debug-42');
```

## 存档 / 回放断点

```js
const snap = rng.getState();   // { state: [4 个 uint32], calls }
rng.setState(snap);            // 从断点继续，后续序列完全一致
```

## 算法

```
种子  --fnv1a--> uint32  --splitmix32 ×4--> 四元状态  --xorshift128--> 序列
```

全整数运算，跨平台逐位一致；状态只有 4 个数字，塞进存档很便宜。
