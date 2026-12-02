# 斗地主环境素材

## 怪奇物语房间（陈设版）

- 共用房间模型已移至 `../rooms/stranger-props.glb`，来源与授权说明见 `../rooms/README.md`。用户原始素材不改。
- 独立预览 `?scene=stranger-props`，保留原米制尺度、透明材质与陈设，不额外加载赌桌，不接对局。
- 支持室内、另一侧、俯视与全景观察；按需渲染、画质分档和静态阴影。正式游戏不变。
- 验证：`node tools/doudizhu-preview-test.mjs --stranger-props`。

## 西部酒馆候选

- 模型：Day 5. Final:The Western Saloon
- 作者：Olyona Kuznetsova — https://sketchfab.com/olyona.kuznetsova
- 来源：https://sketchfab.com/3d-models/day-5-finalthe-western-saloon-eae41b9840fd4b60b6dbc64c77cb4caf
- 授权：CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/
- saloon.glb 是用户原素材副本，未修改。约103万三角面、1305网格、92材质、31张贴图（均不超过1K）。预览运行时移除 vedro 材质的11个地面桶状物网格（含楼上），保留桌上正常餐具及玻璃。
- 酒馆专用光照位于 js/doudizhu/saloon-lighting.js：复用 assets/env/room.hdr（项目现有环境图）做PMREM环境反射，降低均匀补光，增加斜向暖色太阳光、局部室内补光与一张2048静态PCF阴影贴图；阴影在画质切换时更新，镜头移动不重画阴影。流畅档关闭阴影。没有启用逐帧环境捕获、透射或SSAO。
- 少量桌面木材粗糙度经过平衡，原贴图、金属度与玻璃透明度保留。新增“室内观感”镜头方便对照参考；当前不是Sketchfab的精确还原（没有网站灯光与后期参数）。
- 访问 http://127.0.0.1:8890/doudizhu-preview.html?scene=saloon 。房间按双层酒馆整体高度6.2设置展示尺度，以原有 Plane.104_dask_0 桌面及附近三把座椅作为观察锚点。
- 验证：`node tools/doudizhu-preview-test.mjs --saloon`，截图 `_shots/doudizhu-saloon-*.png`。模型较重，需实际设备评估性能，当前未合批或简化几何；只移除了确认的桶状杂物。

## 小包间候选

- 模型：小包间 - small private rooms
- 作者：MrdT — https://sketchfab.com/mrdt.club
- 来源：https://sketchfab.com/3d-models/small-private-rooms-ffd3aa5676de41bd95d9f02de06f5d37
- 授权：CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/
- private-room.glb 是由用户原素材生成的精简版本，源素材不动。已从GLB真正删除房外参考人物 Object_123～Object_130、旧桌 Group23、吊灯 Group52、烟灰缸 Object_140～Object_142，并清理独占资源及二进制数据。保留原座椅及仍在使用的透明材质，关闭清漆。
- 运行时不再隐藏这些废弃对象。场景 extras.doudizhuLayout 保存清理前的房间/桌面空间基准，保证房间尺度、替换桌位置与镜头保持一致；场景照明独立保留，不影响西部酒馆。
- 可重复执行 `python tools/clean-private-room.py` 从素材源重建（仅Python标准库）；节点144→121，网格95→78，材质52→39，贴图9→8，体积11276700→9718672字节。作者署名与修改说明保留在GLB元数据中。
- 新桌：Table，作者 Silver10211 — https://sketchfab.com/Silver10211 。来源：https://sketchfab.com/3d-models/table-a28843f21d784fe98cc220ef0d1df478 ，授权 CC BY 4.0。table.glb 为原素材副本，约98048三角面，未简化。
- 访问 http://127.0.0.1:8890/doudizhu-preview.html?scene=private ，顶栏可切回西部酒馆。
- 验证：`node tools/doudizhu-preview-test.mjs --private`，截图命名为 `_shots/doudizhu-private-*.png`。

默认入口 `doudizhu-preview.html` 展示西部酒馆；已移除的候选链接回退到此场景。
