# core/assets —— 资源加载

## 两条原则

### 1. 调用方不知道文件名

```js
await assets.texture('felt');       // ✓ 语义 id
await assets.image('textures/felt/color.webp');  // ✗ 别这么写
```

文件路径全部写在 `assets/manifest.json` 里。换素材只需重新烘焙，代码一行不改。

### 2. 缺资源不崩

图片缺失 → 棋盘格占位图 + 控制台 warn + `assets:missing` 事件。
**不会抛异常**，不会白屏。

法线贴图的兜底是 `#8080ff`（不扰动法线），
ARM 的兜底是 `#ffcc00`（AO=1 / 粗糙=0.8 / 金属=0）。
随便给黑图会让整个表面看起来比没贴图还难看。

**但「可选素材没有」不等于「缺资源」。**
肖像就是可选的 —— `portrait()` 会先查 manifest 里的清单，
不在清单里就直接返回程序化占位，不发注定 404 的请求，
也不往 `missing()` 里塞噪音。否则用户还没传肖像时，
自检面板会红一大片，把真正的问题淹掉。

## API

```js
// 语义层
await assets.cardAtlas()          // { image, meta }
await assets.cardBack('red')
await assets.texture('felt')      // { color, normal, arm }
await assets.portrait('knight')
assets.portraitIds()              // 已烘焙的肖像 id；空数组 = 全部程序化
assets.soundVariants('card.deal') // ['sound/cards/card-slide-1.ogg', ...]
assets.soundIds()
assets.envHdriUrl()               // HDRI 的完整 URL，或 null
assets.envMinTier()               // 'medium' —— 低于这档就别加载

// 通用层
await assets.image(rel)
await assets.bitmap(rel)          // ImageBitmap，大图集用
await assets.json(rel, fallback)
await assets.buffer(rel)          // ArrayBuffer

// 预热
await assets.preload([
  () => assets.cardAtlas(),
  () => assets.texture('felt'),
], (ratio) => bar.style.width = `${ratio * 100}%`);

assets.missing()                  // 已知缺失清单
```

## 缓存的是 Promise，不是结果

```js
assets.texture('felt');   // 同一帧内调 10 次
assets.texture('felt');   // 只会发 1 次网络请求
```

如果缓存结果，第一次请求还没回来时的并发调用会各自发一次请求。
加载失败则不缓存，留出重试余地。

## 不负责的事

把图变成 `THREE.Texture` 是 `stage3d` 的事。
本模块不 import three，保持与渲染器无关。

HDRI 同理：`envHdriUrl()` 只给 URL，不给数据。
`.hdr` 是浮点格式，必须用 three 的 `RGBELoader` 解析，
在这里读了也没法用，反而把 three 的依赖漏进 core 层。
