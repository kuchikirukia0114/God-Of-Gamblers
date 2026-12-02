# 固定日麻规则库

- 包：`@kobalab/majiang-core@1.4.1`
- 作者：Satoshi Kobayashi
- 许可：MIT，完整文本见 `LICENSE`。
- 来源：https://registry.npmjs.org/@kobalab/majiang-core/-/majiang-core-1.4.1.tgz
- 源压缩包SHA-256：`f9dfbbb151a1351a8e2b54889a6f31d3c47cf5578e08c126f3a029a4a684934e`
- `upstream/lib`和`upstream/package.json`保持包内原样；npm发布包未包含test目录，不宣称已复制或运行上游测试。
- `majiang.js`是本项目离线生成的ESM封装，不修改上游算法。
- 重建：`node tools/build-mahjong-vendor.mjs`（casino2d目录）。不需要npm install、CDN或打包器。
- 项目只通过`js/mahjong/core/engine.js`隔离规则库。规则库原本含定时器的Game由同步子类接管调度，不使用其异步自动运行入口。
