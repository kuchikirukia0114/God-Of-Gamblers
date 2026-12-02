# 赌博达人 · Casino 2D

固定视角的第一人称 3D 牌桌合集：**21 点 / 七人德州 / 日麻四人东 / UNO / 斗地主**。

纯静态前端（原生 ES Module + 本地 Three.js），**零 npm 依赖、无构建步骤**：`node server.mjs` 起一个只读静态服务，浏览器打开就能玩。所有 NPC 都是本地 AI，不需要任何 API 密钥。

---

## 1. 启动

要求 **Node.js 18+**（用到 ESM、顶层 await 与 `node:` 协议）。

```text
双击  进场.bat
```

菜单（键位定义在 `js/games/registry.mjs`，菜单和服务器共用这一份清单）：

| 键 | 牌桌 | 地址 |
| :--: | :-- | :-- |
| `1` | 21 点 | `/?game=blackjack` |
| `2` | 德州扑克 | `/?game=holdem` |
| `3` | 日麻雀桌 | `/?game=mahjong` |
| `4` | UNO 怪奇物语 | `/uno.html` |
| `5` | 斗地主 · 旧包间 | `/doudizhu.html` |
| `Q` | 退出 | — |

- 8 秒不选默认进 **21 点**；回车同样接受默认。
- 非交互环境（stdin 被重定向、无头脚本）不做菜单，直接进默认桌。
- 进场后可用页面上的玩法切换栏或左上角导航换桌，不必重开脚本。

跳过菜单直达某张桌：

```text
node tools/enter.mjs mahjong
node tools/enter.mjs uno
node server.mjs --game=holdem
```

### 服务参数

| 环境变量 | 默认 | 作用 |
| :-- | :-- | :-- |
| `CASINO_PORT` | `8890` | 监听端口（只绑 `127.0.0.1`） |
| `CASINO_NO_OPEN` | 未设置 | 设为 `1` 时不自动打开浏览器，给自动化脚本用 |

重复双击启动不会报错：端口已被占用时直接打开已在运行的页面并退出。

### 为什么入口是「bat + mjs」两层

`进场.bat` **必须保持纯 ASCII**。cmd.exe 按当前控制台代码页**逐字节**解码批处理文件，zh-CN 机器开窗是 cp936，UTF-8 中文字节会被当成 GBK 双字节字配对，字节边界一路错位、连换行都被吞掉；开头加 `chcp 65001` 只会更糟（cmd 按文件字节偏移回读脚本）。

所以 bat 只做三件事：查 Node、切 65001、调用 `tools/enter.mjs`；中文菜单全部由 Node 打印。顺带换来单键选择与实时倒计时。

---

## 2. 五张牌桌

### 21 点 · `/?game=blackjack`

- 下注、清空、最大下注，发牌 / 要牌 / 停牌 / 加倍
- 庄家软 17 要牌；保险、均等赔付（even money）
- 黑杰克 3:2、和局退回、破产救济
- 筹码、点数、战绩、动画、音效、NPC 对话
- 右侧牌局消息抽屉，可随时展开收回
- 规则是纯函数（`js/games/blackjack/rules.js`），界面只负责把结果翻译成动画

### 七人德州扑克 · `/?game=holdem`

- 按钮位、小盲、大盲轮转；翻牌前 / 翻牌 / 转牌 / 河牌
- 过牌、跟注、加注、弃牌、All-in；主池与边池
- 六名不同性格的本地 NPC（牌力 + 激进/诈唬参数），独立荷官席
- 完整 7 选 5 牌型评估、平分底池
- 摊牌结果面板、玩家资料卡、按座位朝向排列的底牌与筹码
- 规则为纯函数（`js/games/holdem/rules.js`）

### 日麻雀桌 · `/?game=mahjong`

默认就是**可玩的四人东**（`?preview=1` 才是纯外观预览，`?hudTest=1` 是动画开发面板）。

- 活牌山 / 14 张王牌、宝牌指示牌、赤五、里宝牌、杠宝牌、岭上补牌
- 摸打、吃碰明杠、暗杠、加杠、抢加杠、立直、双立直、一发
- 舍牌振听、漏和振听、立直后漏和振听
- 标准形、七对子、国士；正式役种、番符与点数支付
- 连庄、本场、供托、荒牌流局、途中流局、流局满贯、单局/整场结算
- 四家动态手牌、牌河、副露、牌山；直接操作桌上的实体手牌
- 三名普通本地 AI：向听、进张、役方向、基本防守与鸣牌
- 规则库锁定 `majiang-core 1.4.1`（`vendor/majiang-core`），固定口径见 [docs/mahjong.md](docs/mahjong.md)

