# 麻将音频素材

## 当前状态

这里是麻将独占的音频目录，不与 `assets/sound/` 中其他游戏的声音混放。

本批只整理首版所需素材：**15段通用音效＋四名角色各7段动作语音，共43个MP3、1,425,619字节（约1.36 MiB）**。不转码、不裁切、不改音量，保留原文件名和原素材。对应OGG不重复导入。

**已接入可玩麻将页面。** 独立的 `js/mahjong/audio.js` 读取清单，响应洗牌、落牌、立直棒及四角色动作事件；骰子和收棒片段保留在清单，当前没有对应演出时不强行播放。静态预览仍不播放。文件路径不写进HUD、规则或AI。

## 1. 目录：按声音类型、功能分开

```text
audio/
  manifest.json                   运行时清单，路径以本文件位置为基准
  sources.json                    每个文件的原始来源、字节数和SHA-256
  README.md                       本说明
  sfx/
    tiles/
      place/                      落牌／牌件接触，4段候选
      shuffle/                    洗牌，1段
    dice/
      roll/                       掷骰子，3段候选
    sticks/
      place/                      放立直棒，3段候选
      collect/                    收取供托棒，4段候选
  voices/
    yiji_voice/                   主角
    voice_washizu/                电脑A
    voice_akagi/                  电脑B
    voice_sigonghuiye/            电脑C
```

四个角色目录内部结构一致，每个动作一个文件夹：

```text
<voicePack>/
  chi/act_chi.mp3                  吃
  pon/act_pon.mp3                  碰
  kan/act_kan.mp3                  杠
  riichi/act_rich.mp3              立直
  double-riichi/act_drich.mp3      双立直
  ron/act_ron.mp3                  荣和
  tsumo/act_tumo.mp3               自摸
```

不为尚未提供的按钮点击音、流局音或BGM创建空目录，也不拿别的游戏声音填充。

## 2. 通用音效用途

| 清单键 | 目录 | 原文件 | 建议触发时机 |
| --- | --- | --- | --- |
| `tile-place` | `sfx/tiles/place/` | `mahjong_tile_1`至`4.mp3` | 弃牌或副露牌落定；同一动作选一段，不是四段齐播 |
| `tile-shuffle` | `sfx/tiles/shuffle/` | `shuffle_the_mahjong_tiles.mp3` | 新局洗牌时一次；不是每次刷新桌面 |
| `dice-roll` | `sfx/dice/roll/` | `roll_two_dice_1`至`3.mp3` | 实际开门掷骰时一次，没有骰子表现时可不播 |
| `stick-place` | `sfx/sticks/place/` | `riich_bets_1`至`3.mp3` | 立直成立、放下立直棒 |
| `stick-collect` | `sfx/sticks/collect/` | `take_the_riich_bets_1`至`4.mp3` | 结算实际收取供托时；无供托不播 |

这些用途根据源文件名归类；仍需人工试听确认音色、长短和音量。`mahjong_tile_*`没有指定某一段必须用于摸牌，不凭文件名编造更细语义。

## 3. 角色语音配置

`manifest.json → defaultVoicePacks` 是首版默认映射：

| 配置槽位 | 语音包 |
| --- | --- |
| `player` | `yiji_voice` |
| `ai1` | `voice_washizu` |
| `ai2` | `voice_akagi` |
| `ai3` | `voice_sigonghuiye` |

这不是东南西北座风映射。未来 `config.js` 将其绑定到稳定的玩家ID，头像继续使用现有资料；轮庄不换声音，换头像也不必改音频文件夹。

- `riichi`与`double-riichi`二选一，不连播两遍。
- 吃碰杠只能在响应优先级裁决后播报，不能点击按钮就喊。
- 荣和与自摸分别使用 `ron`、`tsumo`，不使用易混淆的 `draw` 作为自摸事件名。
- `kan`为杠的通用动作语音，不自行编造暗杠／加杠专用录音。
- 同一角色动作不会因两个手牌视图刷新而重复播放。

## 4. 清单读取约定

