# -*- coding: utf-8 -*-
"""麻将首版音频导入／完整性检查，仅使用Python标准库。

python casino2d/tools/import-mahjong-audio.py          导入，不删除源文件
python casino2d/tools/import-mahjong-audio.py --check  检查已导入资源，不依赖源目录

不转码、不改音量；已存在且内容不同的目标文件拒绝覆盖。
运行时只读取audio/manifest.json，不依赖本脚本或外部素材。
"""

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "素材" / "麻将相关素材"
OUTPUT = ROOT / "casino2d" / "assets" / "mahjong" / "audio"

# 按实际动作分类，保留源文件名，方便试听和追溯。
SFX = {
    "tile-place": ("落牌／牌件接触", "tiles/place", [f"mahjong_tile_{i}.mp3" for i in range(1, 5)]),
    "tile-shuffle": ("洗牌", "tiles/shuffle", ["shuffle_the_mahjong_tiles.mp3"]),
    "dice-roll": ("掷骰子", "dice/roll", [f"roll_two_dice_{i}.mp3" for i in range(1, 4)]),
    "stick-place": ("放立直棒", "sticks/place", [f"riich_bets_{i}.mp3" for i in range(1, 4)]),
    "stick-collect": ("收取供托棒", "sticks/collect", [f"take_the_riich_bets_{i}.mp3" for i in range(1, 5)]),
}
ACTIONS = {
    "chi": ("吃", "act_chi.mp3"),
    "pon": ("碰", "act_pon.mp3"),
    "kan": ("杠", "act_kan.mp3"),
    "riichi": ("立直", "act_rich.mp3"),
    "double-riichi": ("双立直", "act_drich.mp3"),
    "ron": ("荣和", "act_ron.mp3"),
    "tsumo": ("自摸", "act_tumo.mp3"),
}
# 这是首版角色槽位的默认映射，不是座风。以后由config.js绑定稳定playerId。
VOICES = {
    "player": "yiji_voice",
    "ai1": "voice_washizu",
    "ai2": "voice_akagi",
    "ai3": "voice_sigonghuiye",
}


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def manifest():
    """只描述资源，不实现播放、规则或UI，也不声明已经接入游戏。"""
    return {
        "version": 1,
        "kind": "mahjong-audio",
        "format": "mp3",
        "pathBase": "manifest-relative",
        "defaultVoicePacks": VOICES,
        "sfx": {
            key: {"label": label, "files": [f"sfx/{folder}/{name}" for name in names]}
            for key, (label, folder, names) in SFX.items()
        },
        "voiceActions": {key: label for key, (label, _) in ACTIONS.items()},
        "voices": {
            pack: {
                "actions": {
                    action: f"voices/{pack}/{action}/{name}"
                    for action, (_, name) in ACTIONS.items()
                }
            }
            for pack in VOICES.values()
        },
    }


def read_voice(pack, filename):
    """兼容已解压素材与原ZIP；只读指定条目，不把整包解到assets。"""
    folder = SOURCE / "语音" / pack
    loose = folder / filename
    if loose.is_file():
        return loose.read_bytes(), {"path": loose.relative_to(ROOT).as_posix()}
    archive = folder / f"{pack}.zip"
    with ZipFile(archive) as z:
        matches = [entry for entry in z.infolist() if not entry.is_dir() and Path(entry.filename).name == filename]
        if len(matches) != 1:
            raise ValueError(f"{archive.name}: {filename} 应恰好有1个条目，实际{len(matches)}")
        entry = matches[0]
        return z.read(entry), {"path": archive.relative_to(ROOT).as_posix(), "member": entry.filename}


def import_assets():
    data = manifest()
    pending = {}
    for key, (_, _, names) in SFX.items():
        for target, name in zip(data["sfx"][key]["files"], names):
            source = SOURCE / "音效" / "mp3" / name
            pending[target] = (source.read_bytes(), {"path": source.relative_to(ROOT).as_posix()})
    for pack in VOICES.values():
        for action, (_, filename) in ACTIONS.items():
            target = data["voices"][pack]["actions"][action]
            pending[target] = read_voice(pack, filename)

    sources = {
        "version": 1,
        "licenseStatus": "unverified-user-provided",
        "processing": "byte-for-byte copy; no transcoding, trimming or normalization",
        "auditionStatus": "pending-human-listening",
        "fileCount": len(pending),
        "totalBytes": sum(len(body) for body, _ in pending.values()),
        "files": {
            target: {"source": source, "bytes": len(body), "sha256": sha256(body)}
            for target, (body, source) in pending.items()
        },
    }
    writes = {target: body for target, (body, _) in pending.items()}
    writes["manifest.json"] = json_bytes(data)
    writes["sources.json"] = json_bytes(sources)

    # 先检查全部输入与目标冲突，再写入，避免漏文件后仅导入了半个角色。
    for target, body in writes.items():
        if not body:
            raise ValueError(f"源文件为空：{target}")
        dest = OUTPUT / target
        if dest.exists() and dest.read_bytes() != body:
            raise ValueError(f"拒绝覆盖已修改文件：{dest}。请先人工核对差异。")
    for target, body in writes.items():
        dest = OUTPUT / target
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists():
            dest.write_bytes(body)
        if dest.read_bytes() != body:
            raise ValueError(f"写入后内容不一致：{target}")
    print(f"Imported {len(pending)} MP3 files; source files preserved.")


def check_assets():
    data = json.loads((OUTPUT / "manifest.json").read_text(encoding="utf-8"))
    sources = json.loads((OUTPUT / "sources.json").read_text(encoding="utf-8"))
    if data != manifest():
        raise ValueError("manifest与首版角色／动作分类不一致，请核对配置")
    paths = [name for group in data["sfx"].values() for name in group["files"]]
    paths += [name for pack in data["voices"].values() for name in pack["actions"].values()]
    if len(paths) != len(set(paths)):
        raise ValueError("资源路径重复")
    if set(paths) != set(sources["files"]):
        raise ValueError("运行清单与来源清单不一致")
    actual = {p.relative_to(OUTPUT).as_posix() for p in OUTPUT.rglob("*") if p.is_file()}
    if actual != set(paths) | {"manifest.json", "sources.json", "README.md"}:
        raise ValueError(f"目标目录出现未登记或缺失文件：{actual ^ (set(paths) | {'manifest.json', 'sources.json', 'README.md'})}")
    total = 0
    for name in paths:
        path = OUTPUT / name
        if path.resolve().parent == OUTPUT.resolve() or not path.resolve().is_relative_to(OUTPUT.resolve()):
            raise ValueError(f"音频未分类或路径越界：{name}")
        body = path.read_bytes()
        info = sources["files"][name]
        if len(body) != info["bytes"] or sha256(body) != info["sha256"]:
            raise ValueError(f"文件已改变或损坏：{name}")
        # 仅验证MP3头；完整解码和主观试听是不同的检查，不能混为一谈。
        if len(body) < 4 or not (body.startswith(b"ID3") or (body[0] == 0xff and body[1] & 0xe0 == 0xe0)):
            raise ValueError(f"不是预期MP3头：{name}")
        total += len(body)
    if sources["fileCount"] != len(paths) or sources["totalBytes"] != total:
        raise ValueError("来源清单的文件统计不一致")
    print(f"PASS: {len(paths)} files, {total} bytes ({total / 1024 / 1024:.2f} MiB); paths / categories / SHA-256 / MP3 headers.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="只检查正式assets，不读取源素材")
    args = parser.parse_args()
    if not args.check:
        import_assets()
    check_assets()