开发入口：

```text
http://127.0.0.1:8890/?game=mahjong&hudTest=1   动作 / 役满动画测试面板（改动画必用）
http://127.0.0.1:8890/?game=mahjong&preview=1   静态外观预览（不启动规则与 AI）
```

日麻的玩法、模块关系、规则口径与验收方式全部在 **[docs/mahjong.md](docs/mahjong.md)**；和室与矮桌的历史调参与建模说明保留在 [docs/mahjong-environment.md](docs/mahjong-environment.md)。

### UNO · `/uno.html`

- 标准模式：108 张，你 + 3 名电脑，每人 7 张；无叠罚，剩 1 张自动 UNO
- No Mercy 模式：168 张官方配比（含 0 传牌、7 换牌、罚牌叠加、轮盘选色、25 张淘汰等分支）
- 两套牌面主题：`classic-svg` 与现代 `modern-png`，同局切换不重置规则状态
- 两套房间：怪奇物语陈设版 / 小包间，设置里切换并保存后重载开局
- 3D 对手背牌、抽牌堆、弃牌堆；弃牌堆上方的罚牌数 Sprite 跟随落点
- 手牌为底部 UI，贴合透明轮廓的亮边表示可出牌；串行发牌队列与出牌弧线动画
- 模块边界、诊断接口与测试清单见 [js/uno/README.md](js/uno/README.md)

### 斗地主 · `/doudizhu.html`

坐下的小包间与 UNO 共用（`js/rooms/private-room.js`），完整对局闭环：

1. 3D 牌堆发三张底牌 → 三家逐张收满 17 张 → 理牌 → 三方身份照片牌落下
2. 叫地主：叫 / 不叫，三家不叫重新发牌；地主收底牌至 20 张
3. 出牌：单、对、三、三带一/二、顺子、连对、飞机（带单/带对）、四带二、炸弹、王炸；含牌型比较、提示与基础 AI
4. 结算：放大版结算面板，地主置顶明细、春天盖章、倍率与人民币跳字、钱包同步、再来一局

顶栏记牌板、底牌与倍数、男女声报牌、剩 1~2 张警报都会实时联动。对手名与头像复用「设置 → Agent 配置 → UNO」的 1/2 号位。

房间/场景预览：`doudizhu-preview.html?scene=private`、`?scene=stranger-props`、`?scene=saloon`。

---

## 3. 共用系统

### 钱包

`js/core/wallet.js`，`localStorage['Casino2d.wallet.v1']`。

- 玩家与各 NPC 初始各 2000 筹码，五张牌桌共用
- 扑克按 1:1 读写；日麻桌内保持 25000 点棒，按 **100 点棒 = 1 筹码** 实时折算
- 任何余额变动派发 `window` 的 `casino2d-wallet-changed`，顶栏 `$` 徽标自动刷新
- 斗地主的美元 ↔ 人民币显示汇率 `USD_TO_RMB_RATE = 7.2`

### 设置系统 · 七大板块

入口是玩法切换栏右侧的齿轮，`js/settings/settings-modal.js` 装配：

| 板块 | 内容 |
| :-- | :-- |
| 通用设置 | 自动重试、美化、音量、玩家信息、当前玩法的场景配置 |
| API 配置 | 端点 / API_Key / 模型，拉取 `/v1/models`，高级参数 |
| Agent 配置 | 德州 / 21 点 / 麻将 / UNO 四玩法角色，立绘与头像裁剪 |
| 预设 | 六级视图、导入导出、拖拽排序、动态信息块预览 |
| 主聊天 | 上下文层数、XML 标签过滤（`recent` / `exclude` / `floor`）、楼层预览 |
| 世界书 | IndexedDB 存储、酒馆/文件导入、四级视图 |
| 信息块 | 通用 / 德州 / 21 点 / 麻将 四分类只读动态块 |

- 全部数据存 `localStorage['Casino2d.settings']`，启动时从 `data/` 合并默认值（不覆盖用户自定义）
- API Key 只存在浏览器本地，**不会写回仓库任何文件**
- 在 SillyTavern 里打开时会自动探测 `SillyTavern.getContext()`，读取主聊天记录；`js/sillytavern/main-chat-context.js` 负责解析与过滤
- 视觉与交互规范（纯色不透明、无渐变、两种按钮）见 [DESIGN.md](DESIGN.md)

