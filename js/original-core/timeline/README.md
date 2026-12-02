# core/timeline —— 动画时间轴

**项目内不允许自己写 `requestAnimationFrame`**，所有动画走这里。

好处：统一调速、统一暂停、统一中断、全局只占一个 rAF。

## 四个原语

```js
timeline.tween({ target, to, duration, ease })   // 单个补间
timeline.wait(200)                               // 等待
timeline.seq([a, b, c])                          // 依次
timeline.par([a, b, c])                          // 并行
```

任意嵌套。一轮发牌：

```js
await timeline.seq([
  timeline.par([dealTo(0), dealTo(1), dealTo(2)]),
  timeline.wait(200),
  flipDealerCard(),
]);
```

## 两种用法

```js
// A. 属性插值
await timeline.tween({
  target: card.position,
  to: { x: 1.2, y: 0.02, z: -0.4 },
  duration: 420,
  ease: 'outCubic',
});

// B. 纯回调（驱动 three.js 四元数、材质参数这类不能直接插值的东西）
await timeline.drive(600, (t) => {
  camera.quaternion.slerpQuaternions(qFrom, qTo, t);
});
```

## 句柄

所有接口返回的都是既可 `await`、又可 `.kill()` 的句柄：

```js
const anim = timeline.tween({ ... });
anim.kill();       // 当场停住，保持当前位置
anim.kill(true);   // 直接跳到终点（「跳过动画」按钮用这个）
await anim;
```

> 为什么不直接返回 Promise：Promise 没地方挂 `kill()`。

## 缓动

```
linear
inQuad     outQuad     inOutQuad
inCubic    outCubic    inOutCubic
inQuart    outQuart    inOutQuart
inSine     outSine     inOutSine
inExpo     outExpo
inCirc     outCirc
inBack     outBack     inOutBack
outElastic outBounce
```

选型建议：

| 场景 | 缓动 |
|---|---|
| 发牌飞行 | `outCubic` / `outQuart` |
| 翻牌 | `inOutCubic` |
| 筹码落堆 | `outBack`（小幅回弹，有重量感）|
| 镜头运镜 | `inOutQuad`（平稳不晕）|
| UI 弹出 | `outBack` |

## 全局控制

```js
timeline.killAll();        // 切场景 / 重开一局
timeline.killAll(true);    // 全部直接完成
timeline.pause();
timeline.resume();
timeline.setSpeed(2);      // 2 倍速
```

速度也受 `config` 的 `ui.animSpeed` 控制，玩家在设置里改即时生效。

## 切后台保护

标签页切走再回来，dt 可能是好几秒。时钟把单帧 dt **封顶在 100ms**，
否则所有动画会在回来的那一帧直接闪到终点。
