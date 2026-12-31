# SPDX-License-Identifier: Apache-2.0
"""The made pictures the font finder is measured on (docs/spec/fonts.md, Identify a font).

`python3 tools/font-shapes/made-set.py <folder> [seed] [scale]` draws lines of text in hosted fonts
with FreeType, a different renderer from the finder's own: 16, 24 and 40 px, clean, JPEG with
noise, light on dark, and turned 1 to 3 degrees; Latin, Chinese and Japanese. Needs fonttools,
brotli and Pillow. `bun tools/font-shapes/measure.ts <folder>` reads it.
"""

import io
import json
import random
import sys
from pathlib import Path

import numpy as np
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageDraw, ImageFont

HOSTED = Path(__file__).resolve().parents[2] / "packages/fonts/hosted"
FAMILIES = json.loads((HOSTED / "manifest.json").read_text())["families"]
SHARE = {"sans": 24, "serif": 16, "display": 8, "handwriting": 8, "mono": 4}
TEXTS = {
    "latin": [
        "Summer Sale Ends Friday",
        "Quarterly Report 2026",
        "The quick brown fox",
        "Annual General Meeting",
        "Fresh Coffee and Cake",
        "Please mind the gap",
        "Grand Opening Tonight",
        "Invoice Number 48213",
        "Museum of Modern Art",
        "Music Festival Berlin",
        "Welcome to Our Village",
        "Handmade with Love",
    ],
    "chinese-simplified": ["春季新品发布会", "欢迎光临我们的店", "年度工作报告", "今日特价"],
    "japanese": ["春の新作発表会", "いらっしゃいませ", "年次報告書", "本日のおすすめ"],
}
LIGHT = [((20, 20, 20), (255, 255, 255)), ((30, 60, 140), (240, 236, 220)), ((200, 40, 40), (255, 255, 255))]
DARK = [((255, 255, 255), (24, 28, 40)), ((250, 220, 90), (90, 20, 60))]
# drawn larger and reduced: no hinting, and a random place within a pixel
OVER = 4


def covers(ranges, code):
    if ranges is None:
        return True
    for part in ranges.split(","):
        low, _, high = part.strip()[2:].partition("-")
        if int(low, 16) <= code <= int(high or low, 16):
            return True
    return False


def fonts_for(slug, text, weight, italic, size, cache):
    """the Pillow font of each character's slice"""
    listed = json.loads((HOSTED / slug / "faces.json").read_text())
    out = {}
    for char in set(text):
        fits = [
            f
            for f in listed["faces"]
            if bool(f.get("italic")) == italic
            and f["weight"][0] <= weight <= f["weight"][1]
            and covers(None if f.get("r") is None else listed["ranges"][f["r"]], ord(char))
        ]
        if not fits:
            return None
        file = fits[-1]["file"]
        key = (file, weight)
        if key not in cache:
            font = TTFont(HOSTED / slug / file)
            cut = subset.Subsetter(subset.Options(layout_features=["kern"]))
            cut.populate(text="".join(set("".join(sum(TEXTS.values(), [])))))
            cut.subset(font)
            if "fvar" in font:
                axes = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
                font = instancer.instantiateVariableFont(font, {**axes, "wght": weight} if "wght" in axes else axes)
            font.flavor = None
            data = io.BytesIO()
            font.save(data)
            cache[key] = (data.getvalue(), set(font.getBestCmap() or {}))
        data, has = cache[key]
        if ord(char) not in has:
            return None
        out[char] = ImageFont.truetype(io.BytesIO(data), size, layout_engine=ImageFont.Layout.BASIC)
    return out


def draw_line(rng, fonts, words, size, turn):
    pad = size * OVER
    joiner = " " if len(words) > 1 else ""
    x, y = pad + rng.randrange(OVER), pad // 2 + rng.randrange(OVER)
    layers = []
    width = int(sum(fonts[c].getlength(c) for c in joiner.join(words))) + 2 * pad
    canvas = (width - width % OVER + OVER, 3 * pad)
    for word in words:
        layer = Image.new("L", canvas, 0)
        pen = ImageDraw.Draw(layer)
        same = len({id(fonts[c]) for c in word}) == 1 or len(words) > 1
        for piece in [word] if same else word:
            pen.text((x, y + pad), piece, font=fonts[piece[0]], fill=255, anchor="ls")
            x += fonts[piece[0]].getlength(piece)
        if joiner:
            x += fonts[" "].getlength(" ")
        layers.append(layer.rotate(turn, Image.BICUBIC) if turn else layer)
    boxes = []
    for layer in layers:
        box = layer.getbbox()
        if not box:
            return None
        # the boxes OCR gives are a little off
        boxes.append([v / OVER + rng.uniform(-0.04, 0.04) * size for v in box])
    whole = Image.fromarray(np.maximum.reduce([np.asarray(im) for im in layers]))
    return np.asarray(whole.resize((canvas[0] // OVER, canvas[1] // OVER), Image.BOX)) / 255, boxes


def main():
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    rng = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1
    chosen = []
    for category, count in SHARE.items():
        names = sorted(n for n, f in FAMILIES.items() if f["category"] == category and not f.get("math"))
        rng.shuffle(names)
        chosen += [(n, "latin") for n in names[: round(count * scale)]]
    for script in ("chinese-simplified", "japanese"):
        chosen += [(n, script) for n, f in sorted(FAMILIES.items()) if script in f["subsets"]]
    rows = []
    for name, script in chosen:
        family, cache = FAMILIES[name], {}
        for size in (16, 24, 40):
            for look in ("clean", "jpeg", "dark", "turned"):
                weights = [w for w in family["weights"] if w in (400, 700)] or family["weights"]
                if rng.random() < 0.2:
                    weights = [w for w in family["weights"] if 300 <= w <= 700] or weights
                weight = rng.choice(weights)
                italic = script == "latin" and bool(family.get("italic")) and rng.random() < 0.15
                text = rng.choice(TEXTS[script])
                fonts = fonts_for(family["slug"], text, weight, italic, size * OVER, cache)
                if not fonts:
                    continue
                words = text.split(" ")
                turn = rng.uniform(1, 3) * rng.choice([-1, 1]) if look == "turned" else 0
                drawn = draw_line(rng, fonts, words, size, turn)
                if not drawn:
                    continue
                ink, boxes = drawn
                fg, bg = rng.choice(DARK if look == "dark" else LIGHT)
                pixels = ink[..., None] * np.array(fg) + (1 - ink[..., None]) * np.array(bg)
                if look == "jpeg":
                    pixels += np.random.default_rng(len(rows)).normal(0, 4, pixels.shape)
                picture = Image.fromarray(np.clip(pixels, 0, 255).round().astype(np.uint8))
                if look == "jpeg":
                    data = io.BytesIO()
                    picture.save(data, "JPEG", quality=60)
                    picture = Image.open(data)
                file = f"{len(rows)}.png"
                picture.save(folder / file)
                rows.append(
                    dict(file=file, family=name, script=script, weight=weight, italic=italic, size=size)
                    | dict(look=look, words=words, boxes=boxes)
                )
    (folder / "set.json").write_text(json.dumps(rows))
    print(f"{len(rows)} pictures of {len(chosen)} families in {folder}")


main()
