# 麻将角色包

这个目录只用于麻将角色系统，不引用扑克/21点角色，也不默认绑定现有哈利波特素材或旧语音包。

## 推荐结构

```text
characters/
  manifest.json
  character-id/
    character.json
    images/
      avatar.png       # 小头像/座位头像（从 smallhead.png 复制）
      head.png         # 大头像（从 bighead.png 复制）
      portrait.png     # 半身像，可选
      waitingroom.png  # 等待室图，可选
      full.png         # 全身图/结算演出图，可选
      skins/           # 原压缩包内全部皮肤，目录名已规范化
    voice/
      actions/
        chi.mp3
        pon.mp3
        kan.mp3
        riichi.mp3
        double-riichi.mp3
        ron.mp3
        tsumo.mp3
      fan/             # 役种报番语音，可选
      gameend/         # 结算等级/流局语音，可选
```

## 新增角色步骤

1. 复制 `_template/` 为新的角色目录，例如 `alice/`。
2. 修改 `alice/character.json` 里的 `id`、`name` 和资源路径。
3. 把图片放入 `alice/images/`。
4. 把语音放入 `alice/voice/` 对应分类。
5. 在 `manifest.json` 的 `characters` 里登记角色 id。

## 已导入角色

当前已从 `素材/角色/majsoul_*.zip` 与 `素材/角色/portraits_*.zip` 导入 10 个角色：

`akagi`、`gintoki`、`katsura`、`kirari`、`mary`、`midari`、`sakamoto`、`takasugi`、`washizu`、`yumeko`。

每个角色目录下都有自己的 `character.json`。`Default` 皮肤会复制为 `images/avatar.png`、`images/head.png`、`images/portrait.png`、`images/waitingroom.png`、`images/full.png`；全部皮肤保留在 `images/skins/`。

当前只是资源导入和清单整理，尚未接入运行时代码。
