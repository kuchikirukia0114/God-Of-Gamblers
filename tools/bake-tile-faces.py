# -*- coding: utf-8 -*-
"""把麻将牌面烘焙成一张图集。

为什么要图集：
    一局牌 136 张。若每张牌各自一张贴图，就是 136 个材质、136 个 draw call，
    还不能合并。打成一张图集后，所有牌共用同一个材质，
    差异只在顶面 UV，以后还能直接上 InstancedMesh。

两个关键尺寸决策（都是对着旧版参考实现对的）：

  1. 单格长宽比 = 牌面长宽比。
     图集单格整个映射到牌的顶面，两者长宽比不一致就会把字拉变形。

  2. 裁到「全体牌面的并集包围盒」再缩放，而不是整张画布直接缩。
     源图四周有一圈统一的空白，不去掉的话字就只能占到牌面一半，
     而旧版的字是占到 72%~95% 的。
     注意必须用「并集」而不是逐张自己的包围盒：
     一万比五万矮一截是排版本意，逐张对齐会把所有字拉成一般大。

输入（外部素材，不参与运行时）：
    素材/麻将相关素材/mahjong_graphic-main/
      PNG 位图/透明背景 Transparent background/800px宽 weight 800px/

输出（固化进项目，运行时只认这两个文件）：
    casino2d/assets/mahjong/tiles/faces.webp
    casino2d/assets/mahjong/tiles/faces.json

跑法：
    python casino2d/tools/bake-tile-faces.py
"""

import json
import os
import sys
from datetime import datetime, timezone

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

SRC_DIR = os.path.join(
    ROOT, '素材', '麻将相关素材', 'mahjong_graphic-main', 'PNG 位图',
    '透明背景 Transparent background', '800px宽 weight 800px')
OUT_DIR = os.path.join(ROOT, 'casino2d', 'assets', 'mahjong', 'tiles')

# ═════ 牌表 ═════

# 标准日麻 34 种 + 3 张赤五。不含花牌（立直麻将不用）。
FACES = (
    [f'{n}m' for n in range(1, 10)]
    + [f'{n}p' for n in range(1, 10)]
    + [f'{n}s' for n in range(1, 10)]
    + [f'{n}z' for n in range(1, 8)]
    + ['0m', '0p', '0s']
)

# ═════ 图集尺寸 ═════

# 牌面长宽比，必须跟 js/mahjong/layout.js 的 TILE.height / TILE.width 一致。
# 这个值取自旧版参考实现（.145 / .105）。
TILE_ASPECT = 1.381

CELL_H = 332
CELL_W = round(CELL_H / TILE_ASPECT)   # 240
COLS, ROWS = 8, 5                      # 40 格，装 37 张结有富余

# 并集包围盒按高度铺到单格的多少。
# 旧版是把整张牌面 PNG 铺到牌高的 97.2%，这里取 0.96 略留余地。
ART_FILL = 0.96

# 牌身象牙白。图集直接烘上不透明底色，
# 运行时就不需要 alpha 混合，也就没有透明排序问题。
BG = (247, 242, 228, 255)

# ═════ 白板 ═════

# 这套素材里 5z（白）是空白牌，没有单独的透明背景图。
# 完全空白在屏幕上很像“贴图没加载出来”，所以按雀魂的做法画一圈薄框。
# 不想要这圈框就把 HAKU_FRAME 改成 None。
HAKU_FRAME = {
    'color': (36, 52, 84, 255),   # 取自雀魂样式 5z.png 里的深青
    'inset': 0.13,                # 相对单格宽的内缩
    'width': 0.020,               # 相对单格宽的线宽
    'radius': 0.06,
}


def load_art(face):
    """取单张牌面的透明原图。白板返回 None，由调用方自己画。"""
    path = os.path.join(SRC_DIR, face + '.png')
    if not os.path.exists(path):
        return None
    return Image.open(path).convert('RGBA')


def union_box(images):
    """求所有牌面不透明区域的并集包围盒。

    用并集而不是逐张包围盒：各牌字形大小本来就不一样（一万矮、五万高），
    那是排版本意。按同一个框裁才能只去掉画布统一的空白、保留相对差异。
    """
    x0, y0 = 10 ** 9, 10 ** 9
    x1, y1 = -1, -1
    for im in images:
        mask = np.array(im)[..., 3] > 16
        if not mask.any():
            continue
        ys, xs = np.where(mask)
        x0, x1 = min(x0, int(xs.min())), max(x1, int(xs.max()))
        y0, y1 = min(y0, int(ys.min())), max(y1, int(ys.max()))
    if x1 < 0:
        raise SystemExit('所有牌面都是空的，检查素材目录')
    return x0, y0, x1 + 1, y1 + 1