### 3D 场景

| 场景 | 实现 | 使用者 |
| :-- | :-- | :-- |
| 经典包厢（跑道桌 + 绿呢） | `js/stage3d/original-runtime.js` + `js/original-stage/*` + `js/original-texture/*` | 21 点、德州 |
| 怪奇物语陈设版 | `js/rooms/stranger-room.js`（`assets/rooms/stranger-props.glb`） | UNO |
| 小包间 + 替换桌 | `js/rooms/private-room.js`（`private-room.glb` / `private-table.glb`） | UNO、斗地主 |

- 扑克桌使用**固定玩家坐席镜头**，不支持旋转 / 拖动 / 自由缩放；日麻与两类房间场景可拖动观察，并有座位、俯视、全景等复位按钮
- 三套场景互不复用：麻将不加载扑克图集，UNO/斗地主不导入扑克或麻将运行时
- 场景源码来自原版 `casino/modules/`，`original-runtime.js` 只提供依赖与规则接线

### 质量门槛

- `assets/cards/3d-atlas/` 是 9×6 牌面图集，用 CSS 背景定位切图（一次下载、一次解码）
- 音效按 `ui / callouts / game-results / cards / chips / dice / mahjong` 分类，语义 id → 文件，变体随机轮换，首次手势解锁 WebAudio
- 换桌布 / 牌背 / 灯光只改 `skins/classic-green/theme.css` 这一行皮肤

---

## 4. 目录

```text
casino2d/
├─ 进场.bat                 纯 ASCII 启动器（查 Node → 切 65001 → node tools/enter.mjs）
├─ server.mjs               零依赖静态服务器（127.0.0.1:8890）
├─ index.html               扑克 / 麻将入口，按 ?game= 分流
├─ uno.html                  UNO 独立页
├─ doudizhu.html             斗地主独立页
├─ doudizhu-preview.html     房间/场景预览（?scene=private|stranger-props|saloon）
├─ assets/
│  ├─ cards/3d-atlas/        牌面图集、坐标表、牌背、斗地主牌面预设
│  ├─ cards/showdown-gif/    摊牌用的小牌 GIF
│  ├─ portraits/             通用头像（hud/ 给聊天区）
│  ├─ profiles/              德州资料卡半身像 + manifest
│  ├─ rooms/                 三套房间 GLB
│  ├─ doudizhu/              酒馆场景 GLB 与音频
│  ├─ table/                 绒布、木纹 PBR
│  ├─ textures/              地毯 / 绒布 / 地板 / 护墙板 / 壁纸 / 木材
│  ├─ sound/                 分类音效（含 callouts 与 mahjong）
│  ├─ fonts/                 完整 WOFF2 字体
│  ├─ env/room.hdr           环境光照
│  ├─ hud/manifest.json      HUD 资源清单
│  ├─ uno/                   classic-svg / modern-png / no-mercy / fonts / sounds
│  └─ mahjong/               固化母版：models / textures / tiles / env / characters / fonts / effects / audio
├─ vendor/
│  ├─ three/                 本地 Three.js 与 addons（importmap 裸模块名）
│  └─ majiang-core/          锁定版日麻规则库
├─ skins/classic-green/      换装只需改 theme.css
├─ css/                      按视觉分文件；hud/ mahjong/ settings/ 三组子目录
├─ js/
│  ├─ core/                  图集、音效、钱包
│  ├─ table/                 1200×700 坐标系与各玩法布局表
│  ├─ pieces/                扑克、筹码
│  ├─ stage3d/               original-runtime：固定镜头、牌桌、3D 牌与筹码
│  ├─ original-core/         assets / timeline / rng / theme 原版服务
│  ├─ original-stage/        渲染器、环境、灯光、房间、牌面/筹码/头像工厂
│  ├─ original-texture/      程序化牌面、牌背、筹码、表面绘制
│  ├─ rooms/                 private-room / stranger-room 共用房间渲染
│  ├─ games/                 registry.mjs + blackjack/ + holdem/
│  ├─ mahjong/               core / view3d / hud / effects / preview
│  ├─ uno/                   规则、3D 牌桌、手牌 UI、房间、音效、偏好
│  ├─ doudizhu/              规则、AI、3D 牌桌、发牌动画、照片牌、结算
│  ├─ settings/              弹窗外壳 + sections/ 七大板块
│  ├─ sillytavern/           主聊天上下文与 XML 过滤
│  └─ ui/                    玩法切换栏、聊天抽屉、hud/ 各桌面组件
├─ data/                     默认 Agent / 预设 / 世界书 / 信息块
├─ docs/                     mahjong.md、mahjong-environment.md
├─ tests/                    纯 Node 的规则与布局测试
├─ tools/                    启动器、生成脚本、浏览器自检与截图
└─ html示例/                 设计稿与音效试听页（非运行依赖）
```

