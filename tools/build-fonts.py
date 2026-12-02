"""把正式牌桌使用的字体转换为 WOFF2。

默认只改变字体容器和压缩格式，不执行字符子集裁剪：
- 保留源字体中的全部字形；
- 保留全部 Unicode cmap 映射；
- 保留 OpenType 布局与度量表；
- 仅规范化 Chromium 不接受的异常 cmap language 字段。

只有明确写出 `subset=` 的字体面才做子集：这类字体整套有几千个汉字、
压成 WOFF2 仍有数 MB，而用到它的地方（桌心计分盘的局数/余牌窗）字符固定，
开局就要 document.fonts.load，不能让它拖慢进场。子集会逐字校验所需字符都在。

用法：python tools/build-fonts.py
"""
from __future__ import annotations

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT.parent / "素材"
OUT = ROOT / "assets" / "fonts"

# 桌心显示窗要画的全部字符：场风、局数、余牌、待机占位。
PANEL_TEXT = "東南西北东西南北局余場本四人一二三四〇0123456789—-"

# 麻将HUD行动按钮大字与点棒计数：全部行动标签（含设计稿的跳過）+ 数字 + 乘号。
HUD_TEXT = "立直跳過吃碰杠暗加自摸荣和过取消九种牌荒流局0123456789×"

FACES = [
    # (源文件, 输出名, font-family, weight, style, 子集字符或 None)
    ("Bebas-Neue/BebasNeue-1.otf", "bebas-neue.woff2", "Bebas Neue", 400, "normal", None),
    ("Garamond-Bold.ttf", "garamond-bold.woff2", "Garamond Bold", 700, "normal", None),
    ("字体/octinsportsfree.ttf", "octin-sports.woff2", "Octin Sports", 400, "normal", None),
    ("字体/Octin Sports Bold.ttf", "octin-sports-bold.woff2", "Octin Sports Bold", 700, "normal", None),
    ("字体/Hapna Slab Serif Medium.ttf", "hapna-slab-medium.woff2", "Hapna Slab", 500, "normal", None),
    ("字体/FZFWZhuZGDLHJW.TTF", "fzfw-zhu.woff2", "FZFW Zhu", 400, "normal", None),
    ("麻将相关素材/字体/AaShenYeShiTang-2.ttf", "aa-shenye-shitang-panel.woff2",
     "Aa Shenye Shitang Panel", 400, "normal", PANEL_TEXT),
    ("麻将相关素材/字体/汉仪尚巍手书W.ttf", "hy-shangwei-shoushu-hud.woff2",
     "HY ShangWei ShouShu HUD", 400, "normal", HUD_TEXT),
    ("字体/SourceHanSansSC-Bold-2.otf", "source-han-sans-sc-bold.woff2",
     "Source Han Sans SC Backup", 700, "normal", None),
]


def unicode_map(font: TTFont) -> dict[int, str]:
    """合并字体中的全部 Unicode cmap，用于转换后的逐项完整性校验。"""
    mapping: dict[int, str] = {}
    for table in font["cmap"].tables:
        if table.isUnicode():
            mapping.update(table.cmap)
    return mapping


def normalize_cmap(font: TTFont) -> None:
    """Chromium 的 OTS 校验要求 Unicode cmap 子表 language 为 0。

    Garamond 源文件误写成 1；这里只规范元数据，不删除或重映射字符。
    """
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.language = 0


def build_full_face(src: Path, dst: Path) -> tuple[int, int]:
    """整套转换：转换后逐项比对字形集合与 Unicode cmap。"""
    font = TTFont(str(src))
    source_glyphs = set(font.getGlyphOrder())
    source_cmap = unicode_map(font)
    normalize_cmap(font)
    font.flavor = "woff2"
    font.save(str(dst))
    font.close()

    converted = TTFont(str(dst))
    converted_glyphs = set(converted.getGlyphOrder())
    converted_cmap = unicode_map(converted)
    converted.close()

    if converted_glyphs != source_glyphs:
        missing = sorted(source_glyphs - converted_glyphs)
        extra = sorted(converted_glyphs - source_glyphs)
        raise RuntimeError(f"{src.name} 字形不完整：缺少 {missing[:8]}，新增 {extra[:8]}")
    if converted_cmap != source_cmap:
        missing = sorted(set(source_cmap) - set(converted_cmap))
        changed = sorted(code for code in source_cmap if converted_cmap.get(code) != source_cmap[code])
        raise RuntimeError(f"{src.name} Unicode 映射不完整：缺少 {missing[:8]}，改变 {changed[:8]}")

    return len(source_glyphs), len(source_cmap)


def build_subset_face(src: Path, dst: Path, text: str) -> tuple[int, int]:
    """子集转换：只保留 text 里的字符，并确认源字体确实有这些字形。"""
    font = TTFont(str(src))
    source_cmap = unicode_map(font)
    missing = [char for char in text if ord(char) not in source_cmap]
    if missing:
        raise RuntimeError(f"{src.name} 缺少子集所需字符：{''.join(missing)}")

    options = subset.Options()
    options.layout_features = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    normalize_cmap(font)
    font.flavor = "woff2"
    font.save(str(dst))
    font.close()

    converted = TTFont(str(dst))
    converted_cmap = unicode_map(converted)
    glyph_count = len(converted.getGlyphOrder())
    converted.close()

    lost = [char for char in text if ord(char) not in converted_cmap]
    if lost:
        raise RuntimeError(f"{dst.name} 子集丢失字符：{''.join(lost)}")

    return glyph_count, len(converted_cmap)


def build_face(src: Path, dst: Path, text: str | None = None) -> tuple[float, float, int, int]:
    if text:
        glyphs, codepoints = build_subset_face(src, dst, text)
    else:
        glyphs, codepoints = build_full_face(src, dst)
    return src.stat().st_size / 1024, dst.stat().st_size / 1024, glyphs, codepoints


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    css_rules = []
    total_src = 0.0
    total_out = 0.0

    for rel, out_name, family, weight, style, text in FACES:
        src = SRC / rel
        if not src.exists():
            raise FileNotFoundError(f"完整字体源文件不存在：{src}")
        src_kb, out_kb, glyphs, codepoints = build_face(src, OUT / out_name, text)
        total_src += src_kb
        total_out += out_kb
        print(
            f"{out_name:<32} {src_kb:8.1f} KB -> {out_kb:8.1f} KB"
            f" | glyphs={glyphs} unicode={codepoints}{' | subset' if text else ''}"
        )
        css_rules.append(
            "@font-face {\n"
            f"  font-family: \"{family}\";\n"
            f"  src: url(\"../assets/fonts/{out_name}\") format(\"woff2\");\n"
            f"  font-weight: {weight};\n"
            f"  font-style: {style};\n"
            "  font-display: swap;\n"
            "}"
        )

    header = (
        "/* 自动生成：python tools/build-fonts.py。不要手改。\n"
        "   除文件名带 -panel 的桌心显示窗子集外，其余 WOFF2 均保留源字体的\n"
        "   完整字形与 Unicode 映射。 */\n\n"
    )
    (ROOT / "css" / "fonts.css").write_text(
        header + "\n\n".join(css_rules) + "\n", encoding="utf-8"
    )
    print(f"\n共 {len(css_rules)} 个字体：{total_src:.0f} KB -> {total_out:.0f} KB")
    print("已逐一校验字形集合 / Unicode cmap，并写入 css/fonts.css")


if __name__ == "__main__":
    main()
