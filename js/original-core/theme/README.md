# core/theme —— 主题系统

一份主题同时服务三个消费方：

```
CSS 变量   --cs-color-felt         ← UI 层
JS 色板    theme.get().color.felt  ← three.js 材质 / Canvas 绘制
事件       theme:changed           ← 需要重建资源的模块
```

## API

```js
theme.get()                  // 当前主题对象
theme.use('classic-green')
theme.onChange((next, prev) => {})
theme.register(themeObject)  // 运行时注册新主题
theme.list()                 // [{ id, name }]
```

## 主题对象结构

```js
{
  id, name,
  color:    { felt, feltDark, wood, brass, lamp, card, suitRed, text, ... },
  light:    { lampColor, lampIntensity, ambientColor, ... },   // three.js 灯光
  material: { felt: 'felt', wood: 'wood', ... },               // 对应 assets/textures/ 目录名
  cards:    { face: 'ornate', back: 'red' },
  tint:     { carpet: null },
}
```

## 命名转换

```
color.feltDark  →  --cs-color-felt-dark
color.suitRed   →  --cs-color-suit-red
```

只下发 `color` 分组。`light` / `material` 是给 three.js 用的，CSS 用不着。

## 与 config 双向同步

```
设置面板改 config('ui.theme')  →  theme.use()
代码调 theme.use()             →  回写 config('ui.theme')
```

存档里的主题 id 如果已经不存在（比如删了某个主题），会自动回退到 `classic-green`，不会启动失败。
