"""生成麻将结算演出字体子集。

只包含结算面板用字，避免加载数 MB 的完整中文字体。
用法：python tools/build-mahjong-settlement-fonts.py
"""
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT.parent / "素材"
OUT = ROOT / "assets" / "mahjong" / "fonts"

RANK_TEXT = "滿貫跳倍三四五六兩累計役雙自摸榮和流局聽未聽牌風連打槓種九"
SCORE_TEXT = "0123456789番符點下一场場役滿倍满贯跳三两四五六听未流局风连打杠种九牌宝堆"
YAKU_TEXT = "".join([
    "立直", "一发", "门前清自摸和", "平和", "断幺九", "一杯口",
    "岭上开花", "抢杠", "海底摸月", "河底捞鱼",
    "役牌 东", "役牌 南", "役牌 西", "役牌 北",
    "役牌 白", "役牌 发", "役牌 中",
    "场风 东", "场风 南", "场风 西", "场风 北",
    "自风 东", "自风 南", "自风 西", "自风 北",
    "双立直", "三色同顺", "一气通贯", "混全带幺九", "七对子",
    "对对和", "三暗刻", "三杠子", "三色同刻", "混老头", "小三元",
    "混一色", "纯全带幺九", "二杯口", "清一色",
    "天和", "地和", "国士无双", "国士无双十三面",
    "四暗刻", "四暗刻单骑", "大三元", "字一色", "绿一色",
    "清老头", "九莲宝灯", "纯正九莲宝灯", "四杠子", "小四喜", "大四喜",
    "宝牌", "赤宝牌", "里宝牌",
    "东", "南", "西", "北", "中", "白", "发",
    "连东", "连南", "连西", "连北",
    "断幺", "两立直", "自摸",
    "宝牌2", "宝牌3", "宝牌4", "宝牌5", "宝牌6", "宝牌7", "宝牌8", "宝牌9", "宝牌10", "宝牌11", "宝牌12", "宝牌一大堆",
    "国士无双十三面听", "流局满贯", "累计役满", "满贯", "跳满", "倍满", "三倍满", "役满",
    "两倍役满", "三倍役满", "四倍役满", "五倍役满", "六倍役满",
    "听牌", "未听牌", "四风连打", "四杠流局", "九种九牌",
])

FACES = [
    ("麻将相关素材/字体/YouJiYeTaiKaiShuTi-2.ttf", "youji-yetai-settlement-rank.woff2", RANK_TEXT),
    ("麻将相关素材/字体/AaShenYeShiTang-2.ttf", "aa-shenye-shitang-settlement-score.woff2", SCORE_TEXT),
    ("麻将相关素材/字体/ShanHaiXiaoYeQu-XiTi/ShanHaiXiaoYeQu-XiTi-2.ttf", "shanhai-xiaoyequ-settlement-yaku.woff2", YAKU_TEXT),
    ("麻将相关素材/字体/ZaoZiGongFangDianHeiTeXiTi-1.otf", "zaozi-dianhei-settlement-yaku.woff2", YAKU_TEXT),
]


def unicode_map(font: TTFont) -> set[int]:
    return {
        codepoint
        for table in font["cmap"].tables
        if table.isUnicode()
        for codepoint in table.cmap
    }


def normalize_cmap(font: TTFont) -> None:
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.language = 0


def build(src: Path, dst: Path, text: str) -> None:
    unique = "".join(dict.fromkeys(char for char in text if not char.isspace()))
    font = TTFont(str(src))
    source_cmap = unicode_map(font)
    missing = [char for char in unique if ord(char) not in source_cmap]
    if missing:
        raise RuntimeError(f"{src.name} 缺少字符：{''.join(missing)}")

    options = subset.Options()
    options.layout_features = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=unique)
    subsetter.subset(font)
    normalize_cmap(font)
    font.flavor = "woff2"
    dst.parent.mkdir(parents=True, exist_ok=True)
    font.save(str(dst))
    font.close()

    converted = TTFont(str(dst))
    lost = [char for char in unique if ord(char) not in unicode_map(converted)]
    glyphs = len(converted.getGlyphOrder())
    converted.close()
    if lost:
        raise RuntimeError(f"{dst.name} 子集丢失字符：{''.join(lost)}")
    print(f"{dst.name:<42} chars={len(unique):3d} glyphs={glyphs:4d} size={dst.stat().st_size / 1024:7.1f} KB")


def main() -> None:
    for relative, out_name, text in FACES:
        src = SRC / relative
        if not src.exists():
            raise FileNotFoundError(src)
        build(src, OUT / out_name, text)


if __name__ == "__main__":
    main()
