#!/usr/bin/env python3
"""Open Graph preview images (1200x630), one per site language, from the real screenshots.

Writes site/src/assets/og/og-<lang>.png. Needs Pillow, the Geist TTFs in node_modules, and for
Chinese the Noto Sans CJK Bold collection (fonts-noto-cjk).
Usage: python3 site/scripts/make-og.py
"""
import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SITE = Path(__file__).resolve().parent.parent
ROOT = SITE.parent
OUT = SITE / "src" / "assets" / "og"
GEIST = ROOT / "node_modules/geist/dist/fonts/geist-sans"
W, H = 1200, 630
BG, INK, MUTED, ACCENT = (246, 247, 250), (18, 21, 28), (98, 106, 124), (23, 75, 232)
CJK_BOLD = subprocess.run(["fc-match", "-f", "%{file}", "Noto Sans CJK SC:bold"], capture_output=True, text=True).stdout
# Index inside NotoSansCJK-Bold.ttc: 0 JP, 1 KR, 2 SC, 3 TC, 4 HK.
CJK_INDEX = {"zh-CN": 2, "zh-TW": 3}


def title_font(lang: str, size: int) -> ImageFont.FreeTypeFont:
    if lang in CJK_INDEX:
        return ImageFont.truetype(CJK_BOLD, size, index=CJK_INDEX[lang])
    return ImageFont.truetype(str(GEIST / "Geist-SemiBold.ttf"), size)


def body_font(lang: str, size: int) -> ImageFont.FreeTypeFont:
    if lang in CJK_INDEX:
        return ImageFont.truetype(CJK_BOLD.replace("Bold", "Regular"), size, index=CJK_INDEX[lang])
    return ImageFont.truetype(str(GEIST / "Geist-Regular.ttf"), size)


def strings(lang: str) -> dict:
    if lang == "zh-TW":
        out = subprocess.run(
            ["node", "--input-type=module", "-e",
             "import {readFileSync} from 'node:fs'; import {convertTreeToZhTw} from './scripts/generate-zh-tw.mjs';"
             "process.stdout.write(JSON.stringify(convertTreeToZhTw(JSON.parse(readFileSync('site/src/i18n/zh-CN.json','utf8')))))"],
            cwd=ROOT, capture_output=True, text=True, check=True).stdout
        tree = json.loads(out)
        # The approved slogan comes from the app's zh-TW strings, not from OpenCC.
        tree["hero"]["title"] = json.loads((ROOT / "src/locales/zh-TW.json").read_text())["app"]["tagline"]
        return tree
    return json.loads((SITE / "src/i18n" / f"{lang}.json").read_text())


def wrap(draw, text, font, width):
    """Greedy wrap that keeps Latin words whole and lets CJK break between characters."""
    import re
    # A "word" is any run without spaces or CJK characters (so French accents stay inside words).
    tokens = re.findall(r"[^\s\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+|\s+|.", text)
    lines, line = [], ""
    for tok in tokens:
        trial = line + tok
        if draw.textlength(trial.strip(), font=font) <= width or not line.strip():
            line = trial
        else:
            lines.append(line.strip())
            line = tok.lstrip()
    if line.strip():
        lines.append(line.strip())
    return lines


def make(lang: str) -> None:
    t = strings(lang)
    img = Image.new("RGB", (W, H), BG)
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((620, -220, 1420, 700), fill=(*ACCENT, 46))
    img.paste(glow.filter(ImageFilter.GaussianBlur(90)), (0, 0), glow.filter(ImageFilter.GaussianBlur(90)))

    # Screenshot bleeding off the right edge, with a soft shadow and rounded corners.
    shot = Image.open(SITE / ".shots" / f"edit-{lang}.png").convert("RGB")
    sw = 760
    shot = shot.resize((sw, round(shot.height * sw / shot.width)), Image.LANCZOS)
    x, y = 520, 150
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((x + 10, y + 30, x + sw, y + shot.height + 30), 22, fill=(20, 36, 90, 90))
    img.paste(shadow.filter(ImageFilter.GaussianBlur(28)), (0, 0), shadow.filter(ImageFilter.GaussianBlur(28)))
    mask = Image.new("L", shot.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, shot.width, shot.height), 16, fill=255)
    img.paste(shot, (x, y), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((x, y, x + sw, y + shot.height), 16, outline=(214, 219, 230), width=2)

    logo = Image.open(ROOT / "public/icons/icon-256.png").convert("RGBA").resize((56, 56), Image.LANCZOS)
    img.paste(logo, (64, 64), logo)
    d.text((134, 76), "GladOffice PDF", font=ImageFont.truetype(str(GEIST / "Geist-SemiBold.ttf"), 30), fill=INK)

    import re
    title = t["hero"]["title"]
    tf = title_font(lang, 50 if lang in CJK_INDEX else 46)
    # Two sentences like the hero: the second one in the accent colour.
    m = re.match(r"^(.+?[.\u3002\uff0c,])\s*(.+)$", title)
    parts = [m.group(1), m.group(2)] if m else [title]
    ty = 190
    for i, part in enumerate(parts):
        for line in wrap(d, part, tf, 420):
            d.text((64, ty), line, font=tf, fill=ACCENT if i == 1 else INK)
            ty += int(tf.size * 1.18)
    bf = body_font(lang, 23)
    for line in wrap(d, t["hero"]["lead"], bf, 400)[:4]:
        d.text((64, ty + 18), line, font=bf, fill=MUTED)
        ty += 33
    OUT.mkdir(parents=True, exist_ok=True)
    img.save(OUT / f"og-{lang}.png", optimize=True)


for lang in ["en", "fr", "zh-CN", "zh-TW"]:
    make(lang)
print(f"wrote {OUT}")
