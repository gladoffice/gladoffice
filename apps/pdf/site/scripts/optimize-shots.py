#!/usr/bin/env python3
"""Turn the raw captures in site/.shots/ into the committed WebP assets in site/src/assets/shots/.

Also renders the before/after pair for the homepage slider with Poppler (pdftoppm), i.e. with a
different PDF engine than the app's: the original site/demo/proposal.pdf and the file the app
saved, site/demo/proposal-edited.pdf, cropped to the payment terms on page 2.

Usage: python3 site/scripts/optimize-shots.py   (needs Pillow and poppler-utils)
"""
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

SITE = Path(__file__).resolve().parent.parent
RAW = SITE / ".shots"
OUT = SITE / "src" / "assets" / "shots"
DEMO = SITE / "demo"
LANGS = ["en", "fr", "zh-CN", "zh-TW"]
VIEWS = ["edit", "forms", "review", "layout", "convert", "protect"]


def webp(img: Image.Image, name: str, width: int, quality: int = 82) -> None:
    if img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(OUT / f"{name}.webp", "WEBP", quality=quality, method=6)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for view in VIEWS:
        for lang in LANGS:
            src = Image.open(RAW / f"{view}-{lang}.png").convert("RGB")
            # 2880 px captures: a 1600 px large variant and an 960 px small one.
            webp(src, f"{view}-{lang}", 1600)
            webp(src, f"{view}-{lang}-960", 960)
    for crop in ["forms-page", "review-page"]:
        webp(Image.open(RAW / f"{crop}.png").convert("RGB"), crop, 1200)

    # Before/after: page 2 at 3x (216 dpi), cropped around the payment terms box.
    # PDF-point box (from `pdftotext -bbox`): the grey terms panel, y 424..518 from the page top.
    with tempfile.TemporaryDirectory() as tmp:
        for name, pdf in [("before", DEMO / "proposal.pdf"), ("after", DEMO / "proposal-edited.pdf")]:
            prefix = Path(tmp) / name
            subprocess.run(["pdftoppm", "-r", "216", "-f", "2", "-l", "2", "-png", str(pdf), str(prefix)], check=True)
            page = Image.open(next(Path(tmp).glob(f"{name}-*.png"))).convert("RGB")
            scale = 216 / 72
            box = (62 * scale, 424 * scale, 534 * scale, 518 * scale)
            webp(page.crop(tuple(round(v) for v in box)), f"terms-{name}", 1440, quality=88)
    print(f"wrote {len(list(OUT.glob('*.webp')))} files to {OUT}")


if __name__ == "__main__":
    main()