本目录清单独立于PBR材质清单；麻将总素材清单只提供 `audio.manifest` 指针。`manifest.json`包含：

- `sfx[用途].files`：该用途可选文件数组。
- `voices[语音包].actions[动作]`：该角色动作文件。
- `voiceActions`：动作中文标签，只作说明，不是引擎判定依据。
- `defaultVoicePacks`：角色槽位默认映射。

所有路径都相对于 **audio/manifest.json 的URL**，不是相对于JS模块位置，也不依赖网站一定部署在域名根目录。读取示例（实际播放器见 `js/mahjong/audio.js`）：

```js
const manifestUrl = new URL('./assets/mahjong/audio/manifest.json', document.baseURI);
const manifest = await fetch(manifestUrl).then(response => response.json());
const packId = manifest.defaultVoicePacks.player;
const relativeFile = manifest.voices[packId].actions.riichi;
const audioUrl = new URL(relativeFile, manifestUrl);
```

以后改声音：先替换对应分类里的文件或修改清单路径，不改规则和HUD；更换角色语音修改默认映射／人物配置。保持新文件的来源说明和校验值同步。

播放实现应处理首次用户交互解锁、音效／语音独立音量、确认事件去重、动作语音冲突、退出停止播放及加载失败回退。声音失败不能卡住打牌。当前不建设通用音频框架或闲聊队列。

## 5. 来源与首版未导入项

- 通用音效：工作区 `素材/麻将相关素材/音效/mp3/`。
- 主角：`素材/麻将相关素材/语音/yiji_voice/yiji_voice.zip` 中指定的7个条目。
- 三名电脑：已解压的 `素材/麻将相关素材/语音/<pack>/act_*.mp3`。
- 每个目标文件对应哪个源文件／ZIP条目，见 `sources.json → files`。源路径仅供开发追溯，运行时不读取。
- 本次复制导入，不删除或修改外部源文件；浏览器无需解压ZIP。

未导入：其他七套角色、闲聊／大厅／节日／送礼语音、报役和长结算语音、三麻拔北 `act_babei.mp3`、重复OGG。

通用音效包中的 `chow`、`pung`、`kong`、`riichi`、`double_riichi`、`ron`、`draw` 及役名音频也先不导入，避免与指定角色动作语音重复；其人声内容未经过本次试听，不仅凭文件名宣称已经听过。

**授权状态：用户提供，未确认可公开分发许可。** 本目录不声称这些声音是CC0或自有版权，发布前须确认使用权限。文件完整性检查和浏览器解码成功不代表内容试听或授权验收完成。

## 6. 导入与检查

从工作区根目录：

```powershell
python casino2d/tools/import-mahjong-audio.py
python casino2d/tools/import-mahjong-audio.py --check
```

导入工具仅使用Python标准库：只取已选素材、保持原字节；相同文件重复运行不改内容，遇到已修改的目标拒绝覆盖。请不要删除正式资源来强行重跑；先核对本地修改再决定替换。

`--check`只读取正式assets，不要求外部素材仍存在，检查角色／动作清单、分类、漏文件、多余文件、字节数、SHA-256与MP3头。它不验证听感，也不代替完整音频解码。

如以后有意换音频，需要同步维护导入工具的选择表、运行清单及来源哈希，检查才能继续反映新的正式资源。

### 本批验证结果

- 43个目标文件逐字节与导入时的源文件／ZIP条目一致。
- 清单路径、功能分类、四角色×七动作、字节数、SHA-256和MP3头检查通过。
- 临时本地HTTP服务＋无头浏览器 `OfflineAudioContext.decodeAudioData` 对43段完整解码，全部通过，PCM均为有限值且非全静音。未向用户设备播放声音。
- 通用音效为双声道，角色语音为单声道。通用音效约1.07～7.13秒；动作语音约0.38～3.82秒。
- `voice_washizu` 的荣和／自摸约3.384／3.816秒，洗牌音效约7.131秒。后续不要让规则推进强制等待这些音频结束。
- 人工试听、语义逐条确认和混音音量调整尚未完成；解码成功不等于听感已验收。
