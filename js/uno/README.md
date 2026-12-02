# UNO 独立原型

入口 `/uno.html`，环境预览顶栏“UNO试玩”。不接下注或正式游戏结算；顶栏仅读取共用钱包余额。

## 模块边界

- `app.js` 通过本目录的 `room.js` 创建 UNO 房间会话，不导入斗地主模块。
- `../rooms/stranger-room.js` 提供共用房间渲染，页面控件由各入口注入，不发布任何游戏全局变量。模型位于 `assets/rooms/stranger-props.glb`，不复制、不改动模型内容。
- 斗地主环境预览保留自己的 `stranger-preview.js` 适配层与 `window.__doudizhuPreview` / `__doudizhuReady`；UNO 使用 `window.__unoRoom`，对局就绪仍使用 `window.__unoReady`。
- `portrait-cards.js` 管理桌面头像；`preferences.js` 管理 UNO 模式（`standard` / `nomercy`）、牌面、画质及亮度持久化，共用设置面板“UNO 场景”分区包含原版果冻模式切换按钮（点击切换暂存外观，点击“保存”后才应用生效）。
- `players.js` 统一读取共享设置仓库：对手使用 `unoAgents` 中座位 1/2/3 的当前名字与立绘（赫敏、罗恩、德拉科，支持在 Agent 配置中修改名字、切换立绘与恢复预设），自家使用 `userProfile.name`；SKIP、换/传牌、结算、出局、胜利提示及换牌按钮不再内置角色名字，保存或恢复预设后桌面 3D 立绘与后续提示即时刷新。
- `stack-penalty.js` 创建弃牌堆上方的世界空间 Sprite（同场景深度检测、透视缩放、果冻字体与 Buff 色阶）。尚未断链的 `pendingPenalty` 常驻在 3D 弃牌堆顶牌上方，跟随最新弃牌落点，字号较初版放大 50%，不放入 HUD；断链结算、胜负和新局清除，结算“名字 +N”仍由 `cues.js` 播放。
- `audio.js` 提供果冻按钮两段式按压/回弹 WebAudio 合成音效、出牌与弹窗提示音，以及 UNO! 播报语音。
- 页面临时测试按钮、早期独立演示页（`uno-*-demo.html`、`uno-web4.html`）、旧版 2D 散图目录及未引用的 `original-table.js` 均已移除。`debug-actions.mjs` 集中管理复制手牌、强制爆牌、切换模式及弹窗预览等测试操作，通过实时上下文和显式回调接入，正常 UI 不调用它。

## 房间切换

- 设置 → 通用设置 → UNO 场景 → 房间，可选择怪奇物语·陈设版或小包间。选择暂存，关闭设置会取消；点击保存后重载页面并开始新一局。
- 小包间由 `../rooms/private-room.js` 提供共用接口，使用 `assets/rooms/private-room.glb` 与 `private-table.glb`，模型内容保持不变。UNO 根据桌面中心、尺寸和座位方向布置牌桌及固定镜头。
- 恢复默认会暂存默认房间，点击保存后才切换；牌面、画质和亮度仍实时应用。
- 小包间浏览器回归：`node tools/uno-browser-test.mjs --private`。

## 当前功能

- 标准模式：你与3个电脑，108张牌，每人7张；不叠加罚牌，+4在无当前色时使用，无挑战；抽牌后只能出新牌或保留，剩1张自动UNO。
- No Mercy 模式：168 张官方配比牌组（数字牌 80 张，含 `0` 传牌 8 张、`7` 换牌 8 张；四色功能牌 64 张；万能牌 24 张），包含罚牌叠加、轮盘选色、7换牌、0传牌、全弃、全跳过及25张淘汰等分支；牌面随模式切换。
- 玩家坐在茶几左侧沙发方向，固定眼睛位置[-1.93,1.05,0.06]，可拖动背景扭头，回正返回左侧视角。电脑牌区按新座位方向旋转排列。
- 玩家手牌由 `hand-ui.js` 显示为底部UI，按钮按卡牌ID复用，亮边为可出牌；只给新加入手牌的卡播放入场动画。支持经典SVG与现代PNG主题，同局切换不改变规则状态。
- `table3d.js` 使用 `geom.mjs` 圆角与UV工具创建0.55mm厚的3D对手背牌、抽牌堆、弃牌堆，与房间共用渲染器和深度。桌面使用原长茶几，不新增桌体、不移动家具、不清理任何桌面道具、不改GLB。
- UI手牌按钮无额外底色或边框，直接显示源图片透明圆角；合法牌通过贴合透明轮廓的光晕提示。
- 三家电脑手牌悬空于桌面上方约28cm，倾成立牌，背面朝牌桌内侧。抽牌堆放在桌面中央附近，弃牌在中央偏玩家一侧（局部z约0.22m）小范围随机散落；按卡牌ID保存落点和旋转，状态刷新不重新随机。
- 发牌/补牌采用串行队列：3D牌每张280ms，UI牌每张220ms（初始260ms），前张完成后才启动下一张；未轮到的新牌隐藏。玩家出牌起点保存为移除前的UI位置，并在同一次3D同步中飞向弃牌区，删除旧的重复飞牌路径。当前开局顺序为先电脑牌再玩家UI牌，并非四家轮流发。
- 动画同步已重写：静止牌不参与动画；已有手牌重排只平滑移动，不抛起；只有进入新区域的单牌使用弧线。玩家出牌从UI位置投影到3D后飞向弃牌区，抽牌从牌堆投影位置进入UI。
- 动画及转头期间重画、空闲停止，房间不重新加载；静态阴影缓存，牌体不投射动态阴影。无双层渲染或设备帧率保证。
- 新开局清空UI并取消旧动画和电脑计时器。贴图缓存共享，桌面弃牌完整保留已打出的牌面叠放，不再中途清理底牌。
- 用户牌面及房间授权信息待补充；包含本地偏好持久化与 WebAudio 音效，无联网或下注结算。

测试：`node tools/uno-boundary-test.mjs`、`node tools/uno-debug-actions-test.mjs`、`node tools/uno-rules-test.mjs`、`node tools/uno-browser-test.mjs`、`node tools/uno-portraits-test.mjs`、`node tools/doudizhu-preview-test.mjs --stranger-props`。规则测试目前覆盖标准模式，不代表 No Mercy 全分支已验证。
诊断：`window.__uno.snapshot()`、`roomFrames()`、`table()`、`hand()`、`legal()`、`project(id)`。

兼容测试接口继续挂在 `window.__uno`：`setMode(mode)`、`addCards(n)`、`addOpponentCards(n)`、`triggerBurst(seat)`、`openRoulettePreview()`、`openSwapPreview()`。其中补牌操作每批复制5张测试牌，**不保持真实牌库守恒**；强制爆牌也可在标准模式中演示淘汰效果，不能当作正常玩法。接口目前仍随页面加载，未加开发模式开关。新开局会重置对手补牌轮转，测试操作每次读取当前牌局，不保留旧牌局引用。

无头测试不等同实际设备帧率评估。