---

## 5. 开发与自检

### 纯 Node 测试（不需要浏览器）

```text
node tests/rules-test.mjs                    21 点 + 德州规则（20 项）
node tests/mahjong-engine-test.mjs           日麻引擎（32 个种子整场对局，约 40 秒）
node tests/mahjong-deal-test.mjs             发牌与牌山
node tests/holdem-actions-test.mjs           德州下注流程
node tests/holdem-showdown-results-test.mjs  摊牌结果
node tests/blackjack-player-overview-test.mjs
```

### 浏览器自检（headless Chrome + CDP）

脚本会自己拉起 `server.mjs`（`CASINO_NO_OPEN=1`）并开无头 Chrome，截图写到 `_shots/`（已 gitignore）。

```text
node tools/browser-smoke.mjs                 页面能启动、无控制台报错
node tools/holdem-flow-smoke.mjs             德州完整流程
node tools/uno-browser-test.mjs [--private]  UNO（默认 / 小包间）
node tools/doudizhu-browser-test.mjs         斗地主流程
node tools/doudizhu-photo-test.mjs           照片牌
node tools/mahjong-play-smoke.mjs            日麻对局
node tools/mahjong-shot.mjs                  日麻截图
node tools/uno-rules-test.mjs                纯规则断言（UNO）
```

浏览器找不到时用 `CHROME_PATH` 指定可执行文件。

### 调试接口

```text
?game=mahjong&hudTest=1      动作 / 役满动画测试面板（改动画必须走这个入口）
window.__uno                  UNO：snapshot() / roomFrames() / table() / hand() / legal() / project(id)
window.__doudizhuPreview      斗地主场景预览诊断
```

### 约定

- **牌桌清单只有一份**：`js/games/registry.mjs`。新增玩法 = 加一条记录 + 提供 `startPath`，菜单和服务器自动跟随
- 规则写成纯函数放在各玩法的 `rules.*`，界面只翻译成动画（`tests/` 才能离线跑）
- 新素材进 `assets/` 对应子目录，并更新该目录下的 `manifest.json`
- 中文注释与中文 UI 是常态；`进场.bat` 例外，必须纯 ASCII
- 提交前请确认没有把 API Key 写进代码或 `data/`（Key 只存浏览器 `localStorage`）

---

## 6. 素材与授权

- 3D 房间模型均来自 Sketchfab，**CC BY 4.0**：小包间 MrdT、Table Silver10211、Western Saloon Olyona Kuznetsova；来源与作者见 `assets/rooms/README.md` 与各预览页页脚
- UNO 牌面：`classic-svg` 来自 [karanpratapsingh/uno](https://github.com/karanpratapsingh/uno)（MIT），`modern-png` 来自 [mizanxali/uno-online](https://github.com/mizanxali/uno-online)（MIT）；细节见 `assets/uno/SOURCES.md`，正式发布前需核对授权原文并补齐署名
- 麻将字体许可见 `assets/mahjong/fonts/*.LICENSE.txt`，音频来源见 `assets/mahjong/audio/sources.json`
- `assets/mahjong/` 是**已固化的母版**（源图已删除，无法重新烘焙）：丢失只能从备份恢复，进场脚本发现缺 `manifest.json` 会直接拦住入口

---

## 7. 已知限制

- 无存档、无联机、无账号；所有对手均为本地启发式 AI，不宣称职业强度
- 日麻首版不提供规则配置 UI，固定口径写在 `js/mahjong/config.js → RULE_OPTIONS`
- 斗地主尚未拆出独立角色配置，复用「Agent 配置 → UNO」的 1/2 号位
- UNO 规则测试目前覆盖标准模式，No Mercy 分支未全量自动化覆盖
- 渲染不做双层画布或设备帧率保证；超大模型（如 52 MB 的 `saloon.glb`）会让首次加载偏慢
