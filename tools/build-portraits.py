"""把抠好的半身像压成资料卡可用的 WebP。

原图 1500×2000 左右、单张 2~4MB，而卡片实际只有 120px 宽。
直接用原图：八张图解码后近 100MB 位图常驻内存，低端机会卡。
这里统一裁到 2× 显示尺寸，并保留 alpha。

用法：python tools/build-portraits.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT.parent / "素材" / "抠好的半身像"
OUT = ROOT / "assets" / "profiles"

# 卡片显示宽约 120px，留 2× 给高分屏；高度按 3:4 卡片比例上限。
TARGET_W = 320
TARGET_H = 440
QUALITY = 82

# 文件名 → 稳定的短名（与 NPCS.avatar 对应）
SLUGS = {
    "harry-potter": "harry",
    "hermione-granger": "hermione",
    "ron-weasley": "ron",
    "draco-malfoy": "draco",
    "luna-lovegood": "luna",
    "ginny-weasley": "ginny",
    "cedric-diggory": "cedric",
    "arthur-weasley": "arthur",
}


def slug_for(name: str) -> str:
    for prefix, slug in SLUGS.items():
        if name.startswith(prefix):
            return slug
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    total_src = 0
    total_out = 0

    for path in sorted(SRC.glob("*.png")):
        slug = slug_for(path.stem)
        img = Image.open(path).convert("RGBA")

        # 只缩不拉：按“包住目标框”缩放，再从顶部居中裁切。
        # 从顶部而不是正中心裁：半身像的脸在上方，卡片只露脸和肩。
        scale = max(TARGET_W / img.width, TARGET_H / img.height)
        resized = img.resize(
            (max(1, round(img.width * scale)), max(1, round(img.height * scale))),
            Image.LANCZOS,
        )
        left = (resized.width - TARGET_W) // 2
        box = (left, 0, left + TARGET_W, TARGET_H)
        cropped = resized.crop(box)

        dst = OUT / f"{slug}.webp"
        cropped.save(dst, "WEBP", quality=QUALITY, method=6)

        src_kb = path.stat().st_size / 1024
        out_kb = dst.stat().st_size / 1024
        total_src += src_kb
        total_out += out_kb
        manifest[slug] = {
            "file": f"{slug}.webp",
            "source": path.name,
            "width": TARGET_W,
            "height": TARGET_H,
        }
        print(f"{slug:<9} {src_kb:8.0f} KB -> {out_kb:6.1f} KB   {path.name}")

    (OUT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"\n共 {len(manifest)} 张：{total_src / 1024:.1f} MB -> {total_out / 1024:.2f} MB")


if __name__ == "__main__":
    main()
