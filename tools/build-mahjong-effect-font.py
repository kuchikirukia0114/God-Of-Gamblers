"""生成麻将行动播报/役种演出的字魂龙门手书字体子集。

这个子集预留标准日麻全部常见役种、役满和双倍役满所需字符，新增演出时
不应再临时手写 fontTools 命令。若以后增加地方役，只需追加 YAKU_TEXT。

用法：python tools/build-mahjong-effect-font.py
"""
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / "素材" / "字体" / "字魂龙门手书.ttf"
OUTPUT = ROOT / "assets" / "mahjong" / "effects" / "zihun-longmen.woff2"

# HUD 行动播报。
ACTION_TEXT = "吃碰杠立直自摸和拔北荣过取消跳"

# 标准日麻完整简体中文役种、役满、双倍役满及结算标签。
# 源字体不是完整 CJK 字库，不包含“ドラ”等片假名和部分日文旧字，
# 因此这里只预设项目界面实际使用的简体名称，确保每个字都用同一字体。
YAKU_TEXT = """
立直 双立直 一发 门前清自摸和
断幺九 断么九 平和 一杯口 役牌 场风 自风
岭上开花 抢杠 海底摸月 河底捞鱼
一气通贯 三色同顺 三色同刻
三暗刻 三杠子 对对和 混老头
小三元 混全带幺九 七对子
纯全带幺九 混一色 二杯口 清一色
天和 地和 人和 国士无双 国士无双十三面
四暗刻 四暗刻单骑 大三元 字一色 绿一色
清老头 九莲宝灯 纯正九莲宝灯
四杠子 小四喜 大四喜
流局满贯 累计役满 役满 双倍役满
宝牌 赤宝牌 里宝牌
一番 二番 三番 四番 五番 六番 七番 八番 九番 十三番
满贯 跳满 倍满 三倍满
"""

# 常见地方役/古役也预留，方便后续做高级牌型演出。
LOCAL_YAKU_TEXT = """
大车轮 大竹林 大数邻 百万石
红孔雀 黑一色 四连刻 一色四顺
东北新干线 南北战争 八连庄
石上三年目 燕返 一筒摸月 五筒开花
十二落抬 十二落牌
"""

TEXT = "".join(dict.fromkeys(ACTION_TEXT + YAKU_TEXT + LOCAL_YAKU_TEXT).keys())


def unicode_map(font: TTFont) -> set[int]:
    return {
        codepoint
        for table in font["cmap"].tables
        if table.isUnicode()
        for codepoint in table.cmap
    }


def main() -> None:
    if not SOURCE.exists():
        raise FileNotFoundError(f"找不到源字体：{SOURCE}")

    font = TTFont(str(SOURCE))
    source_cmap = unicode_map(font)
    required = [char for char in TEXT if not char.isspace()]
    missing = sorted({char for char in required if ord(char) not in source_cmap})
    if missing:
        raise RuntimeError(f"源字体缺少预设字符：{''.join(missing)}")

    options = subset.Options()
    options.layout_features = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text="".join(required))
    subsetter.subset(font)
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.language = 0
    font.flavor = "woff2"
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    font.save(str(OUTPUT))
    font.close()

    built = TTFont(str(OUTPUT))
    built_cmap = unicode_map(built)
    lost = sorted({char for char in required if ord(char) not in built_cmap})
    glyphs = len(built.getGlyphOrder())
    built.close()
    if lost:
        raise RuntimeError(f"生成后的字体缺少字符：{''.join(lost)}")

    print(
        f"已生成 {OUTPUT.relative_to(ROOT)}："
        f"{glyphs} glyphs / {len(built_cmap)} codepoints / {OUTPUT.stat().st_size} bytes"
    )


if __name__ == "__main__":
    main()