def draw_haku(cell):
    """画白板：空牌面 + 一圈圆角薄框。"""
    if not HAKU_FRAME:
        return
    d = ImageDraw.Draw(cell)
    inset = round(CELL_W * HAKU_FRAME['inset'])
    width = max(2, round(CELL_W * HAKU_FRAME['width']))
    radius = round(CELL_W * HAKU_FRAME['radius'])
    d.rounded_rectangle(
        [inset, inset, CELL_W - 1 - inset, CELL_H - 1 - inset],
        radius=radius, outline=HAKU_FRAME['color'], width=width)


def main():
    if not os.path.isdir(SRC_DIR):
        sys.exit('找不到牌面素材目录：%s' % SRC_DIR)

    os.makedirs(OUT_DIR, exist_ok=True)

    arts = {}
    missing = []
    for face in FACES:
        art = load_art(face)
        if art is None:
            missing.append(face)
        else:
            arts[face] = art

    for face in missing:
        if face != '5z':
            sys.exit('牌面既没有素材也没有合成规则：%s' % face)

    ux0, uy0, ux1, uy1 = union_box(arts.values())
    uw, uh = ux1 - ux0, uy1 - uy0

    # 并集按高度铺满 ART_FILL，等比缩放；太宽则改按宽度受限。
    art_h = round(CELL_H * ART_FILL)
    art_w = round(art_h * uw / uh)
    if art_w > CELL_W:
        art_w = CELL_W
        art_h = round(art_w * uh / uw)
    off_x = (CELL_W - art_w) // 2
    off_y = (CELL_H - art_h) // 2

    atlas_w, atlas_h = CELL_W * COLS, CELL_H * ROWS
    atlas = Image.new('RGBA', (atlas_w, atlas_h), BG)

    entries = {}
    synthesized = []

    for i, face in enumerate(FACES):
        col, row = i % COLS, i // COLS
        x, y = col * CELL_W, row * CELL_H

        cell = Image.new('RGBA', (CELL_W, CELL_H), BG)
        art = arts.get(face)

        if art is None:
            draw_haku(cell)
            synthesized.append(face)
        else:
            cropped = art.crop((ux0, uy0, ux1, uy1))
            cropped = cropped.resize((art_w, art_h), Image.LANCZOS)
            cell.alpha_composite(cropped, (off_x, off_y))

        atlas.alpha_composite(cell, (x, y))
        entries[face] = {'col': col, 'row': row,
                      'x': x, 'y': y, 'w': CELL_W, 'h': CELL_H}

    out_img = os.path.join(OUT_DIR, 'faces.webp')
    atlas.convert('RGB').save(out_img, 'WEBP', quality=94, method=6)

    meta = {
        'generatedAt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'generator': 'casino2d/tools/bake-tile-faces.py',
        'source': '素材/麻将相关素材/mahjong_graphic-main'
                  '/PNG 位图/透明背景 Transparent background/800px宽',
        'license': 'M+ FONT LICENSE（见素材包 LICENSE）',
        'atlas': {
            'file': 'faces.webp',
            'width': atlas_w,
            'height': atlas_h,
            'cols': COLS,
            'rows': ROWS,
            'cellWidth': CELL_W,
            'cellHeight': CELL_H,
        },
        # 运行时拿这个数跟 TILE.height / TILE.width 对账，对不上就说明字会被拉变形。
        'tileAspect': round(CELL_H / CELL_W, 4),
        'artFill': ART_FILL,
        'unionBox': [ux0, uy0, ux1, uy1],
        # 牌身底色已烘进图集；牌背是纯色，不需要贴图。
        'bodyColor': '#%02x%02x%02x' % BG[:3],
        'synthesized': synthesized,
        'order': FACES,
        'faces': entries,
    }

    out_meta = os.path.join(OUT_DIR, 'faces.json')
    with open(out_meta, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write('\n')

    size_kb = os.path.getsize(out_img) / 1024
    print('图集  %dx%d  单格 %dx%d（长宽比 %.3f）  %d/%d 格  %.0f KB'
          % (atlas_w, atlas_h, CELL_W, CELL_H, CELL_H / CELL_W,
             len(FACES), COLS * ROWS, size_kb))
    print('并集  x[%d,%d] y[%d,%d] 即 %dx%d，铺到单格 %.1f%% 宽 × %.1f%% 高'
          % (ux0, ux1 - 1, uy0, uy1 - 1, uw, uh,
             100 * art_w / CELL_W, 100 * art_h / CELL_H))
    print('合成  %s' % (' '.join(synthesized) or '无'))
    print('输出  %s' % os.path.relpath(out_img, ROOT))
    print('      %s' % os.path.relpath(out_meta, ROOT))


if __name__ == '__main__':
    main()
