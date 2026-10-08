#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Grok 4.6 xhigh — 50 gallery-grade templates (g2172–g2221).

Each slot is a unique brief: demand-weighted category, balanced subject,
native-script copy, script-matched fonts. Run from packages/templates:

    python3 scripts/generate-grok46-xhigh-50.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

AUTHOR = "Grok 4.6 xhigh"
OUT = Path(__file__).resolve().parent.parent / "templates"

DIMS = {
    "social-post": (1080, 1080),
    "social-story": (1080, 1920),
    "presentation": (1920, 1080),
    "poster": (1296, 1728),
    "flyer": (794, 1123),
    "business-card": (525, 300),
    "resume": (816, 1056),
    "invitation": (1000, 1400),
    "menu": (794, 1123),
    "newsletter": (816, 1056),
    "youtube-thumbnail": (1280, 720),
    "infographic": (800, 2000),
    "logo": (500, 500),
    "quote": (1080, 1080),
    "announcement": (1080, 1350),
    "brochure": (1123, 794),
    "email": (600, 1100),
    "mobile-video": (1080, 1920),
    "photo-collage": (1080, 1080),
    "website": (1440, 1024),
    "card": (1400, 1000),
}

PREFIX = {"social-story": "story", "youtube-thumbnail": "youtube"}

FILTERS = {
    "brightness": 100,
    "contrast": 100,
    "saturate": 100,
    "blur": 0,
    "grayscale": 0,
    "sepia": 0,
    "hueRotate": 0,
}


def r(v):
    return int(round(v))


def unit(ch: str) -> float:
    o = ord(ch)
    if (
        0x3040 <= o <= 0x30FF
        or 0x3400 <= o <= 0x4DBF
        or 0x4E00 <= o <= 0x9FFF
        or 0xF900 <= o <= 0xFAFF
        or 0xAC00 <= o <= 0xD7AF
    ):
        return 1.0
    if 0x0600 <= o <= 0x06FF:
        return 0.5
    return 0.62


def line_units(s: str) -> float:
    return sum(unit(c) for c in s)


def wrap_text(value: str, width: float, font_size: float, tracking: float = 0.0) -> str:
    """Wrap so every line stays under the validator's 1.45 overflow ceiling."""
    if width <= 0 or font_size <= 0:
        return value
    max_units = (width * 1.32) / (font_size * (1 + tracking))
    out = []
    for raw in str(value).split("\n"):
        if line_units(raw) <= max_units:
            out.append(raw)
            continue
        # Prefer spaces; otherwise hard-break CJK/Thai-ish runs
        if " " in raw.strip():
            cur = ""
            for word in raw.split():
                cand = f"{cur} {word}".strip()
                if line_units(cand) <= max_units:
                    cur = cand
                else:
                    if cur:
                        out.append(cur)
                    if line_units(word) > max_units:
                        buf = ""
                        for ch in word:
                            if buf and line_units(buf + ch) > max_units:
                                out.append(buf)
                                buf = ch
                            else:
                                buf += ch
                        cur = buf
                    else:
                        cur = word
            if cur:
                out.append(cur)
        else:
            buf = ""
            for ch in raw:
                if buf and line_units(buf + ch) > max_units:
                    out.append(buf)
                    buf = ch
                else:
                    buf += ch
            if buf:
                out.append(buf)
    return "\n".join(out) if out else value


def fit_size(value: str, width: float, size: float, tracking: float = 0.0) -> float:
    longest = max((line_units(ln) for ln in str(value).split("\n")), default=0)
    if not longest:
        return size
    natural = longest * size * (1 + tracking)
    limit = width * 1.32
    if natural <= limit:
        return size
    return max(6.0, size * (limit / natural))


def hex_to_rgb(h: str):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def rgba(h: str, a: float) -> str:
    rr, gg, bb = hex_to_rgb(h)
    if a <= 0:
        return f"rgba({rr},{gg},{bb},0)"
    a = round(a, 3)
    return f"rgba({rr},{gg},{bb},{a})"


def lin(a, b, angle=135, mid=None):
    stops = [{"color": a, "offset": 0}]
    if mid:
        stops.append({"color": mid, "offset": 0.5})
    stops.append({"color": b, "offset": 1})
    return {"type": "linear", "angle": angle, "stops": stops}


def rad(c0, c1=None, a0=0.7):
    if c1 is None:
        c1 = rgba(c0, 0) if c0.startswith("#") else "rgba(0,0,0,0)"
        c0a = rgba(c0, a0) if c0.startswith("#") else c0
    else:
        c0a = c0
    return {
        "type": "radial",
        "angle": 0,
        "stops": [{"color": c0a, "offset": 0}, {"color": c1, "offset": 1}],
    }


class Page:
    def __init__(self, W, H, bg, pid="p1"):
        self.W = W
        self.H = H
        self.bg = bg
        self.pid = pid
        self.els = []
        self._n = 0

    def nid(self, prefix):
        self._n += 1
        return f"{prefix}-{self._n}"

    def shape(self, shape_id, x, y, w, h, fill, **k):
        el = {
            "id": k.pop("id", self.nid("s")),
            "type": "shape",
            "shapeId": shape_id,
            "x": r(x),
            "y": r(y),
            "width": r(w),
            "height": r(h),
            "rotation": k.get("rotation", 0),
            "opacity": k.get("opacity", 1),
            "fill": fill,
            "strokeWidth": k.get("strokeWidth", 0),
        }
        if k.get("stroke"):
            el["stroke"] = k["stroke"]
        if k.get("strokeStyle"):
            el["strokeStyle"] = k["strokeStyle"]
        if k.get("shadow"):
            el["shadow"] = k["shadow"]
        self.els.append(el)
        return el

    def line(self, x, y, w, stroke, **k):
        el = {
            "id": k.pop("id", self.nid("l")),
            "type": "line",
            "x": r(x),
            "y": r(y),
            "width": r(w),
            "height": k.get("height", 2),
            "rotation": k.get("rotation", 0),
            "opacity": k.get("opacity", 1),
            "stroke": stroke,
            "strokeWidth": k.get("strokeWidth", 2),
            "strokeStyle": k.get("strokeStyle", "solid"),
            "startCap": k.get("startCap", "none"),
            "endCap": k.get("endCap", "none"),
        }
        self.els.append(el)
        return el

    def image(self, x, y, w, h, **k):
        el = {
            "id": k.pop("id", self.nid("img")),
            "type": "image",
            "x": r(x),
            "y": r(y),
            "width": r(w),
            "height": r(h),
            "rotation": k.get("rotation", 0),
            "opacity": k.get("opacity", 1),
            "src": "",
            "cropX": k.get("cropX", 0.5),
            "cropY": k.get("cropY", 0.5),
            "cropScale": k.get("cropScale", 1),
            "radius": k.get("radius", 0),
            "flipH": k.get("flipH", False),
            "flipV": k.get("flipV", False),
            "filters": {**FILTERS, **(k.get("filters") or {})},
        }
        if k.get("shadow"):
            el["shadow"] = k["shadow"]
        if k.get("borderColor"):
            el["borderColor"] = k["borderColor"]
        if k.get("borderWidth"):
            el["borderWidth"] = k["borderWidth"]
        self.els.append(el)
        return el

    def text(self, value, x, y, w, h, font, size, weight, color, **k):
        tracking = k.get("letterSpacing", 0)
        size = fit_size(value, w, size, tracking)
        value = wrap_text(value, w, size, tracking)
        el = {
            "id": k.pop("id", self.nid("t")),
            "type": "text",
            "x": r(x),
            "y": r(y),
            "width": r(w),
            "height": r(h),
            "rotation": k.get("rotation", 0),
            "opacity": k.get("opacity", 1),
            "text": value,
            "fontFamily": font,
            "fontSize": r(size),
            "fontWeight": int(weight),
            "italic": k.get("italic", False),
            "underline": k.get("underline", False),
            "strike": k.get("strike", False),
            "align": k.get("align", "left"),
            "lineHeight": k.get("lineHeight", 1.2),
            "letterSpacing": tracking,
            "color": color,
            "autoHeight": True,
        }
        if k.get("shadow"):
            el["shadow"] = k["shadow"]
        if k.get("backgroundColor"):
            el["backgroundColor"] = k["backgroundColor"]
        if k.get("strokeColor"):
            el["strokeColor"] = k["strokeColor"]
        if k.get("strokeWidth"):
            el["strokeWidth"] = k["strokeWidth"]
        self.els.append(el)
        return el

    def dump(self):
        return {"id": self.pid, "background": self.bg, "elements": self.els}


def pack(meta, pages):
    cat = meta["category"]
    W, H = DIMS[cat]
    slug = f"{PREFIX.get(cat, cat)}-{meta['stem']}-g{meta['g']}"
    return {
        "id": slug,
        "name": meta["name"],
        "category": cat,
        "author": AUTHOR,
        "tags": meta["tags"],
        "width": W,
        "height": H,
        "palette": meta["palette"],
        "description": meta["description"],
        "i18n": {
            "zh": {
                "name": meta["zh_name"],
                "tags": meta["zh_tags"],
                "description": meta["zh_desc"],
            },
            "fr": {
                "name": meta["fr_name"],
                "tags": meta["fr_tags"],
                "description": meta["fr_desc"],
            },
        },
        "pages": pages,
    }


def save(doc):
    path = OUT / f"{doc['id']}.json"
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("wrote", path.name, "pages", len(doc["pages"]), "els", [len(p["elements"]) for p in doc["pages"]])


def dots(page, cx, cy, n, spread, color, size=8, op=0.35):
    for i in range(n):
        ang = (i / n) * math.tau + 0.2
        page.shape(
            "circle",
            cx + math.cos(ang) * spread - size / 2,
            cy + math.sin(ang) * spread - size / 2,
            size,
            size,
            color,
            opacity=op,
        )


def motif_row(page, y, W, motif, color, count=9, size=18, gap=None, op=0.28):
    gap = gap or W / (count + 1)
    for i in range(count):
        page.shape(motif, gap * (i + 1) - size / 2, y, size, size, color, opacity=op, rotation=i * 12)


# ─────────────────────────────────────────────────────────────────────────────
# Unique builders
# ─────────────────────────────────────────────────────────────────────────────


def t_matcha():
    W, H = DIMS["social-post"]
    pal = ["#f3f6ef", "#1e3a2b", "#7ea05a", "#c45c26", "#d7e4c8"]
    p = Page(W, H, lin("#f7faf3", "#e7efdc", 160))
    p.shape("circle" , -180, -160, 520, 520, rad("#7ea05a", a0=0.35), opacity=0.9)
    p.shape("circle" , 760, 720, 480, 480, rad("#c45c26", a0=0.22), opacity=0.85)
    p.shape("leaf", 86, 92, 42, 64, "#7ea05a", rotation=-28, opacity=0.9)
    p.shape("leaf", 124, 78, 36, 56, "#1e3a2b", rotation=18, opacity=0.55)
    p.shape("circle", 270, 236, 540, 540, "#d7e4c8", opacity=0.95)
    p.shape("ring", 246, 212, 588, 588, "#1e3a2b", opacity=0.12)
    p.image(300, 266, 480, 480, radius="circle", filters={"saturate": 86, "contrast": 108},
            shadow={"x": 0, "y": 18, "blur": 36, "color": "rgba(30,58,43,0.22)"})
    p.shape("frame-border", 292, 258, 496, 496, "transparent", stroke="#1e3a2b", strokeWidth=2, opacity=0.35)
    p.text("宇治 · 茶の湯", 80, 70, 920, 40, "Noto Sans JP", 18, 500, "#c45c26",
           align="center", letterSpacing=0.42, lineHeight=1.2)
    p.text("一碗の静けさ", 90, 820, 900, 90, "Shippori Mincho", 64, 600, "#1e3a2b",
           align="center", letterSpacing=-0.03, lineHeight=1.05)
    p.text("朝の薄茶と、茶碗の緑", 140, 910, 800, 40, "Noto Sans JP", 22, 400, "#1e3a2b",
           align="center", letterSpacing=0.08, opacity=0.8)
    p.line(390, 968, 300, "#7ea05a", strokeWidth=2)
    p.text("菟道池べり  ·  土曜 8:00", 140, 990, 800, 36, "Noto Sans JP", 16, 400, "#1e3a2b",
           align="center", letterSpacing=0.18, opacity=0.7)
    return pack({
        "g": 2172, "category": "social-post", "stem": "uji-matcha-chawan-morning",
        "name": "Uji Morning Chawan",
        "tags": ["social-post", "japanese", "matcha", "tea", "kyoto", "minimal", "green", "ceramic", "wellness", "editorial"],
        "palette": pal,
        "description": "A quiet Uji tea-ceremony square: a circular chawan photo floats on moss-and-cream, framed by two ink-wash leaves and Shippori Mincho.",
        "zh_name": "宇治朝茶茶碗",
        "zh_tags": ["社交帖", "日本", "抹茶", "茶道", "京都", "留白", "绿色"],
        "zh_desc": "宇治茶道方图：圆形茶碗照片停在苔绿与米白之间，两片淡墨茶葉与明朝体标题压住下沿。",
        "fr_name": "Bol de matcha à Uji",
        "fr_tags": ["post", "japon", "matcha", "thé", "kyoto", "minimal", "vert"],
        "fr_desc": "Un carré de cérémonie du thé à Uji : le chawan circulaire flotte sur mousse et crème, encadré de deux feuilles à l'encre.",
    }, [p.dump()])


def t_hammam():
    W, H = DIMS["social-post"]
    pal = ["#1a2e2a", "#f3ebe0", "#c4a574", "#8c3b2a", "#2f5a54"]
    p = Page(W, H, lin("#142622", "#1f3a36", 125))
    p.shape("blob-2", 620, -80, 620, 620, rad("#c4a574", a0=0.28), opacity=0.9)
    p.shape("blob-1", -160, 640, 520, 480, rad("#8c3b2a", a0=0.2), opacity=0.8)
    p.shape("arch-ish" if False else "scalloped-edge", 0, 0, W, 70, "#c4a574", opacity=0.35)
    p.shape("rounded-rect", 70, 200, 520, 700, "#f3ebe0", opacity=0.06)
    p.image(560, 210, 430, 620, radius=28, filters={"saturate": 78, "contrast": 110, "sepia": 8},
            shadow={"x": 0, "y": 22, "blur": 40, "color": "rgba(0,0,0,0.35)"})
    p.shape("frame-border", 548, 198, 454, 644, "transparent", stroke="#c4a574", strokeWidth=2)
    p.text("مراكش", 90, 250, 440, 40, "Reem Kufi", 22, 500, "#c4a574",
           align="right", letterSpacing=0.22)
    p.text("ليلة\nالحمام", 90, 320, 440, 260, "Amiri", 72, 700, "#f3ebe0",
           align="right", lineHeight=1.05, letterSpacing=0)
    p.line(250, 620, 280, "#c4a574", strokeWidth=2)
    p.text("بخار الورد وهدوء الرياض", 90, 650, 440, 70, "Noto Naskh Arabic", 22, 400, "#f3ebe0",
           align="right", lineHeight=1.45, opacity=0.85)
    p.text("رياض النور  ·  الجمعة 21:00", 90, 780, 440, 50, "Cairo", 16, 500, "#c4a574",
           align="right", letterSpacing=0.06)
    p.shape("droplet", 140, 900, 28, 40, "#c4a574", opacity=0.8)
    p.shape("droplet", 176, 916, 18, 28, "#8c3b2a", opacity=0.7)
    return pack({
        "g": 2173, "category": "social-post", "stem": "marrakech-night-hammam",
        "name": "Marrakech Night Hammam",
        "tags": ["social-post", "arabic", "marrakech", "hammam", "spa", "morocco", "gold", "steam", "wellness", "rtl"],
        "palette": pal,
        "description": "A steam-dark Marrakech spa square: gold Kufic over cedar green, a tall riad photo, and two falling droplets.",
        "zh_name": "马拉喀什夜浴",
        "zh_tags": ["社交帖", "阿拉伯文", "马拉喀什", "哈玛姆", "水疗", "摩洛哥", "金色"],
        "zh_desc": "蒸气般深色的马拉喀什浴场方图：雪松绿底上的库法体金字、瘦高庭院照片与两滴落下的水珠。",
        "fr_name": "Hammam de nuit à Marrakech",
        "fr_tags": ["post", "arabe", "marrakech", "hammam", "spa", "maroc", "or"],
        "fr_desc": "Un carré de hammam marrakchi : kufi doré sur vert cèdre, photo haute de riad, deux gouttes.",
    }, [p.dump()])


def t_hanbok():
    W, H = DIMS["social-post"]
    pal = ["#f6efe4", "#1c1c1c", "#c43c3c", "#2b4c7e", "#e8d5b0"]
    p = Page(W, H, "#f6efe4")
    p.shape("rect", 0, 0, W, 18, "#c43c3c")
    p.shape("rect", 0, H - 18, W, 18, "#2b4c7e")
    p.shape("rect", 72, 72, 936, 936, "#1c1c1c", opacity=0.04)
    p.image(120, 150, 840, 520, radius=8, filters={"saturate": 92, "contrast": 108})
    p.shape("rect", 120, 150, 18, 520, "#c43c3c")
    p.shape("rect", 942, 150, 18, 520, "#2b4c7e")
    p.text("한강 저녁", 120, 700, 840, 36, "Noto Sans KR", 18, 500, "#c43c3c",
           align="left", letterSpacing=0.28)
    p.text("한복을 입다", 110, 748, 860, 100, "Song Myung", 68, 400, "#1c1c1c",
           align="left", letterSpacing=-0.02, lineHeight=1.05)
    p.text("서촌 대여  ·  노을 산책  ·  토 16:00", 120, 860, 840, 40, "Noto Sans KR", 20, 400, "#2b4c7e",
           letterSpacing=0.04)
    p.shape("flower-5", 920, 920, 48, 48, "#c43c3c", opacity=0.9)
    p.shape("flower-5", 872, 948, 28, 28, "#2b4c7e", opacity=0.8)
    return pack({
        "g": 2174, "category": "social-post", "stem": "seoul-hanbok-han-gang",
        "name": "Hanbok by the Hangang",
        "tags": ["social-post", "korean", "hanbok", "seoul", "fashion", "han-river", "crimson", "indigo", "editorial"],
        "palette": pal,
        "description": "A Seochon hanbok-rental square: crimson and indigo bars pin a dusk river photo above Song Myung Hangul.",
        "zh_name": "汉江边的韩服",
        "zh_tags": ["社交帖", "韩文", "韩服", "首尔", "时尚", "汉江", "朱红"],
        "zh_desc": "西村韩服租赁方图：朱红与靛蓝色带压住黄昏江景，明朝感韩文标题落在下方。",
        "fr_name": "Hanbok au bord du Hangang",
        "fr_tags": ["post", "coréen", "hanbok", "séoul", "mode", "fleuve", "cramoisi"],
        "fr_desc": "Location de hanbok à Seochon : barres cramoisie et indigo autour d'une photo de fleuve au crépuscule.",
    }, [p.dump()])


def t_alebrije():
    W, H = DIMS["social-post"]
    pal = ["#1d1635", "#f8f1e3", "#f2a134", "#e23d6e", "#2eb7a6"]
    p = Page(W, H, lin("#1a1430", "#2a1d48", 150))
    for i, (sid, x, y, s, c, rot) in enumerate([
        ("star-8", 40, 50, 90, "#f2a134", 12),
        ("burst-12", 900, 40, 140, "#e23d6e", 0),
        ("flower-8", 40, 900, 110, "#2eb7a6", 20),
        ("star-4", 960, 940, 70, "#f2a134", 15),
        ("diamond", 180, 140, 36, "#e23d6e", 45),
        ("diamond", 860, 820, 28, "#2eb7a6", 45),
    ]):
        p.shape(sid, x, y, s, s, c, rotation=rot, opacity=0.85 if i < 4 else 0.55)
    p.shape("circle", 250, 230, 580, 580, "#f8f1e3", opacity=0.08)
    p.image(300, 280, 480, 480, radius="circle", filters={"saturate": 118, "contrast": 112},
            shadow={"x": 0, "y": 16, "blur": 32, "color": "rgba(0,0,0,0.35)"})
    p.shape("ring", 276, 256, 528, 528, "#f2a134", opacity=0.9)
    p.text("OAXACA  ·  TALLER", 90, 70, 900, 36, "Oswald", 18, 500, "#f2a134",
           align="center", letterSpacing=0.36)
    p.text("Alebrijes", 90, 800, 900, 90, "Lilita One", 72, 400, "#f8f1e3",
           align="center", letterSpacing=-0.02)
    p.text("Madera, anilina y bestias que sueñan", 120, 890, 840, 50, "Nunito Sans", 22, 500, "#2eb7a6",
           align="center")
    p.text("Xochimilco 12  ·  sábados", 120, 960, 840, 40, "Nunito Sans", 16, 400, "#f8f1e3",
           align="center", letterSpacing=0.14, opacity=0.75)
    return pack({
        "g": 2175, "category": "social-post", "stem": "oaxaca-alebrije-woodshop",
        "name": "Oaxaca Alebrije Workshop",
        "tags": ["social-post", "spanish", "oaxaca", "alebrije", "folk-art", "mexico", "colorful", "craft", "workshop"],
        "palette": pal,
        "description": "A carnival-dark Oaxaca craft square: a circular wood-beast photo ringed in saffron, with star and burst motifs in aniline pink and teal.",
        "zh_name": "瓦哈卡阿莱布里赫工坊",
        "zh_tags": ["社交帖", "西班牙文", "瓦哈卡", "民间工艺", "墨西哥", "彩色", "手作"],
        "zh_desc": "狂欢夜色的瓦哈卡手作方图：番红花金环托起木雕神兽照片，品红与青绿星爆点缀。",
        "fr_name": "Atelier d'alebrijes à Oaxaca",
        "fr_tags": ["post", "espagnol", "oaxaca", "alebrije", "artisanat", "mexique", "couleur"],
        "fr_desc": "Carré artisanal d'Oaxaca : photo circulaire d'une bête de bois cerclée de safran, étoiles rose aniline et teal.",
    }, [p.dump()])


def t_cricket():
    W, H = DIMS["social-post"]
    pal = ["#243018", "#f4efe4", "#e6d29a", "#c45c26", "#5c7a3a"]
    p = Page(W, H, "#243018")
    p.shape("rect", 0, 640, W, 440, lin("#1c2814", "#2c3c20", 90))
    p.shape("circle", 620, -40, 560, 560, rad("#e6d29a", a0=0.18))
    p.image(0, 0, W, 680, radius=0, filters={"saturate": 88, "contrast": 112})
    p.shape("rect", 0, 560, W, 140, lin("rgba(36,48,24,0)", "#243018", 180))
    p.shape("pill", 70, 70, 220, 44, "#c45c26")
    p.text("गली क्रिकेट", 78, 78, 204, 32, "Teko", 20, 600, "#f4efe4", align="center", letterSpacing=0.08)
    p.text("शाम की\nपारी", 64, 700, 720, 200, "Rajdhani", 72, 700, "#f4efe4",
           lineHeight=0.95, letterSpacing=-0.03)
    p.text("मुंबई मोहल्ला  ·  हर गली एक मैदान", 68, 920, 940, 50, "Hind", 22, 500, "#e6d29a")
    p.shape("circle", 920, 860, 86, 86, "#c45c26")
    p.text("6", 920, 872, 86, 70, "Teko", 48, 600, "#f4efe4", align="center")
    return pack({
        "g": 2176, "category": "social-post", "stem": "mumbai-gully-cricket-dusk",
        "name": "Mumbai Gully Cricket Dusk",
        "tags": ["social-post", "hindi", "cricket", "mumbai", "sports", "street", "dusk", "devanagari", "neighborhood"],
        "palette": pal,
        "description": "A dusk gully-cricket square from Mumbai: full-bleed street photo, Devanagari display in Rajdhani, and a saffron six-badge.",
        "zh_name": "孟买巷弄板球黄昏",
        "zh_tags": ["社交帖", "印地语", "板球", "孟买", "体育", "街头", "黄昏"],
        "zh_desc": "孟买巷弄板球黄昏方图：满幅街景、Rajdhani 天城文大字，一枚藏红花「六分」徽章。",
        "fr_name": "Cricket de ruelle à Mumbai",
        "fr_tags": ["post", "hindi", "cricket", "mumbai", "sport", "rue", "crépuscule"],
        "fr_desc": "Carré de cricket de ruelle à Mumbai : photo pleine page, titrage devanagari, badge safran du six.",
    }, [p.dump()])


def t_sauna():
    W, H = DIMS["social-story"]
    pal = ["#2b211c", "#f7f1ea", "#b85c38", "#e8d5c4", "#6b5344"]
    p = Page(W, H, lin("#241c18", "#3a2c24", 180))
    p.shape("rect", 0, 0, W, 28, "#b85c38")
    p.shape("rect", 0, H - 28, W, 28, "#b85c38")
    p.shape("circle", 140, 420, 800, 800, rad("#b85c38", a0=0.22))
    p.image(150, 280, 780, 780, radius="circle", filters={"saturate": 80, "contrast": 108, "sepia": 6},
            shadow={"x": 0, "y": 24, "blur": 48, "color": "rgba(0,0,0,0.4)"})
    p.shape("ring", 126, 256, 828, 828, "#e8d5c4", opacity=0.35)
    p.text("HELSINKI  ·  LÖYLY", 90, 90, 900, 40, "Barlow Condensed", 22, 600, "#e8d5c4",
           align="center", letterSpacing=0.38)
    p.text("Sauna\nyö", 90, 1180, 900, 280, "Cormorant Garamond", 96, 500, "#f7f1ea",
           align="center", lineHeight=0.95, letterSpacing=-0.03)
    p.text("Höyry, meri ja hiljaisuus", 120, 1480, 840, 50, "Figtree", 24, 400, "#e8d5c4",
           align="center")
    p.line(390, 1560, 300, "#b85c38", strokeWidth=3)
    p.text("Hernesaari  ·  pe 21:00", 120, 1600, 840, 40, "Figtree", 16, 500, "#f7f1ea",
           align="center", letterSpacing=0.16, opacity=0.8)
    return pack({
        "g": 2177, "category": "social-story", "stem": "helsinki-loyly-sauna-night",
        "name": "Helsinki Löyly Sauna Night",
        "tags": ["story", "finnish", "sauna", "helsinki", "wellness", "steam", "nordic", "night", "vertical"],
        "palette": pal,
        "description": "A vertical Helsinki sauna story: cedar-dark field, a circular steam photo, and bilingual Löyly type in quiet serif.",
        "zh_name": "赫尔辛基夜桑拿",
        "zh_tags": ["故事", "芬兰", "桑拿", "赫尔辛基", "疗愈", "蒸汽", "北欧"],
        "zh_desc": "赫尔辛基桑拿竖版：雪松暗底、圆形蒸汽照片，安静衬线体写下 Löyly。",
        "fr_name": "Nuit de sauna à Helsinki",
        "fr_tags": ["story", "finnois", "sauna", "helsinki", "bien-être", "vapeur", "nordique"],
        "fr_desc": "Story verticale de sauna helsinkien : champ sombre, photo circulaire de vapeur, typo Löyly.",
    }, [p.dump()])


def t_krathong():
    W, H = DIMS["social-story"]
    pal = ["#0b1f3a", "#f7efe2", "#f2c14e", "#d45b4a", "#3d6ea8"]
    p = Page(W, H, lin("#071628", "#12325a", 180))
    p.shape("wave", -40, 1280, 1160, 280, "#0a2748", opacity=0.9)
    p.shape("wave", -80, 1380, 1240, 260, "#0d3058", opacity=0.85)
    for i, x in enumerate([180, 400, 640, 820]):
        p.shape("circle", x, 1320 + (i % 3) * 40, 70 + i * 8, 70 + i * 8, rad("#f2c14e", a0=0.45), opacity=0.9)
        p.shape("leaf", x + 18, 1300 + (i % 3) * 40, 22, 34, "#d45b4a", rotation=-20)
    p.image(140, 220, 800, 980, radius=36, filters={"saturate": 92, "contrast": 110})
    p.shape("frame-border", 128, 208, 824, 1004, "transparent", stroke="#f2c14e", strokeWidth=2, opacity=0.55)
    p.text("ลอยกระทง", 90, 80, 900, 50, "Prompt", 22, 500, "#f2c14e",
           align="center", letterSpacing=0.2)
    p.text("แสงบนน้ำ", 80, 1640, 920, 90, "Taviraj", 56, 600, "#f7efe2",
           align="center", letterSpacing=-0.02)
    p.text("ปิงแม่น้ำ  ·  คืนเพ็ญ พ.ย.", 100, 1740, 880, 40, "Sarabun", 20, 400, "#f2c14e",
           align="center")
    return pack({
        "g": 2178, "category": "social-story", "stem": "chiangmai-loi-krathong-river",
        "name": "Chiang Mai Loi Krathong",
        "tags": ["story", "thai", "loi-krathong", "chiang-mai", "festival", "lantern", "river", "gold", "night"],
        "palette": pal,
        "description": "A Ping-river Loi Krathong story: night navy, a tall lantern photo, gold leaf boats drifting on stacked waves.",
        "zh_name": "清迈水灯节",
        "zh_tags": ["故事", "泰文", "水灯节", "清迈", "节日", "河流", "金色"],
        "zh_desc": "清迈滨河水灯节竖版：夜海军蓝、高幅花灯照片，金叶小船漂在层叠水纹上。",
        "fr_name": "Loi Krathong à Chiang Mai",
        "fr_tags": ["story", "thaï", "loi-krathong", "chiang-mai", "fête", "lanterne", "rivière"],
        "fr_desc": "Story du Ping : marine nocturne, photo haute de lanternes, barques dorées sur des vagues empilées.",
    }, [p.dump()])


def t_glacier():
    W, H = DIMS["social-story"]
    pal = ["#0e2a3a", "#f4f7f8", "#cfe7ef", "#7e9aab", "#d27a4a"]
    p = Page(W, H, "#0e2a3a")
    p.shape("rect", 0, 0, W, 860, lin("#8ec4d6", "#dfeff4", 180))
    p.shape("triangle", -40, 620, 620, 420, "#cfe7ef", opacity=0.55)
    p.shape("triangle", 480, 560, 720, 520, "#7e9aab", opacity=0.4)
    p.image(90, 200, 900, 720, radius=8, filters={"saturate": 70, "contrast": 114})
    p.shape("rect", 0, 860, W, 1060, "#0e2a3a")
    p.text("EL CALAFATE", 90, 80, 900, 36, "Barlow Condensed", 18, 600, "#0e2a3a",
           align="center", letterSpacing=0.42)
    p.text("Hielo\nal alba", 80, 980, 920, 260, "Cormorant Garamond", 88, 500, "#f4f7f8",
           align="center", italic=True, lineHeight=0.96)
    p.text("Perito Moreno  ·  salida 5:40", 100, 1280, 880, 44, "Manrope", 20, 500, "#d27a4a",
           align="center", letterSpacing=0.08)
    p.text("Viento, crujido, luz azul.", 140, 1360, 800, 60, "Manrope", 22, 400, "#cfe7ef",
           align="center", opacity=0.85)
    p.line(390, 1460, 300, "#d27a4a", strokeWidth=2)
    p.text("Patagonia  ·  12 nov 2026", 140, 1500, 800, 40, "Manrope", 16, 500, "#7e9aab",
           align="center", letterSpacing=0.16)
    return pack({
        "g": 2179, "category": "social-story", "stem": "elcalafate-glacier-dawn",
        "name": "El Calafate Glacier Dawn",
        "tags": ["story", "spanish", "patagonia", "glacier", "travel", "dawn", "ice", "argentina", "vertical"],
        "palette": pal,
        "description": "A Patagonian dawn story: ice-blue triangles over a glacier photo, then a deep navy field with italic Spanish display.",
        "zh_name": "卡拉法特冰川黎明",
        "zh_tags": ["故事", "西班牙文", "巴塔哥尼亚", "冰川", "旅行", "黎明", "阿根廷"],
        "zh_desc": "巴塔哥尼亚黎明竖版：冰蓝三角压着冰川照片，下部海军蓝底配斜体西班牙文。",
        "fr_name": "Aube glaciaire à El Calafate",
        "fr_tags": ["story", "espagnol", "patagonie", "glacier", "voyage", "aube", "argentine"],
        "fr_desc": "Story patagonienne : triangles bleu-glace, photo de glacier, champ marine et italique espagnol.",
    }, [p.dump()])


def t_silk():
    W, H = DIMS["social-story"]
    pal = ["#3b1d2a", "#f6efe8", "#e8c9b8", "#7a3048", "#c4a07a"]
    p = Page(W, H, "#3b1d2a")
    for i in range(7):
        p.shape("rect", 40 + i * 148, 0, 36, H, "#7a3048" if i % 2 == 0 else "#c4a07a", opacity=0.12)
    p.shape("rect", 70, 160, 940, 1100, "#f6efe8")
    p.image(110, 200, 860, 640, radius=0, filters={"saturate": 82, "contrast": 108, "sepia": 10})
    p.line(160, 890, 760, "#7a3048", strokeWidth=1)
    p.text("LYON  ·  CANUTS", 110, 920, 860, 36, "Cinzel", 16, 600, "#7a3048",
           align="center", letterSpacing=0.4)
    p.text("Soie en\nloft", 110, 970, 860, 180, "Cormorant Garamond", 64, 600, "#3b1d2a",
           align="center", lineHeight=0.98)
    p.text("Atelier des pentes  ·  Croix-Rousse", 110, 1160, 860, 40, "Figtree", 18, 400, "#7a3048",
           align="center")
    p.text("visite du samedi 11:00", 110, 1210, 860, 36, "Figtree", 16, 500, "#c4a07a",
           align="center", letterSpacing=0.12)
    return pack({
        "g": 2180, "category": "social-story", "stem": "lyon-canut-silk-loft",
        "name": "Lyon Canut Silk Loft",
        "tags": ["story", "french", "lyon", "silk", "canut", "fashion", "heritage", "atelier", "vertical"],
        "palette": pal,
        "description": "A Croix-Rousse silk-loft story: burgundy warp stripes, a cream paper panel, and a loom photo above Cinzel and Garamond.",
        "zh_name": "里昂丝绸阁楼",
        "zh_tags": ["故事", "法文", "里昂", "丝绸", "时尚", "遗产", "工坊"],
        "zh_desc": "红十字山丝绸阁楼竖版：酒红经线竖纹、奶油纸板、织机照片与 Cinzel 小标。",
        "fr_name": "Loft de soie canut à Lyon",
        "fr_tags": ["story", "français", "lyon", "soie", "canut", "mode", "patrimoine"],
        "fr_desc": "Story des pentes : rayures de chaîne bordeaux, panneau crème, photo de métier à tisser.",
    }, [p.dump()])


def t_capoeira():
    W, H = DIMS["mobile-video"]
    pal = ["#1a120e", "#f6efe4", "#e4572e", "#f2c14e", "#2f6b4f"]
    p = Page(W, H, lin("#140e0a", "#2a1c14", 180))
    p.shape("burst-12", 620, -80, 620, 620, "#e4572e", opacity=0.18, rotation=8)
    p.shape("circle", 90, 280, 900, 900, "#f2c14e", opacity=0.1)
    p.image(140, 330, 800, 800, radius="circle", filters={"saturate": 108, "contrast": 114})
    p.shape("ring", 118, 308, 844, 844, "#e4572e", opacity=0.85)
    p.text("RODA  ·  RIO", 90, 90, 900, 40, "Oswald", 22, 500, "#f2c14e",
           align="center", letterSpacing=0.4)
    p.text("Ginga\nno pôr do sol", 80, 1220, 920, 240, "Lilita One", 68, 400, "#f6efe4",
           align="center", lineHeight=0.96)
    p.text("Lapa  ·  berimbau ao vivo  ·  sáb 17h", 90, 1480, 900, 50, "Nunito Sans", 22, 600, "#f2c14e",
           align="center")
    p.shape("lightning", 80, 1700, 36, 54, "#e4572e", rotation=-12)
    p.shape("lightning", 964, 1700, 36, 54, "#e4572e", rotation=12)
    p.text("filme em 9:16", 200, 1720, 680, 36, "Nunito Sans", 16, 500, "#2f6b4f",
           align="center", letterSpacing=0.2)
    return pack({
        "g": 2181, "category": "mobile-video", "stem": "rio-capoeira-roda-sunset",
        "name": "Rio Capoeira Sunset Roda",
        "tags": ["mobile-video", "portuguese", "rio", "capoeira", "dance", "sports", "sunset", "vertical", "music"],
        "palette": pal,
        "description": "A Lapa roda reel cover: circular sunset photo in a coral ring, chunky Portuguese display, two lightning kicks.",
        "zh_name": "里约日落卡波耶拉",
        "zh_tags": ["竖版视频", "葡萄牙文", "里约", "卡波耶拉", "舞蹈", "日落"],
        "zh_desc": "拉帕圆圈舞竖版封面：珊瑚色圆环托着日落照片，粗壮葡文标题与两道闪电踢腿。",
        "fr_name": "Roda de capoeira au couchant",
        "fr_tags": ["vidéo verticale", "portugais", "rio", "capoeira", "danse", "soleil"],
        "fr_desc": "Cover de roda à Lapa : photo circulaire cerclée corail, titrage portugais, deux éclairs.",
    }, [p.dump()])


def t_eggcoffee():
    W, H = DIMS["mobile-video"]
    pal = ["#3b2418", "#f7f0e6", "#e7c39a", "#8b3a1e", "#2c4a3a"]
    p = Page(W, H, "#3b2418")
    p.shape("rect", 60, 60, 960, 1800, "transparent", stroke="#e7c39a", strokeWidth=2)
    p.shape("rect", 80, 80, 920, 1760, "transparent", stroke="#8b3a1e", strokeWidth=1, opacity=0.5)
    p.image(160, 220, 760, 760, radius=12, filters={"saturate": 90, "contrast": 110, "sepia": 8})
    p.shape("droplet", 860, 180, 50, 72, "#e7c39a", opacity=0.9)
    p.text("HÀ NỘI", 160, 1040, 760, 36, "Oswald", 18, 500, "#e7c39a",
           align="center", letterSpacing=0.46)
    p.text("Cà phê trứng", 120, 1090, 840, 90, "Playfair Display", 56, 700, "#f7f0e6",
           align="center", letterSpacing=-0.02)
    p.text("Bọt trứng, cà phê phin, phố cổ", 140, 1190, 800, 50, "Figtree", 22, 400, "#e7c39a",
           align="center")
    p.line(340, 1270, 400, "#8b3a1e", strokeWidth=2)
    p.text("Giảng  ·  7:30 sáng", 160, 1310, 760, 40, "Figtree", 18, 500, "#f7f0e6",
           align="center", letterSpacing=0.12)
    p.shape("cloud", 200, 1500, 120, 70, "#e7c39a", opacity=0.15)
    p.shape("cloud", 760, 1580, 160, 80, "#8b3a1e", opacity=0.2)
    p.text("reels 9:16", 160, 1720, 760, 36, "Figtree", 14, 500, "#e7c39a",
           align="center", letterSpacing=0.28)
    return pack({
        "g": 2182, "category": "mobile-video", "stem": "hanoi-ca-phe-trung-reel",
        "name": "Hanoi Egg Coffee Reel",
        "tags": ["mobile-video", "vietnamese", "hanoi", "coffee", "food", "old-quarter", "cream", "vertical"],
        "palette": pal,
        "description": "A Hanoi egg-coffee reel: double keyline frame, square cup photo, Playfair Vietnamese title on cocoa brown.",
        "zh_name": "河内蛋咖啡短片",
        "zh_tags": ["竖版视频", "越南文", "河内", "咖啡", "美食", "老街区"],
        "zh_desc": "河内蛋咖啡竖版：双线边框、方形杯照，可可棕底上的 Playfair 越南文标题。",
        "fr_name": "Café aux œufs de Hanoï",
        "fr_tags": ["vidéo verticale", "vietnamien", "hanoi", "café", "cuisine", "quartier"],
        "fr_desc": "Reel hanoïen : double filet, photo de tasse, titre vietnamien Playfair sur brun cacao.",
    }, [p.dump()])


def t_olive():
    W, H = DIMS["mobile-video"]
    pal = ["#243018", "#f4f0e4", "#d6c48a", "#6b7a3a", "#8c4a28"]
    p = Page(W, H, lin("#1c2814", "#2c3a1c", 180))
    p.shape("leaf", -40, 80, 220, 320, "#6b7a3a", rotation=-30, opacity=0.35)
    p.shape("leaf", 900, 1480, 240, 340, "#d6c48a", rotation=40, opacity=0.28)
    p.shape("circle", 190, 260, 700, 700, "#d6c48a", opacity=0.12)
    p.image(230, 300, 620, 620, radius="circle", filters={"saturate": 84, "contrast": 108})
    p.text("ΚΕΦΑΛΟΝΙΑ", 90, 80, 900, 40, "Syne", 18, 700, "#d6c48a",
           align="center", letterSpacing=0.36)
    p.text("ελαιώνας\nστο μύλο", 80, 1020, 920, 240, "Noto Serif", 60, 600, "#f4f0e4",
           align="center", lineHeight=1.05)
    p.text("Συγκομιδή  ·  Νοέμβριος 2026", 100, 1300, 880, 44, "Manrope", 20, 500, "#d6c48a",
           align="center")
    p.line(390, 1370, 300, "#8c4a28", strokeWidth=2)
    p.text("Lixouri mill  ·  9:00", 100, 1410, 880, 40, "Manrope", 16, 400, "#f4f0e4",
           align="center", letterSpacing=0.12, opacity=0.8)
    p.shape("leaf", 80, 1680, 70, 100, "#6b7a3a", rotation=-24, opacity=0.45)
    p.shape("leaf", 930, 1680, 70, 100, "#d6c48a", rotation=24, opacity=0.4)
    p.shape("circle", 510, 1760, 60, 60, "#8c4a28", opacity=0.35)
    p.text("first press", 90, 1540, 900, 30, "Manrope", 14, 500, "#d6c48a",
           align="center", letterSpacing=0.22)
    return pack({
        "g": 2183, "category": "mobile-video", "stem": "kefalonia-olive-mill-harvest",
        "name": "Kefalonia Olive Mill",
        "tags": ["mobile-video", "greek", "kefalonia", "olive", "harvest", "agriculture", "food", "vertical", "island"],
        "palette": pal,
        "description": "A Kefalonia harvest reel: olive-grove greens, a circular mill photo, and Greek display in Noto Serif.",
        "zh_name": "凯法利尼亚橄榄磨坊",
        "zh_tags": ["竖版视频", "希腊文", "凯法利尼亚", "橄榄", "丰收", "农业"],
        "zh_desc": "凯法利尼亚丰收竖版：橄榄林绿、圆形磨坊照片，Noto Serif 希腊文标题。",
        "fr_name": "Moulin à olives de Céphalonie",
        "fr_tags": ["vidéo verticale", "grec", "céphalonie", "olive", "récolte", "agriculture"],
        "fr_desc": "Reel de récolte : verts d'oliveraie, photo circulaire de moulin, titrage grec.",
    }, [p.dump()])


def t_vinyl():
    W, H = DIMS["mobile-video"]
    pal = ["#121212", "#e8e2d8", "#c45c26", "#3a3a3a", "#f2efe8"]
    p = Page(W, H, "#121212")
    p.shape("circle", 190, 240, 700, 700, "#1c1c1c")
    p.shape("ring", 210, 260, 660, 660, "#3a3a3a")
    p.shape("circle", 470, 520, 140, 140, "#c45c26")
    p.image(250, 300, 580, 580, radius="circle", filters={"saturate": 70, "contrast": 120, "grayscale": 20})
    p.shape("rect", 0, 1100, W, 820, "#e8e2d8")
    p.text("KREUZBERG", 80, 90, 920, 36, "Space Grotesk", 16, 600, "#c45c26",
           align="center", letterSpacing=0.4)
    p.text("Platten\nim Kasten", 70, 1160, 940, 220, "Oswald", 64, 500, "#121212",
           align="center", lineHeight=0.95, letterSpacing=-0.02)
    p.text("Soul, Dub, Jazz  ·  Fr 19:00", 90, 1400, 900, 44, "IBM Plex Sans", 20, 500, "#c45c26",
           align="center")
    p.text("Oranienstraße  ·  Berlin", 90, 1460, 900, 40, "IBM Plex Sans", 16, 400, "#3a3a3a",
           align="center", letterSpacing=0.12)
    p.shape("circle", 80, 80, 16, 16, "#c45c26")
    p.shape("circle", 984, 80, 16, 16, "#c45c26")
    p.line(340, 1540, 400, "#c45c26", strokeWidth=2)
    p.text("soul  ·  dub  ·  jazz", 90, 1580, 900, 30, "IBM Plex Sans", 13, 500, "#c45c26",
           align="center", letterSpacing=0.2)
    return pack({
        "g": 2184, "category": "mobile-video", "stem": "berlin-kreuzberg-vinyl-crate",
        "name": "Kreuzberg Vinyl Crate",
        "tags": ["mobile-video", "german", "berlin", "vinyl", "music", "kreuzberg", "night", "vertical", "record"],
        "palette": pal,
        "description": "A Kreuzberg crate-digging reel: black vinyl disc, then a bone-paper lower field with condensed German type.",
        "zh_name": "克罗伊茨贝格挖碟",
        "zh_tags": ["竖版视频", "德文", "柏林", "黑胶", "音乐", "夜店"],
        "zh_desc": "柏林挖碟竖版：黑胶圆盘之后是骨色纸面，浓缩德文标题。",
        "fr_name": "Caisse de vinyles à Kreuzberg",
        "fr_tags": ["vidéo verticale", "allemand", "berlin", "vinyle", "musique", "nuit"],
        "fr_desc": "Reel de crate-digging : disque noir, puis champ papier et titrage allemand condensé.",
    }, [p.dump()])


def _deck_footer(p, W, H, ink, accent, mark, i, n):
    p.line(72, H - 70, W - 144, accent, strokeWidth=1, opacity=0.5)
    p.text(mark, 72, H - 58, 600, 28, "Figtree", 13, 500, ink, letterSpacing=0.12, opacity=0.7)
    p.text(f"{i} / {n}", W - 200, H - 58, 120, 28, "Figtree", 13, 500, ink, align="right", opacity=0.7)


def t_quinoa():
    W, H = DIMS["presentation"]
    pal = ["#f3ead4", "#3a2a18", "#d4a017", "#2f5a3a", "#8c4a28"]
    pages = []
    # cover
    p = Page(W, H, lin("#f7f0dc", "#ead9b4", 120), "p1")
    for i in range(14):
        p.shape("rect", 0, 40 + i * 72, W, 10, "#2f5a3a" if i % 2 == 0 else "#d4a017", opacity=0.12)
    p.shape("rect", 0, 0, 28, H, "#2f5a3a")
    p.shape("rect", W - 28, 0, 28, H, "#d4a017")
    p.text("CUSCO  ·  COOPERATIVA", 120, 160, 1200, 36, "Oswald", 18, 500, "#8c4a28", letterSpacing=0.32)
    p.text("Quinua del\naltiplano", 120, 220, 1100, 280, "Playfair Display", 84, 700, "#3a2a18",
           lineHeight=0.98, letterSpacing=-0.03)
    p.text("Exportación justa  ·  42 familias  ·  2026", 120, 540, 900, 40, "Figtree", 22, 500, "#2f5a3a")
    p.image(1240, 180, 520, 720, radius=8, filters={"saturate": 90, "contrast": 108})
    p.shape("diamond", 1180, 140, 48, 48, "#d4a017", rotation=0)
    _deck_footer(p, W, H, "#3a2a18", "#d4a017", "Sallqa Quinua", 1, 5)
    pages.append(p.dump())
    # problem
    p = Page(W, H, "#f3ead4", "p2")
    p.shape("rect", 0, 0, 18, H, "#2f5a3a")
    p.text("El valle", 80, 80, 800, 70, "Playfair Display", 48, 700, "#3a2a18")
    p.text("Tres presiones sobre el cultivo andino.", 80, 160, 900, 50, "Figtree", 22, 400, "#8c4a28")
    for i, (t, d) in enumerate([
        ("Heladas", "Noches bajo cero recortan la siembra de octubre."),
        ("Intermediarios", "El precio en chacra queda a la mitad del FOB."),
        ("Semilla", "Pocas líneas nativas siguen en circulación."),
    ]):
        x = 80 + i * 580
        p.shape("rounded-rect", x, 280, 540, 560, "#fff8ea")
        p.shape("rect", x, 280, 12, 560, "#d4a017")
        p.text(f"0{i+1}", x + 40, 320, 200, 40, "Oswald", 22, 500, "#2f5a3a", letterSpacing=0.2)
        p.text(t, x + 40, 380, 460, 70, "Playfair Display", 36, 700, "#3a2a18")
        p.text(d, x + 40, 480, 460, 160, "Figtree", 20, 400, "#3a2a18", lineHeight=1.4)
    _deck_footer(p, W, H, "#3a2a18", "#d4a017", "Sallqa Quinua", 2, 5)
    pages.append(p.dump())
    # approach
    p = Page(W, H, "#3a2a18", "p3")
    p.text("Cómo trabajamos", 80, 80, 900, 70, "Playfair Display", 48, 600, "#f3ead4")
    p.image(1100, 120, 700, 840, radius=8, filters={"saturate": 80, "contrast": 110})
    for i, (t, d) in enumerate([
        ("Secado solar", "Camas elevadas, sin horno a gas."),
        ("Lote trazable", "QR de chacra a contenedor."),
        ("Precio piso", "Contrato a tres cosechas."),
    ]):
        y = 200 + i * 220
        p.shape("circle", 80, y, 64, 64, "#d4a017")
        p.text(str(i + 1), 80, y + 14, 64, 40, "Oswald", 22, 500, "#3a2a18", align="center")
        p.text(t, 170, y, 800, 40, "Figtree", 26, 600, "#f3ead4")
        p.text(d, 170, y + 50, 800, 40, "Figtree", 18, 400, "#d4a017")
    _deck_footer(p, W, H, "#f3ead4", "#d4a017", "Sallqa Quinua", 3, 5)
    pages.append(p.dump())
    # numbers
    p = Page(W, H, "#f3ead4", "p4")
    p.text("Cosecha 2025", 80, 80, 800, 70, "Playfair Display", 48, 700, "#3a2a18")
    stats = [("42", "familias"), ("180 t", "quinua negra"), ("+28%", "precio chacra"), ("12", "países")]
    for i, (n, lab) in enumerate(stats):
        x = 80 + (i % 4) * 450
        p.shape("rounded-rect", x, 240, 420, 280, "#fff8ea")
        p.text(n, x + 30, 280, 360, 120, "Oswald", 64, 500, "#2f5a3a", align="center")
        p.text(lab, x + 30, 420, 360, 40, "Figtree", 20, 500, "#8c4a28", align="center")
    p.text("Cifras de la cooperativa, zafra abril–junio 2025.", 80, 600, 1000, 40, "Figtree", 18, 400, "#3a2a18", opacity=0.75)
    _deck_footer(p, W, H, "#3a2a18", "#d4a017", "Sallqa Quinua", 4, 5)
    pages.append(p.dump())
    # close
    p = Page(W, H, lin("#2f5a3a", "#3a2a18", 135), "p5")
    p.text("Siguiente siembra", 120, 280, 1200, 80, "Playfair Display", 56, 600, "#f3ead4")
    p.text("Buscamos dos compradores de lote cerrado para 2026.", 120, 380, 1100, 60, "Figtree", 24, 400, "#d4a017")
    p.text("hola@sallqaquinua.pe   ·   Cusco", 120, 520, 900, 40, "Figtree", 20, 500, "#f3ead4")
    p.shape("diamond", 1600, 700, 80, 80, "#d4a017")
    p.shape("diamond", 1680, 780, 48, 48, "#f3ead4", opacity=0.4)
    p.shape("rounded-rect", 120, 620, 720, 220, "#3a2a18", opacity=0.35)
    p.text("lote cerrado  ·  FOB Callao", 150, 660, 660, 36, "Figtree", 20, 500, "#f3ead4")
    p.text("muestras en octubre  ·  contrato a tres zafras", 150, 710, 660, 36, "Figtree", 16, 400, "#d4a017")
    _deck_footer(p, W, H, "#f3ead4", "#d4a017", "Sallqa Quinua", 5, 5)
    pages.append(p.dump())
    return pack({
        "g": 2185, "category": "presentation", "stem": "cusco-quinoa-altiplano-coop",
        "name": "Sallqa Quinua Cooperative Deck",
        "tags": ["presentation", "spanish", "cusco", "quinoa", "agriculture", "cooperative", "andes", "fair-trade", "gold"],
        "palette": pal,
        "description": "A five-page Andean quinoa-coop pitch: textile stripes, earth gold, and Spanish agricultural copy with harvest figures.",
        "zh_name": "库斯科藜麦合作社路演",
        "zh_tags": ["演示文稿", "西班牙文", "库斯科", "藜麦", "农业", "合作社", "安第斯"],
        "zh_desc": "五页安第斯藜麦合作社路演：织纹条带、大地金，西语农事文案与收成数字。",
        "fr_name": "Deck coopérative quinoa de Cusco",
        "fr_tags": ["présentation", "espagnol", "cusco", "quinoa", "agriculture", "coopérative"],
        "fr_desc": "Cinq pages pour une coopérative andine : rayures textiles, or terreux, chiffres de récolte.",
    }, pages)


def t_riga():
    W, H = DIMS["presentation"]
    pal = ["#efe7d8", "#2a3340", "#c9a36a", "#6b3a3a", "#4a5c6e"]
    pages = []
    p = Page(W, H, "#efe7d8", "p1")
    p.shape("rect", 0, 0, W, H, "#2a3340")
    p.shape("quarter-circle", 0, 0, 420, 420, "#c9a36a", opacity=0.25)
    p.shape("quarter-circle", W - 420, H - 420, 420, 420, "#6b3a3a", opacity=0.2, rotation=180)
    p.text("RĪGA  ·  1903", 120, 200, 900, 36, "Cinzel", 18, 600, "#c9a36a", letterSpacing=0.4)
    p.text("Jugendstil\nat home", 120, 260, 1100, 280, "Bodoni Moda", 80, 600, "#efe7d8",
           lineHeight=0.98)
    p.text("Alberta iela apartments, restored with lime and brass.", 120, 580, 900, 50, "Figtree", 22, 400, "#c9a36a")
    p.image(1180, 160, 620, 760, radius=0, filters={"saturate": 70, "contrast": 112, "grayscale": 10})
    _deck_footer(p, W, H, "#efe7d8", "#c9a36a", "Atelier Alberta", 1, 5)
    pages.append(p.dump())
    p = Page(W, H, "#efe7d8", "p2")
    p.shape("rect", 0, 0, 12, H, "#2a3340")
    p.text("Three houses", 80, 80, 800, 70, "Bodoni Moda", 48, 600, "#2a3340")
    for i, (name, note) in enumerate([
        ("Alberta 8", "Stairwell windows, restored lead came."),
        ("Elizabetes 10", "Facade ceramic, matched to 1904 glaze."),
        ("Strēlnieku 4", "Courtyard lime, breathable finish."),
    ]):
        y = 200 + i * 240
        p.shape("rect", 80, y, 1760, 210, "#fffaf0")
        p.text(f"0{i+1}", 110, y + 40, 120, 50, "Cinzel", 22, 600, "#6b3a3a", letterSpacing=0.12)
        p.text(name, 260, y + 36, 700, 60, "Bodoni Moda", 36, 600, "#2a3340")
        p.text(note, 260, y + 110, 1200, 40, "Figtree", 20, 400, "#4a5c6e")
    _deck_footer(p, W, H, "#2a3340", "#c9a36a", "Atelier Alberta", 2, 5)
    pages.append(p.dump())
    p = Page(W, H, "#2a3340", "p3")
    p.text("Method", 80, 80, 700, 70, "Bodoni Moda", 48, 600, "#efe7d8")
    p.image(1000, 140, 800, 780, radius=0, filters={"contrast": 114, "saturate": 72})
    for t, d in [("Survey", "Photogrammetry of every cornice."), ("Match", "Lime recipes from local sand."), ("Live", "Tenants stay during the work.")]:
        p.text(t, 80, 220 + ["Survey", "Match", "Live"].index(t) * 200, 800, 50, "Cinzel", 24, 600, "#c9a36a", letterSpacing=0.16)
        p.text(d, 80, 270 + ["Survey", "Match", "Live"].index(t) * 200, 800, 50, "Figtree", 20, 400, "#efe7d8")
    _deck_footer(p, W, H, "#efe7d8", "#c9a36a", "Atelier Alberta", 3, 5)
    pages.append(p.dump())
    p = Page(W, H, "#efe7d8", "p4")
    p.text("In numbers", 80, 80, 800, 70, "Bodoni Moda", 48, 600, "#2a3340")
    for i, (n, lab) in enumerate([("14", "months"), ("3", "stairwells"), ("62", "windows"), ("1903", "first glaze")]):
        x = 80 + i * 450
        p.shape("circle", x + 80, 260, 260, 260, "transparent", stroke="#c9a36a", strokeWidth=2)
        p.text(n, x + 80, 330, 260, 80, "Bodoni Moda", 48, 600, "#2a3340", align="center")
        p.text(lab, x + 80, 430, 260, 40, "Figtree", 18, 500, "#6b3a3a", align="center")
    _deck_footer(p, W, H, "#2a3340", "#c9a36a", "Atelier Alberta", 4, 5)
    pages.append(p.dump())
    p = Page(W, H, "#6b3a3a", "p5")
    p.text("Visit Alberta iela", 120, 320, 1400, 90, "Bodoni Moda", 64, 600, "#efe7d8")
    p.text("atelier@alberta.lv   ·   Rīga", 120, 430, 900, 40, "Figtree", 22, 400, "#c9a36a")
    p.shape("quarter-circle", 1500, 0, 420, 420, "#c9a36a", opacity=0.2)
    p.shape("rounded-rect", 120, 560, 640, 200, "#4a2020", opacity=0.4)
    p.text("Open house  ·  3 May 2026", 150, 600, 580, 40, "Cinzel", 18, 600, "#c9a36a", letterSpacing=0.12)
    p.text("Stairwell 8, 14:00–18:00", 150, 650, 580, 36, "Figtree", 16, 400, "#efe7d8")
    _deck_footer(p, W, H, "#efe7d8", "#c9a36a", "Atelier Alberta", 5, 5)
    pages.append(p.dump())
    return pack({
        "g": 2186, "category": "presentation", "stem": "riga-jugendstil-apartments",
        "name": "Riga Jugendstil Homes Deck",
        "tags": ["presentation", "english", "riga", "architecture", "art-nouveau", "restoration", "brass", "heritage"],
        "palette": pal,
        "description": "A five-page Riga Art Nouveau restoration deck: slate, brass and burgundy, Bodoni display, arched corner ornaments.",
        "zh_name": "里加新艺术公寓路演",
        "zh_tags": ["演示文稿", "英文", "里加", "建筑", "新艺术", "修复", "黄铜"],
        "zh_desc": "五页里加新艺术修复路演：石板、黄铜与酒红，Bodoni 标题，拱形转角纹。",
        "fr_name": "Deck Jugendstil à Riga",
        "fr_tags": ["présentation", "anglais", "riga", "architecture", "art nouveau", "restauration"],
        "fr_desc": "Cinq pages de restauration rigaise : ardoise, laiton, Bodoni, ornaments en quart de cercle.",
    }, pages)


def t_ceramics():
    W, H = DIMS["presentation"]
    pal = ["#e7e1d6", "#2f2a26", "#b85c38", "#7a8a78", "#f7f3ec"]
    pages = []
    p = Page(W, H, "#e7e1d6", "p1")
    p.shape("circle", 1280, -80, 780, 780, rad("#b85c38", a0=0.25))
    p.shape("circle", 80, 200, 420, 420, "#7a8a78", opacity=0.15)
    p.text("BORNHOLM  ·  KILN", 100, 220, 900, 36, "Oswald", 16, 500, "#b85c38", letterSpacing=0.36)
    p.text("Clay,\nthen fire", 100, 280, 1000, 280, "Fraunces", 80, 600, "#2f2a26", lineHeight=0.96)
    p.text("A studio deck for the Gudhjem kiln cooperative.", 100, 600, 900, 50, "Instrument Sans", 22, 400, "#7a8a78")
    p.image(1180, 280, 620, 620, radius="circle", filters={"saturate": 78, "contrast": 110})
    _deck_footer(p, W, H, "#2f2a26", "#b85c38", "Kiln 07", 1, 5)
    pages.append(p.dump())
    p = Page(W, H, "#f7f3ec", "p2")
    p.text("The island clay", 80, 80, 900, 70, "Fraunces", 48, 600, "#2f2a26")
    for i, (t, d) in enumerate([
        ("Red earthen", "From the south cliffs, low fire."),
        ("Stone speck", "Feldspar wash, salt air."),
        ("Ash glaze", "Spruce ash from local stoves."),
    ]):
        x = 80 + i * 580
        p.shape("squircle", x, 240, 540, 540, "#e7e1d6")
        p.text(t, x + 40, 320, 460, 80, "Fraunces", 32, 600, "#2f2a26")
        p.text(d, x + 40, 420, 460, 120, "Instrument Sans", 20, 400, "#7a8a78", lineHeight=1.4)
    _deck_footer(p, W, H, "#2f2a26", "#b85c38", "Kiln 07", 2, 5)
    pages.append(p.dump())
    p = Page(W, H, "#2f2a26", "p3")
    p.text("Firing calendar", 80, 80, 800, 70, "Fraunces", 48, 500, "#f7f3ec")
    rows = [("March", "Bisque", "12 days"), ("June", "Salt", "9 days"), ("Sept", "Ash", "11 days"), ("Dec", "Wood", "16 days")]
    for i, (m, k, d) in enumerate(rows):
        y = 220 + i * 160
        p.line(80, y, 1760, "#7a8a78", strokeWidth=1, opacity=0.4)
        p.text(m, 80, y + 20, 360, 50, "Oswald", 28, 500, "#b85c38")
        p.text(k, 500, y + 24, 500, 50, "Instrument Sans", 24, 500, "#f7f3ec")
        p.text(d, 1200, y + 24, 400, 50, "Instrument Sans", 24, 400, "#7a8a78")
    _deck_footer(p, W, H, "#f7f3ec", "#b85c38", "Kiln 07", 3, 5)
    pages.append(p.dump())
    p = Page(W, H, "#e7e1d6", "p4")
    p.text("Studio share", 80, 80, 800, 70, "Fraunces", 48, 600, "#2f2a26")
    for i, (n, lab) in enumerate([("8", "makers"), ("2", "kilns"), ("46", "seats / yr"), ("100%", "island clay")]):
        x = 80 + i * 450
        p.shape("rounded-rect", x, 240, 420, 260, "#f7f3ec")
        p.text(n, x + 20, 280, 380, 100, "Oswald", 56, 500, "#b85c38", align="center")
        p.text(lab, x + 20, 400, 380, 40, "Instrument Sans", 18, 500, "#2f2a26", align="center")
    _deck_footer(p, W, H, "#2f2a26", "#b85c38", "Kiln 07", 4, 5)
    pages.append(p.dump())
    p = Page(W, H, "#b85c38", "p5")
    p.text("Come throw", 120, 340, 1400, 90, "Fraunces", 64, 600, "#f7f3ec")
    p.text("hello@kiln07.dk   ·   Gudhjem", 120, 450, 900, 40, "Instrument Sans", 22, 400, "#2f2a26")
    p.shape("circle", 1480, 200, 280, 280, "#f7f3ec", opacity=0.15)
    p.shape("circle", 1560, 280, 120, 120, "#2f2a26", opacity=0.25)
    p.shape("rounded-rect", 120, 560, 700, 180, "#2f2a26", opacity=0.15)
    p.text("Open throwing  ·  first Sunday", 150, 600, 640, 40, "Instrument Sans", 18, 500, "#f7f3ec")
    p.text("Clay provided. Bring shoes you can ruin.", 150, 650, 640, 36, "Instrument Sans", 16, 400, "#2f2a26")
    _deck_footer(p, W, H, "#f7f3ec", "#2f2a26", "Kiln 07", 5, 5)
    pages.append(p.dump())
    return pack({
        "g": 2187, "category": "presentation", "stem": "bornholm-kiln-ceramics-coop",
        "name": "Bornholm Kiln Ceramics Deck",
        "tags": ["presentation", "english", "bornholm", "ceramics", "craft", "kiln", "clay", "denmark", "studio"],
        "palette": pal,
        "description": "A five-page Bornholm kiln-coop deck: clay body, kiln orange, circular pot photos and a firing calendar.",
        "zh_name": "博恩霍尔姆窑场路演",
        "zh_tags": ["演示文稿", "英文", "博恩霍尔姆", "陶瓷", "手作", "窑", "丹麦"],
        "zh_desc": "五页博恩霍尔姆窑场路演：泥色底、窑橙、圆形器物照片与烧成日历。",
        "fr_name": "Deck céramique de Bornholm",
        "fr_tags": ["présentation", "anglais", "bornholm", "céramique", "four", "argile", "danemark"],
        "fr_desc": "Cinq pages pour un four coopératif : terre, orange de cuisson, calendrier des feux.",
    }, pages)


def t_shea():
    W, H = DIMS["presentation"]
    pal = ["#f6efe4", "#3b2418", "#e6b35a", "#2f5a3a", "#8c3b2a"]
    pages = []
    p = Page(W, H, lin("#f9f3e8", "#ead9b0", 140), "p1")
    for i in range(8):
        for j in range(5):
            p.shape("diamond", 80 + i * 230, 40 + j * 210, 70, 70, "#2f5a3a" if (i + j) % 2 == 0 else "#e6b35a", opacity=0.1)
    p.text("OUAGADOUGOU", 100, 160, 900, 36, "Oswald", 16, 500, "#8c3b2a", letterSpacing=0.32)
    p.text("Karité\ndes femmes", 100, 220, 1100, 280, "Fraunces", 78, 600, "#3b2418", lineHeight=0.98)
    p.text("Beurre, savon, et un prix décidé ensemble.", 100, 540, 900, 50, "Figtree", 22, 400, "#2f5a3a")
    p.image(1180, 160, 620, 760, radius=16, filters={"saturate": 92, "contrast": 108})
    _deck_footer(p, W, H, "#3b2418", "#e6b35a", "Maison Karité", 1, 5)
    pages.append(p.dump())
    p = Page(W, H, "#f6efe4", "p2")
    p.text("De la noix au pot", 80, 80, 1000, 70, "Fraunces", 48, 600, "#3b2418")
    steps = [("Collecte", "Noyaux triés au village."), ("Torréfaction", "Feu bas, jamais de noir."), ("Barattage", "Beurre lavé trois fois."), ("Vente", "Prix plancher voté.")]
    for i, (t, d) in enumerate(steps):
        x = 80 + i * 450
        p.shape("circle", x + 150, 260, 120, 120, "#2f5a3a")
        p.text(str(i + 1), x + 150, 290, 120, 60, "Oswald", 32, 500, "#f6efe4", align="center")
        p.text(t, x + 20, 420, 380, 50, "Fraunces", 26, 600, "#3b2418", align="center")
        p.text(d, x + 20, 480, 380, 80, "Figtree", 18, 400, "#8c3b2a", align="center", lineHeight=1.35)
    _deck_footer(p, W, H, "#3b2418", "#e6b35a", "Maison Karité", 2, 5)
    pages.append(p.dump())
    p = Page(W, H, "#2f5a3a", "p3")
    p.text("Impact 2025", 80, 80, 800, 70, "Fraunces", 48, 500, "#f6efe4")
    for i, (n, lab) in enumerate([("86", "productrices"), ("12 t", "beurre"), ("+34%", "revenu"), ("4", "écoles")]):
        x = 80 + i * 450
        p.shape("rounded-rect", x, 240, 420, 280, "#3b2418", opacity=0.35)
        p.text(n, x + 20, 280, 380, 100, "Oswald", 56, 500, "#e6b35a", align="center")
        p.text(lab, x + 20, 400, 380, 40, "Figtree", 18, 500, "#f6efe4", align="center")
    _deck_footer(p, W, H, "#f6efe4", "#e6b35a", "Maison Karité", 3, 5)
    pages.append(p.dump())
    p = Page(W, H, "#f6efe4", "p4")
    p.text("Gamme", 80, 80, 700, 70, "Fraunces", 48, 600, "#3b2418")
    p.image(1100, 160, 700, 760, radius=12, filters={"saturate": 88, "contrast": 108})
    for i, t in enumerate(["Beurre brut 250 g", "Savon miel", "Baume cacao", "Huile de massage"]):
        y = 220 + i * 140
        p.shape("rect", 80, y, 18, 80, "#e6b35a")
        p.text(t, 120, y + 20, 800, 50, "Figtree", 24, 500, "#3b2418")
    _deck_footer(p, W, H, "#3b2418", "#e6b35a", "Maison Karité", 4, 5)
    pages.append(p.dump())
    p = Page(W, H, "#3b2418", "p5")
    p.text("Écrire à Ouaga", 120, 340, 1400, 80, "Fraunces", 56, 600, "#f6efe4")
    p.text("coop@maisonkarite.bf   ·   Ouagadougou", 120, 440, 1000, 40, "Figtree", 22, 400, "#e6b35a")
    for i in range(6):
        p.shape("diamond", 1400 + (i % 3) * 90, 560 + (i // 3) * 90, 50, 50, "#e6b35a", opacity=0.25)
    p.shape("rounded-rect", 120, 560, 780, 200, "#2f5a3a", opacity=0.35)
    p.text("Commande groupée  ·  juin 2026", 150, 600, 720, 40, "Figtree", 20, 500, "#f6efe4")
    p.text("palette 40 pieds  ·  beurre brut et savon", 150, 650, 720, 36, "Figtree", 16, 400, "#e6b35a")
    _deck_footer(p, W, H, "#f6efe4", "#e6b35a", "Maison Karité", 5, 5)
    pages.append(p.dump())
    return pack({
        "g": 2188, "category": "presentation", "stem": "ouaga-karite-women-coop",
        "name": "Ouagadougou Shea Women's Coop",
        "tags": ["presentation", "french", "ouagadougou", "shea", "beauty", "cooperative", "women", "burkina", "gold"],
        "palette": pal,
        "description": "A five-page Ouagadougou shea-coop deck: wax-print diamonds, shea gold, French copy and a four-step nut-to-jar path.",
        "zh_name": "瓦加杜古乳木果女社路演",
        "zh_tags": ["演示文稿", "法文", "瓦加杜古", "乳木果", "美妆", "合作社", "公益"],
        "zh_desc": "五页瓦加杜古乳木果女社路演：蜡染菱格、乳木金、法文文案与四步制程。",
        "fr_name": "Coopérative karité de Ouagadougou",
        "fr_tags": ["présentation", "français", "ouagadougou", "karité", "beauté", "coopérative"],
        "fr_desc": "Cinq pages : losanges wax, or karité, parcours noix-pot en quatre étapes.",
    }, pages)


def t_kathputli():
    W, H = DIMS["youtube-thumbnail"]
    pal = ["#6b1d2a", "#f2c14e", "#1f1a16", "#e8d5b0", "#2f5a54"]
    p = Page(W, H, lin("#5a1824", "#2a0e14", 120))
    p.shape("burst-16", 820, -80, 620, 620, "#f2c14e", opacity=0.18)
    p.image(700, 40, 560, 640, radius=8, filters={"saturate": 110, "contrast": 114})
    p.shape("rect", 0, 0, 72, H, "#f2c14e")
    p.text("कठपुतली", 100, 70, 560, 40, "Teko", 22, 600, "#f2c14e", letterSpacing=0.18)
    p.text("राजस्थान\nकी डोर", 90, 130, 620, 280, "Baloo 2", 64, 700, "#e8d5b0",
           lineHeight=0.98, letterSpacing=-0.02)
    p.shape("pill", 100, 470, 280, 56, "#f2c14e")
    p.text("जयपुर  ·  18 मिनिट", 110, 482, 260, 36, "Hind", 16, 600, "#6b1d2a", align="center")
    p.text("DOCUMENTARY", 100, 620, 400, 30, "Oswald", 14, 500, "#e8d5b0", letterSpacing=0.28, opacity=0.8)
    for i in range(6):
        p.line(720 + i * 18, 80, 200, "#f2c14e", rotation=90, opacity=0.25, strokeWidth=1, height=1)
    p.shape("star-4", 60, 620, 28, 28, "#f2c14e", opacity=0.7)
    p.shape("star-4", 1180, 40, 36, 36, "#e8d5b0", opacity=0.5, rotation=20)
    p.shape("diamond", 1188, 640, 22, 22, "#f2c14e", opacity=0.6)
    return pack({
        "g": 2189, "category": "youtube-thumbnail", "stem": "jaipur-kathputli-puppet-doc",
        "name": "Jaipur Kathputli Strings",
        "tags": ["youtube-thumbnail", "hindi", "jaipur", "puppet", "rajasthan", "documentary", "culture", "gold", "maroon"],
        "palette": pal,
        "description": "A Rajasthani puppet-doc thumbnail: maroon field, gold side bar, Devanagari Baloo title and a tall marionette photo.",
        "zh_name": "斋浦尔提线木偶纪录片",
        "zh_tags": ["YouTube封面", "印地语", "斋浦尔", "木偶", "拉贾斯坦", "纪录片"],
        "zh_desc": "拉贾斯坦提线木偶封面：栗色底、金色侧条、天城文 Baloo 标题与瘦高木偶照片。",
        "fr_name": "Marionnettes Kathputli de Jaipur",
        "fr_tags": ["miniature", "hindi", "jaipur", "marionnette", "rajasthan", "documentaire"],
        "fr_desc": "Miniature documentaire : champ marron, barre or, titre devanagari, photo de marionnette.",
    }, [p.dump()])


def t_mbalax():
    W, H = DIMS["youtube-thumbnail"]
    pal = ["#d45b2a", "#f2c14e", "#1a1a1a", "#2f6b4f", "#f6efe4"]
    p = Page(W, H, "#d45b2a")
    p.shape("circle", -120, -160, 520, 520, "#f2c14e", opacity=0.25)
    p.shape("circle", 980, 400, 420, 420, "#2f6b4f", opacity=0.35)
    p.image(620, 80, 620, 560, radius=20, filters={"saturate": 112, "contrast": 110},
            shadow={"x": 0, "y": 16, "blur": 28, "color": "rgba(0,0,0,0.3)"})
    p.text("DAKAR  LIVE", 64, 70, 520, 36, "Oswald", 18, 500, "#1a1a1a", letterSpacing=0.32)
    p.text("MBALAX\nSABAR", 56, 130, 560, 280, "Anton", 72, 400, "#f6efe4",
           lineHeight=0.92, letterSpacing=-0.02)
    p.shape("pill", 64, 480, 300, 52, "#1a1a1a")
    p.text("Thioune  ·  14 min", 74, 492, 280, 32, "Figtree", 16, 600, "#f2c14e", align="center")
    p.text("le rythme qui avance", 64, 560, 500, 36, "Figtree", 18, 500, "#1a1a1a")
    p.shape("circle", 70, 620, 18, 18, "#1a1a1a")
    p.shape("circle", 100, 620, 18, 18, "#2f6b4f")
    p.shape("circle", 130, 620, 18, 18, "#f2c14e")
    p.shape("burst-12", -40, 480, 180, 180, "#f2c14e", opacity=0.2, rotation=12)
    p.text("SABAR NIGHT", 980, 40, 260, 28, "Oswald", 12, 500, "#1a1a1a", letterSpacing=0.2, align="right")
    return pack({
        "g": 2190, "category": "youtube-thumbnail", "stem": "dakar-mbalax-sabar-live",
        "name": "Dakar Mbalax Sabar Live",
        "tags": ["youtube-thumbnail", "french", "dakar", "mbalax", "music", "senegal", "drum", "orange", "concert"],
        "palette": pal,
        "description": "A Dakar sabar-concert thumbnail: hot orange, Anton stacked type, a live drum photo and palm green orb.",
        "zh_name": "达喀尔姆巴拉克斯现场",
        "zh_tags": ["YouTube封面", "法文", "达喀尔", "音乐", "塞内加尔", "鼓", "现场"],
        "zh_desc": "达喀尔萨巴鼓现场封面：炽橙底、Anton 叠字、现场鼓手照片与棕榈绿光斑。",
        "fr_name": "Mbalax sabar en live à Dakar",
        "fr_tags": ["miniature", "français", "dakar", "mbalax", "musique", "sénégal", "concert"],
        "fr_desc": "Miniature concert : orange chaud, titrage Anton, photo de sabar et orbe vert palme.",
    }, [p.dump()])


def t_templefood():
    W, H = DIMS["youtube-thumbnail"]
    pal = ["#2b3a2e", "#f3ead4", "#7a3048", "#c4a07a", "#1f1a16"]
    p = Page(W, H, "#2b3a2e")
    p.image(0, 0, 640, H, radius=0, filters={"saturate": 78, "contrast": 108})
    p.shape("rect", 560, 0, 140, H, lin("rgba(43,58,46,0)", "#2b3a2e", 90))
    p.text("정선 산채", 700, 80, 520, 40, "Noto Sans KR", 18, 500, "#c4a07a", letterSpacing=0.2)
    p.text("절집\n밥상", 690, 140, 540, 280, "Gowun Batang", 68, 700, "#f3ead4",
           lineHeight=1.02)
    p.shape("rect", 700, 460, 64, 6, "#7a3048")
    p.text("봄나물  ·  22분", 700, 490, 500, 40, "Noto Sans KR", 20, 500, "#c4a07a")
    p.text("TEMPLE TABLE", 700, 620, 500, 30, "Oswald", 14, 500, "#f3ead4", letterSpacing=0.28, opacity=0.7)
    p.shape("leaf", 1180, 80, 36, 52, "#c4a07a", rotation=25, opacity=0.7)
    p.shape("leaf", 1210, 110, 28, 40, "#7a3048", rotation=-10, opacity=0.6)
    p.line(700, 560, 220, "#7a3048", strokeWidth=1, opacity=0.5)
    p.text("봄  ·  산나물  ·  밥", 700, 580, 500, 28, "Noto Sans KR", 14, 400, "#f3ead4", opacity=0.8)
    p.shape("circle", 40, 40, 16, 16, "#c4a07a", opacity=0.7)
    p.shape("circle", 40, 664, 16, 16, "#c4a07a", opacity=0.7)
    return pack({
        "g": 2191, "category": "youtube-thumbnail", "stem": "jeongseon-sanchae-bapsang",
        "name": "Jeongseon Temple Table",
        "tags": ["youtube-thumbnail", "korean", "temple-food", "jeongseon", "food", "herbs", "calm", "editorial"],
        "palette": pal,
        "description": "A temple-food thumbnail: moss-dark split, mountain-herb photo, Gowun Batang Hangul stacked like a tablet.",
        "zh_name": "旌善寺饭桌",
        "zh_tags": ["YouTube封面", "韩文", "寺庙料理", "旌善", "山菜", "美食"],
        "zh_desc": "寺庙料理封面：苔绿对半构图、山菜照片，Gowun Batang 韩文如碑文叠排。",
        "fr_name": "Table de temple à Jeongseon",
        "fr_tags": ["miniature", "coréen", "cuisine de temple", "jeongseon", "herbes", "calme"],
        "fr_desc": "Miniature de cuisine monastique : split mousse, photo d'herbes, hangul en tablette.",
    }, [p.dump()])


def t_surf():
    W, H = DIMS["youtube-thumbnail"]
    pal = ["#0e3a4a", "#e8d5b0", "#d27a4a", "#f4f7f8", "#1f2a30"]
    p = Page(W, H, lin("#0a2e3c", "#14586a", 110))
    p.shape("wave", -40, 480, 1400, 320, "#0a2a36", opacity=0.55)
    p.image(620, 40, 640, 640, radius=12, filters={"saturate": 96, "contrast": 112})
    p.text("ERICEIRA", 60, 70, 540, 36, "Oswald", 18, 500, "#d27a4a", letterSpacing=0.36)
    p.text("Alba\nna onda", 50, 130, 560, 280, "Bebas Neue", 78, 400, "#f4f7f8",
           lineHeight=0.9, letterSpacing=0.02)
    p.shape("pill", 60, 470, 260, 52, "#d27a4a")
    p.text("dawn  ·  11 min", 70, 482, 240, 32, "Manrope", 16, 600, "#0e3a4a", align="center")
    p.text("Atlantic reef, first light", 60, 560, 500, 36, "Manrope", 16, 400, "#e8d5b0")
    p.shape("wave", -20, 600, 700, 140, "#0a2a36", opacity=0.45)
    p.shape("droplet", 520, 80, 22, 32, "#e8d5b0", opacity=0.5)
    p.shape("droplet", 548, 100, 14, 22, "#d27a4a", opacity=0.7)
    p.text("6:10 AM", 1080, 40, 160, 28, "Oswald", 14, 500, "#e8d5b0", align="right", letterSpacing=0.12)
    p.shape("circle", 1220, 640, 24, 24, "#d27a4a")
    return pack({
        "g": 2192, "category": "youtube-thumbnail", "stem": "ericeira-dawn-surf-session",
        "name": "Ericeira Dawn Surf",
        "tags": ["youtube-thumbnail", "portuguese", "ericeira", "surf", "sports", "ocean", "dawn", "portugal"],
        "palette": pal,
        "description": "An Ericeira dawn-surf thumbnail: Atlantic teal, oversized Bebas Portuguese type, a reef-break photo.",
        "zh_name": "埃里塞拉黎明冲浪",
        "zh_tags": ["YouTube封面", "葡萄牙文", "埃里塞拉", "冲浪", "体育", "大西洋"],
        "zh_desc": "埃里塞拉黎明冲浪封面：大西洋青绿、超大 Bebas 葡文、礁石浪照片。",
        "fr_name": "Surf à l'aube à Ericeira",
        "fr_tags": ["miniature", "portugais", "ericeira", "surf", "sport", "océan", "aube"],
        "fr_desc": "Miniature atlantique : teal, titrage Bebas, photo de reef-break.",
    }, [p.dump()])


def t_fado():
    W, H = DIMS["flyer"]
    pal = ["#1a120e", "#e8d5b0", "#c45c26", "#4a2a22", "#f4efe6"]
    p = Page(W, H, "#1a120e")
    p.shape("frame-border", 36, 36, W - 72, H - 72, "transparent", stroke="#c45c26", strokeWidth=2)
    p.shape("frame-border", 48, 48, W - 96, H - 96, "transparent", stroke="#e8d5b0", strokeWidth=1, opacity=0.4)
    p.text("MOURARIA  ·  LISBOA", 70, 80, 654, 30, "Cinzel", 13, 600, "#c45c26",
           align="center", letterSpacing=0.36)
    p.text("Noite\nde Fado", 70, 130, 654, 180, "Playfair Display", 64, 700, "#f4efe6",
           align="center", italic=True, lineHeight=0.98)
    p.image(90, 340, 614, 360, radius=4, filters={"saturate": 70, "contrast": 114, "sepia": 12})
    p.line(220, 730, 350, "#c45c26", strokeWidth=1)
    p.text("sábado 14 nov  ·  21:30", 70, 760, 654, 36, "Figtree", 18, 500, "#e8d5b0", align="center")
    p.text("Casa da Rua da Guia 12", 70, 800, 654, 30, "Figtree", 16, 400, "#c45c26", align="center")
    p.text("guitarra portuguesa  ·  voz  ·  vinho tinto", 70, 860, 654, 40, "Figtree", 14, 400, "#e8d5b0",
           align="center", letterSpacing=0.04)
    p.shape("sparkle", 377, 940, 40, 40, "#c45c26", opacity=0.9)
    p.text("lugares limitados", 70, 1000, 654, 30, "Figtree", 13, 500, "#e8d5b0",
           align="center", letterSpacing=0.18, opacity=0.75)
    return pack({
        "g": 2193, "category": "flyer", "stem": "lisboa-fado-mouraria-night",
        "name": "Mouraria Fado Night Flyer",
        "tags": ["flyer", "portuguese", "lisbon", "fado", "music", "mouraria", "night", "wine", "intimate"],
        "palette": pal,
        "description": "A Mouraria fado night flyer: double frame on espresso, italic Playfair, a sepia guitar photo and a single sparkle.",
        "zh_name": "莫拉利亚法朵之夜传单",
        "zh_tags": ["传单", "葡萄牙文", "里斯本", "法朵", "音乐", "夜晚"],
        "zh_desc": "莫拉利亚法朵夜传单：咖啡底双线框、斜体 Playfair、泛黄吉他照片与一颗星芒。",
        "fr_name": "Soirée fado à la Mouraria",
        "fr_tags": ["flyer", "portugais", "lisbonne", "fado", "musique", "nuit"],
        "fr_desc": "Flyer de fado : double filet espresso, Playfair italique, photo sépia de guitarra.",
    }, [p.dump()])


def t_jazz():
    W, H = DIMS["flyer"]
    pal = ["#1c2a24", "#e8c9b8", "#d45b4a", "#f6efe8", "#c4a07a"]
    p = Page(W, H, lin("#16221e", "#243830", 180))
    p.shape("circle", 480, -80, 420, 420, rad("#d45b4a", a0=0.3))
    p.text("PARC LAFONTAINE", 60, 70, 674, 30, "Oswald", 13, 500, "#e8c9b8",
           align="center", letterSpacing=0.32)
    p.text("Jazz\npique-nique", 50, 120, 694, 200, "Fraunces", 56, 600, "#f6efe8",
           align="center", lineHeight=0.98)
    p.image(90, 340, 614, 380, radius=16, filters={"saturate": 88, "contrast": 108})
    p.shape("pill", 220, 300, 360, 44, "#d45b4a")
    p.text("dimanche 7 juin  ·  15h", 230, 310, 340, 28, "Figtree", 14, 600, "#f6efe8", align="center")
    p.text("couvertures bienvenues  ·  cuivres en plein air", 70, 760, 654, 50, "Figtree", 16, 400, "#e8c9b8",
           align="center", lineHeight=1.4)
    p.line(247, 840, 300, "#c4a07a", strokeWidth=2)
    p.text("entrée libre  ·  Montréal", 70, 870, 654, 36, "Figtree", 16, 500, "#d45b4a", align="center")
    p.text("kiosque du lac  ·  en cas de pluie : oratoire", 70, 980, 654, 30, "Figtree", 13, 400, "#e8c9b8",
           align="center", opacity=0.75)
    return pack({
        "g": 2194, "category": "flyer", "stem": "montreal-parc-jazz-pique-nique",
        "name": "Parc Lafontaine Jazz Picnic",
        "tags": ["flyer", "french", "montreal", "jazz", "picnic", "park", "summer", "brass", "outdoor"],
        "palette": pal,
        "description": "A Montreal park-jazz flyer: forest dusk, coral date pill, Fraunces title and a picnic-blanket photo.",
        "zh_name": "拉方丹公园爵士野餐",
        "zh_tags": ["传单", "法文", "蒙特利尔", "爵士", "野餐", "公园", "夏天"],
        "zh_desc": "蒙特利尔公园爵士传单：林暮绿、珊瑚色日期胶囊、Fraunces 标题与野餐毯照片。",
        "fr_name": "Pique-nique jazz au parc Lafontaine",
        "fr_tags": ["flyer", "français", "montréal", "jazz", "pique-nique", "parc", "été"],
        "fr_desc": "Flyer de jazz en plein air : crépuscule forestier, pilule corail, titre Fraunces.",
    }, [p.dump()])


def t_nightmarket():
    W, H = DIMS["flyer"]
    pal = ["#1a120e", "#e4572e", "#f2c14e", "#2f5a54", "#f7f0e6"]
    p = Page(W, H, "#1a120e")
    p.shape("rect", 0, 0, W, 120, "#e4572e")
    p.text("寧夏夜市", 40, 36, 714, 60, "Noto Serif TC", 36, 700, "#f7f0e6", align="center")
    p.shape("rect", 0, 120, W, 16, "#f2c14e")
    p.image(40, 160, 714, 420, radius=0, filters={"saturate": 110, "contrast": 112})
    p.text("夜的熱炒與燈", 50, 610, 694, 80, "ZCOOL XiaoWei" if False else "Noto Serif TC", 40, 600, "#f2c14e",
           align="center")
    # ZCOOL XiaoWei is simplified-only; Traditional title uses Noto Serif TC
    p.text("週五至週日  18:00–00:30", 50, 700, 694, 36, "Noto Sans TC", 18, 500, "#f7f0e6", align="center")
    items = [("蚵仔煎", "夜市口"), ("牛肉湯", "二巷"), ("芒果冰", "後段")]
    for i, (name, loc) in enumerate(items):
        x = 50 + i * 240
        p.shape("rounded-rect", x, 760, 220, 160, "#2f5a54")
        p.text(name, x + 10, 790, 200, 50, "Noto Sans TC", 22, 700, "#f7f0e6", align="center")
        p.text(loc, x + 10, 850, 200, 30, "Noto Sans TC", 14, 400, "#f2c14e", align="center")
    p.text("大同區寧夏路  ·  台北", 50, 980, 694, 30, "Noto Sans TC", 14, 400, "#e4572e",
           align="center", letterSpacing=0.12)
    return pack({
        "g": 2195, "category": "flyer", "stem": "taipei-ningxia-night-market",
        "name": "Ningxia Night Market Flyer",
        "tags": ["flyer", "traditional-chinese", "taipei", "night-market", "food", "taiwan", "neon", "street"],
        "palette": pal,
        "description": "A Taipei Ningxia night-market flyer: lacquer red header, Traditional Ming title, three stall tiles in teal.",
        "zh_name": "宁夏夜市传单",
        "zh_tags": ["传单", "繁体中文", "台北", "夜市", "美食", "台湾"],
        "zh_desc": "台北宁夏夜市传单：漆红顶栏、繁体明朝标题、三张青绿摊位卡片。",
        "fr_name": "Marché de nuit Ningxia",
        "fr_tags": ["flyer", "chinois traditionnel", "taipei", "marché de nuit", "cuisine", "taïwan"],
        "fr_desc": "Flyer du marché Ningxia : bandeau laque, titre Ming traditionnel, trois cartes d'étals.",
    }, [p.dump()])


def t_lucha():
    W, H = DIMS["poster"]
    pal = ["#141414", "#e23c3c", "#f2c14e", "#2b4c7e", "#f4f0ea"]
    p = Page(W, H, "#141414")
    p.shape("burst-16", 248, 180, 800, 800, "#e23c3c", opacity=0.18, rotation=8)
    p.shape("burst-12", 348, 280, 600, 600, "#f2c14e", opacity=0.12)
    p.image(348, 300, 600, 720, radius=8, filters={"saturate": 108, "contrast": 116})
    p.shape("rect", 0, 0, W, 28, "#e23c3c")
    p.shape("rect", 0, H - 28, W, 28, "#2b4c7e")
    p.text("ARENA MÉXICO", 80, 70, 1136, 36, "Oswald", 18, 500, "#f2c14e",
           align="center", letterSpacing=0.4)
    p.text("LUCHA\nLIBRE", 80, 1080, 1136, 280, "Bebas Neue", 120, 400, "#f4f0ea",
           align="center", lineHeight=0.86, letterSpacing=0.04)
    p.text("sábado  ·  20:30  ·  dos de tres caídas", 80, 1380, 1136, 40, "Oswald", 20, 500, "#e23c3c",
           align="center", letterSpacing=0.12)
    p.text("máscara vs máscara  ·  boletos en taquilla", 80, 1520, 1136, 36, "Figtree", 16, 400, "#f4f0ea",
           align="center", opacity=0.8)
    p.shape("star-5", 80, 80, 40, 40, "#f2c14e", opacity=0.8)
    p.shape("star-5", 1176, 80, 40, 40, "#e23c3c", opacity=0.8)
    p.shape("star-5", 80, 1600, 40, 40, "#2b4c7e")
    p.shape("star-5", 1176, 1600, 40, 40, "#f2c14e")
    p.shape("lightning", 90, 1100, 40, 60, "#f2c14e", rotation=-18, opacity=0.85)
    p.shape("lightning", 1166, 1100, 40, 60, "#e23c3c", rotation=18, opacity=0.85)
    return pack({
        "g": 2196, "category": "poster", "stem": "cdmx-lucha-libre-sabado",
        "name": "Arena México Lucha Libre",
        "tags": ["poster", "spanish", "mexico-city", "lucha-libre", "sports", "wrestling", "gold", "crimson", "night"],
        "palette": pal,
        "description": "A CDMX lucha poster: black field, gold burst behind a mask photo, huge Bebas lettering and indigo foot bar.",
        "zh_name": "墨西哥城自由摔跤海报",
        "zh_tags": ["海报", "西班牙文", "墨西哥城", "自由摔跤", "体育", "面具"],
        "zh_desc": "墨西哥城摔跤海报：黑底金爆、面具照片、超大 Bebas 字与靛蓝底栏。",
        "fr_name": "Lucha libre à l'Arena México",
        "fr_tags": ["affiche", "espagnol", "mexico", "lucha libre", "sport", "masque"],
        "fr_desc": "Affiche de lucha : champ noir, burst or, photo de masque, titrage Bebas.",
    }, [p.dump()])


def t_rainjazz():
    W, H = DIMS["poster"]
    pal = ["#1a2230", "#c9d6e0", "#8c3b2a", "#e8d5b0", "#4a5c6e"]
    p = Page(W, H, lin("#151c28", "#243044", 180))
    for i in range(18):
        p.line(80 + i * 64, 80, 240, "#c9d6e0", rotation=78, opacity=0.08, strokeWidth=1, height=1)
    p.text("下北沢", 80, 80, 1136, 50, "Shippori Mincho", 22, 600, "#e8d5b0",
           align="center", letterSpacing=0.46)
    p.text("雨の\nジャズ", 80, 160, 1136, 280, "Zen Old Mincho", 92, 600, "#c9d6e0",
           align="center", lineHeight=1.05)
    p.image(168, 480, 960, 620, radius=4, filters={"saturate": 60, "contrast": 118, "grayscale": 20})
    p.shape("rect", 168, 480, 960, 620, "transparent", stroke="#8c3b2a", strokeWidth=2)
    p.text("11.21 sat  ·  19:00  ·  basement trio", 80, 1140, 1136, 40, "Noto Sans JP", 18, 400, "#e8d5b0",
           align="center", letterSpacing=0.08)
    p.text("サックス、雨音、小さな部屋", 80, 1280, 1136, 50, "Noto Sans JP", 20, 400, "#c9d6e0",
           align="center")
    p.line(468, 1380, 360, "#8c3b2a", strokeWidth=2)
    p.text("shimokitazawa  ·  12 seats", 80, 1440, 1136, 36, "Noto Sans JP", 14, 400, "#4a5c6e",
           align="center", letterSpacing=0.18)
    return pack({
        "g": 2197, "category": "poster", "stem": "shimokitazawa-ame-jazz",
        "name": "Shimokitazawa Rain Jazz",
        "tags": ["poster", "japanese", "tokyo", "jazz", "rain", "minimal", "indigo", "music", "basement"],
        "palette": pal,
        "description": "A Shimokitazawa rain-jazz poster: slate indigo, falling hairlines, Zen Old Mincho and a wet-street photo.",
        "zh_name": "下北泽雨中爵士",
        "zh_tags": ["海报", "日文", "东京", "爵士", "雨", "极简", "靛蓝"],
        "zh_desc": "下北泽雨爵士海报：石板靛蓝、下落发丝线、Zen Old Mincho 与湿街照片。",
        "fr_name": "Jazz sous la pluie à Shimokitazawa",
        "fr_tags": ["affiche", "japonais", "tokyo", "jazz", "pluie", "minimal", "indigo"],
        "fr_desc": "Affiche de cave : indigo ardoise, filets de pluie, mincho, photo de rue mouillée.",
    }, [p.dump()])


def t_cairobooks():
    W, H = DIMS["poster"]
    pal = ["#2a2418", "#c4a574", "#8c3b2a", "#f3ebe0", "#1a120e"]
    p = Page(W, H, lin("#241e14", "#3a3224", 160))
    p.shape("frame-border", 48, 48, W - 96, H - 96, "transparent", stroke="#c4a574", strokeWidth=3)
    p.shape("frame-border", 64, 64, W - 128, H - 128, "transparent", stroke="#8c3b2a", strokeWidth=1, opacity=0.6)
    p.text("أزبكية", 100, 120, 1096, 50, "Reem Kufi", 24, 500, "#c4a574",
           align="center", letterSpacing=0.2)
    p.text("معرض\nالكتاب", 100, 190, 1096, 280, "Amiri", 84, 700, "#f3ebe0",
           align="center", lineHeight=1.1)
    p.image(198, 520, 900, 560, radius=0, filters={"saturate": 70, "contrast": 110, "sepia": 16})
    p.line(398, 1120, 500, "#c4a574", strokeWidth=2)
    p.text("مارس ٢٠٢٦  ·  سور الأزبكية", 100, 1180, 1096, 50, "Cairo", 22, 500, "#c4a574",
           align="center")
    p.text("روايات، شعر، قهوة على الرصيف", 100, 1280, 1096, 50, "Noto Naskh Arabic", 20, 400, "#f3ebe0",
           align="center")
    p.text("CAIRO BOOK WALL", 100, 1500, 1096, 30, "Oswald", 14, 500, "#c4a574",
           align="center", letterSpacing=0.32, opacity=0.7)
    for i, (x, y) in enumerate([(90, 90), (1160, 90), (90, 1560), (1160, 1560)]):
        p.shape("star-8", x, y, 46, 46, "#c4a574", opacity=0.55, rotation=i * 8)
    p.shape("rect", 198, 520, 900, 8, "#8c3b2a", opacity=0.5)
    p.shape("rect", 198, 1072, 900, 8, "#8c3b2a", opacity=0.5)
    return pack({
        "g": 2198, "category": "poster", "stem": "cairo-azbakeya-kutub-fair",
        "name": "Azbakeya Book Wall Poster",
        "tags": ["poster", "arabic", "cairo", "books", "literature", "azbakeya", "gold", "fair", "culture"],
        "palette": pal,
        "description": "A Cairo Azbakeya book-fair poster: brass frame on ink brown, Amiri display, a wall-of-books photo.",
        "zh_name": "开罗阿兹巴基亚书墙",
        "zh_tags": ["海报", "阿拉伯文", "开罗", "书展", "文学", "金色"],
        "zh_desc": "开罗阿兹巴基亚书展海报：墨棕底铜框、Amiri 大字、书墙照片。",
        "fr_name": "Mur de livres d'Azbakeya",
        "fr_tags": ["affiche", "arabe", "caire", "livres", "littérature", "or"],
        "fr_desc": "Affiche de foire : cadre laiton, titrage Amiri, photo d'un mur de livres.",
    }, [p.dump()])


def t_liguria():
    W, H = DIMS["infographic"]
    pal = ["#f6efe8", "#2f5a54", "#8c3b2a", "#e8d5b0", "#1f3d2b"]
    p = Page(W, H, "#f6efe8")
    p.shape("rect", 0, 0, W, 220, "#2f5a54")
    p.text("LIGURIA", 40, 36, 720, 30, "Oswald", 14, 500, "#e8d5b0", align="center", letterSpacing=0.36)
    p.text("Il piatto\nblu", 40, 70, 720, 120, "Fraunces", 40, 600, "#f6efe8", align="center", lineHeight=1.02)
    foods = [
        ("Olio", "un cucchiaio", "cold press, Taggiasca"),
        ("Pesce", "due volte", "acciughe, orata"),
        ("Verdura", "metà piatto", "bietole, carciofi"),
        ("Legumi", "una scodella", "ceci di Badalucco"),
        ("Pane", "un filo", "focaccia, non di più"),
    ]
    for i, (t, amt, d) in enumerate(foods):
        y = 260 + i * 280
        p.shape("rounded-rect", 40, y, 720, 250, "#fffaf2")
        p.shape("circle", 70, y + 70, 110, 110, "#2f5a54")
        p.text(str(i + 1), 70, y + 100, 110, 50, "Oswald", 28, 500, "#e8d5b0", align="center")
        p.text(t, 210, y + 40, 500, 50, "Fraunces", 28, 600, "#1f3d2b")
        p.text(amt, 210, y + 100, 500, 36, "Figtree", 18, 600, "#8c3b2a")
        p.text(d, 210, y + 150, 500, 40, "Figtree", 16, 400, "#2f5a54")
    p.text("cinque abitudini, niente dizioni da guru", 40, 1680, 720, 40, "Figtree", 14, 400, "#2f5a54",
           align="center")
    p.text("fonte: cucina di Noli, 2026  ·  esempio", 40, 1860, 720, 30, "Figtree", 12, 400, "#8c3b2a",
           align="center", letterSpacing=0.06)
    return pack({
        "g": 2199, "category": "infographic", "stem": "liguria-blue-zone-plate",
        "name": "Liguria Blue Plate Infographic",
        "tags": ["infographic", "italian", "liguria", "health", "diet", "mediterranean", "food", "teal", "longevity"],
        "palette": pal,
        "description": "A Ligurian diet infographic: five numbered habits on cream, teal discs, Fraunces Italian titles.",
        "zh_name": "利古里亚蓝色餐盘信息图",
        "zh_tags": ["信息图", "意大利文", "利古里亚", "健康", "地中海饮食", "长寿"],
        "zh_desc": "利古里亚饮食信息图：米白底五条编号习惯、青绿圆盘、Fraunces 意大利文。",
        "fr_name": "Assiette bleue de Ligurie",
        "fr_tags": ["infographie", "italien", "ligurie", "santé", "méditerranée", "alimentation"],
        "fr_desc": "Infographie ligurienne : cinq habitudes numérotées, disques teal, titres Fraunces.",
    }, [p.dump()])


def t_ayurveda():
    W, H = DIMS["infographic"]
    pal = ["#f4efe6", "#3b2418", "#d6c48a", "#6b2a2a", "#2f5a3a"]
    p = Page(W, H, lin("#f7f2e8", "#ead9c0", 180))
    p.text("दिनचर्या", 40, 50, 720, 50, "Martel", 22, 700, "#6b2a2a", align="center", letterSpacing=0.12)
    p.text("दिन की घड़ी", 40, 110, 720, 70, "Teko", 42, 600, "#3b2418", align="center")
    hours = [
        ("5:30", "जागरण", "हल्की आँखों की क्रिया"),
        ("7:00", "स्नान", "गुनगुना जल, तेल नहीं"),
        ("8:00", "नाश्ता", "मौसमी फल, गर्म पानी"),
        ("12:30", "भोजन", "सबसे बड़ा भोजन"),
        ("16:00", "चाय", "अदरक, थोड़ी सी"),
        ("19:00", "रात का", "हल्का, जल्दी"),
        ("21:30", "शयन", "परदे बंद, तेल मालिश"),
    ]
    for i, (hr, t, d) in enumerate(hours):
        y = 220 + i * 230
        p.shape("rounded-rect", 50, y, 700, 210, "#fffaf0")
        p.shape("rect", 50, y, 10, 210, "#2f5a3a" if i % 2 == 0 else "#6b2a2a")
        p.text(hr, 80, y + 30, 200, 40, "Teko", 28, 600, "#6b2a2a")
        p.text(t, 80, y + 80, 620, 50, "Hind", 26, 600, "#3b2418")
        p.text(d, 80, y + 140, 620, 40, "Mukta", 16, 400, "#2f5a3a")
    p.text("उदाहरण दिनचर्या  ·  व्यक्तिगत सलाह नहीं", 40, 1860, 720, 30, "Mukta", 13, 400, "#6b2a2a",
           align="center")
    return pack({
        "g": 2200, "category": "infographic", "stem": "ayurveda-dinacharya-clock",
        "name": "Ayurveda Dinacharya Clock",
        "tags": ["infographic", "hindi", "ayurveda", "health", "routine", "wellness", "devanagari", "earth"],
        "palette": pal,
        "description": "A Hindi dinacharya infographic: seven time blocks on warm paper, Teko hours, Martel kicker.",
        "zh_name": "阿育吠陀作息钟信息图",
        "zh_tags": ["信息图", "印地语", "阿育吠陀", "健康", "作息", "疗愈"],
        "zh_desc": "印地语作息信息图：暖纸上七个时辰块，Teko 时间与 Martel 眉题。",
        "fr_name": "Horloge dinacharya ayurvédique",
        "fr_tags": ["infographie", "hindi", "ayurveda", "santé", "routine", "bien-être"],
        "fr_desc": "Infographie hindi : sept blocs horaires, chiffres Teko, kicker Martel.",
    }, [p.dump()])


def t_selecao():
    W, H = DIMS["infographic"]
    pal = ["#f4f0ea", "#1a3a24", "#f2c14e", "#2b4c7e", "#e23c3c"]
    p = Page(W, H, "#f4f0ea")
    p.shape("rect", 0, 0, W, 200, "#1a3a24")
    p.text("SELEÇÃO  ·  4-3-3", 40, 40, 720, 30, "Oswald", 14, 500, "#f2c14e", align="center", letterSpacing=0.28)
    p.text("O campo\ndesenhado", 40, 80, 720, 100, "Bebas Neue", 42, 400, "#f4f0ea", align="center", lineHeight=0.95)
    # pitch
    p.shape("rounded-rect", 80, 240, 640, 900, "#1a3a24")
    p.shape("frame-border", 100, 260, 600, 860, "transparent", stroke="#f2c14e", strokeWidth=2)
    p.line(100, 690, 600, "#f2c14e", strokeWidth=1, opacity=0.5)
    p.shape("circle", 350, 640, 100, 100, "transparent", stroke="#f2c14e", strokeWidth=2)
    # players
    spots = [(400, 320, "9"), (250, 380, "7"), (550, 380, "11"), (400, 520, "10"),
             (250, 560, "8"), (550, 560, "6"), (180, 760, "2"), (320, 800, "3"),
             (480, 800, "4"), (620, 760, "5"), (400, 980, "1")]
    for x, y, n in spots:
        p.shape("circle", x - 22, y - 22, 44, 44, "#f2c14e")
        p.text(n, x - 22, y - 14, 44, 32, "Oswald", 16, 600, "#1a3a24", align="center")
    roles = [("Ataque", "9-7-11 pressionam a saída"), ("Meio", "10 liga, 8 e 6 cobrem"), ("Defesa", "linha de quatro + goleiro")]
    for i, (t, d) in enumerate(roles):
        y = 1200 + i * 200
        p.shape("rect", 60, y, 16, 140, "#e23c3c" if i == 0 else "#2b4c7e" if i == 2 else "#f2c14e")
        p.text(t, 100, y + 10, 640, 40, "Oswald", 22, 500, "#1a3a24")
        p.text(d, 100, y + 60, 640, 50, "Figtree", 16, 400, "#1a3a24", opacity=0.8)
    p.text("exemplo tático  ·  não é escalação oficial", 40, 1860, 720, 28, "Figtree", 12, 400, "#1a3a24",
           align="center", opacity=0.6)
    return pack({
        "g": 2201, "category": "infographic", "stem": "selecao-pitch-433-map",
        "name": "Seleção 4-3-3 Pitch Map",
        "tags": ["infographic", "portuguese", "brazil", "football", "sports", "tactics", "green", "gold"],
        "palette": pal,
        "description": "A Brazilian 4-3-3 pitch infographic: gold discs on a green field, three role bands below in Portuguese.",
        "zh_name": "巴西队 4-3-3 球场图",
        "zh_tags": ["信息图", "葡萄牙文", "巴西", "足球", "体育", "战术"],
        "zh_desc": "巴西 4-3-3 球场信息图：绿场金点，下方三条葡文职责带。",
        "fr_name": "Carte 4-3-3 de la Seleção",
        "fr_tags": ["infographie", "portugais", "brésil", "football", "sport", "tactique"],
        "fr_desc": "Infographie 4-3-3 : disques or sur rectangle vert, trois bandes de rôles.",
    }, [p.dump()])


def t_ceramista():
    W, H = DIMS["resume"]
    pal = ["#efe7d8", "#2f2a26", "#b85c38", "#6b7a3a", "#4a5c6e"]
    p = Page(W, H, "#efe7d8")
    p.shape("rect", 0, 0, 250, H, "#2f2a26")
    p.shape("circle", 55, 48, 140, 140, "#b85c38", opacity=0.9)
    p.image(70, 62, 110, 110, radius="circle", filters={"saturate": 80, "contrast": 110})
    p.text("Inés\nVallès", 24, 220, 202, 90, "Fraunces", 26, 600, "#efe7d8", align="center", lineHeight=1.05)
    p.text("ceramista", 24, 320, 202, 28, "Figtree", 13, 500, "#b85c38", align="center", letterSpacing=0.16)
    p.text("CONTACTO", 24, 380, 202, 24, "Oswald", 11, 500, "#6b7a3a", align="center", letterSpacing=0.2)
    p.text("Gràcia, BCN\nines@valles.cat\n+34 632 018 447", 24, 410, 202, 80, "Figtree", 12, 400, "#efe7d8",
           align="center", lineHeight=1.45)
    p.text("HORNO", 24, 520, 202, 24, "Oswald", 11, 500, "#6b7a3a", align="center", letterSpacing=0.2)
    p.text("Gres 1240 °C\nEsmalte de ceniza\nTorno y placa", 24, 550, 202, 90, "Figtree", 12, 400, "#efe7d8",
           align="center", lineHeight=1.45)
    p.text("Idioma", 280, 48, 500, 28, "Oswald", 12, 500, "#b85c38", letterSpacing=0.24)
    p.text("Cerámica de uso diario", 280, 80, 500, 50, "Fraunces", 28, 600, "#2f2a26")
    p.text("Hago vajilla para cocinas pequeñas. Cada pieza se firma al pie.", 280, 140, 500, 50, "Figtree", 14, 400, "#4a5c6e", lineHeight=1.4)
    jobs = [
        ("2022–26", "Atelier Vallès", "Vajilla para tres restaurantes de Gràcia."),
        ("2018–22", "Taller Poblenou", "Asistente de esmalte y hornadas."),
        ("2016–18", "Escola Massana", "Grado en cerámica aplicada."),
    ]
    p.text("Recorrido", 280, 210, 500, 28, "Oswald", 12, 500, "#b85c38", letterSpacing=0.2)
    for i, (yr, t, d) in enumerate(jobs):
        y = 250 + i * 110
        p.text(yr, 280, y, 120, 24, "Figtree", 12, 600, "#6b7a3a")
        p.text(t, 410, y, 360, 24, "Fraunces", 16, 600, "#2f2a26")
        p.text(d, 410, y + 28, 360, 40, "Figtree", 13, 400, "#4a5c6e")
    p.text("Encargos", 280, 590, 500, 28, "Oswald", 12, 500, "#b85c38", letterSpacing=0.2)
    for i, t in enumerate(["Barra de desayuno, 80 piezas", "Juego de café para 12", "Maceteros de patio"]):
        p.text("–  " + t, 280, 630 + i * 36, 500, 28, "Figtree", 14, 400, "#2f2a26")
    p.shape("leaf", 700, 920, 40, 56, "#6b7a3a", rotation=20, opacity=0.7)
    return pack({
        "g": 2202, "category": "resume", "stem": "gracia-ceramista-valles",
        "name": "Gràcia Ceramicist Resume",
        "tags": ["resume", "spanish", "barcelona", "ceramics", "craft", "atelier", "earth", "cv"],
        "palette": pal,
        "description": "A Gràcia ceramicist CV: charcoal sidebar, Fraunces name, kiln notes and three studio chapters.",
        "zh_name": "格拉西亚陶艺师简历",
        "zh_tags": ["简历", "西班牙文", "巴塞罗那", "陶艺", "手作", "工坊"],
        "zh_desc": "格拉西亚陶艺师简历：木炭侧栏、Fraunces 姓名、窑温笔记与三段工坊经历。",
        "fr_name": "CV de céramiste à Gràcia",
        "fr_tags": ["cv", "espagnol", "barcelone", "céramique", "artisanat", "atelier"],
        "fr_desc": "CV de céramiste : bandeau charbon, nom Fraunces, notes de four.",
    }, [p.dump()])


def t_ikebana():
    W, H = DIMS["resume"]
    pal = ["#f4f0ea", "#2b211c", "#6b3a3a", "#7a8a78", "#c4a07a"]
    p = Page(W, H, "#f4f0ea")
    p.shape("rect", 0, 0, W, 8, "#6b3a3a")
    p.text("京都  ·  池坊", 56, 40, 700, 28, "Noto Sans JP", 13, 500, "#6b3a3a", letterSpacing=0.28)
    p.text("高橋 葵", 56, 76, 500, 60, "Shippori Mincho", 40, 600, "#2b211c")
    p.text("いけばな講師", 56, 140, 500, 28, "Noto Sans JP", 16, 400, "#7a8a78")
    p.line(56, 184, 200, "#c4a07a", strokeWidth=2)
    p.image(560, 40, 200, 240, radius=4, filters={"saturate": 70, "contrast": 108})
    blocks = [
        ("経歴", [
            "2019–  祇園 花の間  講師",
            "2014–19  池坊本部  助手",
            "2012  華道本科  修了",
        ]),
        ("展覧", [
            "2025  京都花展  入選",
            "2023  町家の一輪  企画",
            "2021  夏季いけばな教室",
        ]),
        ("連絡", [
            "aoi@hananoma.jp",
            "京都市東山区  +81 75 000 441",
            "水曜休  ·  予約制",
        ]),
    ]
    for i, (h, lines) in enumerate(blocks):
        y = 310 + i * 230
        p.text(h, 56, y, 200, 28, "Noto Sans JP", 14, 500, "#6b3a3a", letterSpacing=0.2)
        for j, ln in enumerate(lines):
            p.text(ln, 56, y + 40 + j * 36, 700, 28, "Noto Sans JP", 15, 400, "#2b211c")
    p.shape("leaf", 720, 920, 36, 52, "#7a8a78", rotation=-25, opacity=0.8)
    p.shape("leaf", 748, 940, 28, 40, "#6b3a3a", rotation=15, opacity=0.6)
    return pack({
        "g": 2203, "category": "resume", "stem": "gion-ikebana-sensei-takahashi",
        "name": "Gion Ikebana Sensei Resume",
        "tags": ["resume", "japanese", "kyoto", "ikebana", "culture", "gion", "minimal", "cv"],
        "palette": pal,
        "description": "A Gion ikebana teacher's CV: paper field, Shippori name, three quiet chapters and two ink leaves.",
        "zh_name": "祇园花道讲师简历",
        "zh_tags": ["简历", "日文", "京都", "花道", "文化", "祇园", "极简"],
        "zh_desc": "祇园花道讲师简历：纸色底、明朝体姓名、三段静章与两片墨叶。",
        "fr_name": "CV de sensei d'ikebana à Gion",
        "fr_tags": ["cv", "japonais", "kyoto", "ikebana", "culture", "gion", "minimal"],
        "fr_desc": "CV d'enseignante : papier, nom mincho, trois chapitres, deux feuilles.",
    }, [p.dump()])


def t_alpenmilch():
    W, H = DIMS["logo"]
    pal = ["#f4f0ea", "#2f4a6e", "#c4a07a", "#1f1a16"]
    p = Page(W, H, "#f4f0ea")
    p.shape("circle", 90, 40, 320, 320, "transparent", stroke="#2f4a6e", strokeWidth=3)
    p.shape("mountain" if False else "triangle", 160, 90, 180, 140, "#2f4a6e")
    p.shape("triangle", 210, 120, 80, 70, "#c4a07a")
    p.shape("droplet", 228, 210, 44, 64, "#2f4a6e", rotation=180)
    p.text("ALPENMILCH", 40, 360, 420, 40, "Oswald", 22, 500, "#1f1a16",
           align="center", letterSpacing=0.22)
    p.text("GENOSSENSCHAFT", 40, 400, 420, 28, "Figtree", 11, 500, "#2f4a6e",
           align="center", letterSpacing=0.28)
    p.shape("circle", 236, 168, 28, 28, "#f4f0ea")
    p.shape("sparkle", 330, 70, 22, 22, "#c4a07a", opacity=0.8)
    p.shape("sparkle", 148, 70, 18, 18, "#2f4a6e", opacity=0.5)
    return pack({
        "g": 2204, "category": "logo", "stem": "alpenmilch-genossenschaft-mark",
        "name": "Alpenmilch Cooperative Mark",
        "tags": ["logo", "german", "alpine", "dairy", "cooperative", "mark", "navy", "gold", "mountain"],
        "palette": pal,
        "description": "An Alpine dairy-coop mark: navy peak inside a ring, inverted droplet of milk, Oswald wordmark.",
        "zh_name": "阿尔卑斯乳业合作社标志",
        "zh_tags": ["标志", "德文", "阿尔卑斯", "乳业", "合作社", "山峰"],
        "zh_desc": "阿尔卑斯乳业标志：环内海军蓝山峰、倒置奶滴与 Oswald 字标。",
        "fr_name": "Marque Alpenmilch",
        "fr_tags": ["logo", "allemand", "alpes", "laiterie", "coopérative", "montagne"],
        "fr_desc": "Marque laitière : cime marine dans un anneau, goutte inversée, wordmark Oswald.",
    }, [p.dump()])


def t_tavla():
    W, H = DIMS["logo"]
    pal = ["#1a120e", "#c45c26", "#e8d5b0", "#2f5a54"]
    p = Page(W, H, "#1a120e")
    p.shape("rounded-rect", 70, 70, 360, 240, "#e8d5b0")
    for i in range(6):
        p.shape("triangle", 90 + i * 54, 90, 48, 90, "#c45c26" if i % 2 == 0 else "#2f5a54")
        p.shape("triangle", 90 + i * 54, 200, 48, 90, "#2f5a54" if i % 2 == 0 else "#c45c26", rotation=180)
    p.shape("circle", 228, 188, 44, 44, "#1a120e")
    p.text("GALATA", 70, 330, 360, 40, "Oswald", 22, 500, "#e8d5b0", align="center", letterSpacing=0.28)
    p.text("TAVLA", 70, 372, 360, 36, "Oswald", 18, 500, "#c45c26", align="center", letterSpacing=0.36)
    return pack({
        "g": 2205, "category": "logo", "stem": "galata-tavla-kahvehane-mark",
        "name": "Galata Tavla Kahvehane Mark",
        "tags": ["logo", "turkish", "istanbul", "backgammon", "games", "cafe", "galata", "board"],
        "palette": pal,
        "description": "An Istanbul tavla café mark: a condensed backgammon board, espresso field, Oswald bilingual wordmark.",
        "zh_name": "加拉塔双陆棋咖啡馆标志",
        "zh_tags": ["标志", "土耳其文", "伊斯坦布尔", "双陆棋", "游戏", "咖啡馆"],
        "zh_desc": "伊斯坦布尔双陆棋咖啡馆标志：浓缩棋盘、咖啡底、Oswald 字标。",
        "fr_name": "Marque Galata Tavla",
        "fr_tags": ["logo", "turc", "istanbul", "backgammon", "jeux", "café"],
        "fr_desc": "Marque de kahvehane : plateau de tavla condensé, champ espresso.",
    }, [p.dump()])


def t_kenafeh():
    W, H = DIMS["business-card"]
    pal = ["#3b2418", "#e6b35a", "#8c3b2a", "#f6efe4"]
    p = Page(W, H, "#3b2418")
    p.shape("rect", 0, 0, 12, H, "#e6b35a")
    p.text("حلويات نور", 30, 28, 360, 40, "Amiri", 22, 700, "#e6b35a", align="right")
    p.text("كنافة وقطر", 30, 72, 360, 28, "Cairo", 14, 500, "#f6efe4", align="right")
    p.line(180, 118, 200, "#8c3b2a", strokeWidth=1)
    p.text("ليلى قاسم", 30, 140, 360, 28, "IBM Plex Sans Arabic", 16, 500, "#f6efe4", align="right")
    p.text("بيروت  ·  +961 1 448 220", 30, 178, 360, 24, "Cairo", 12, 400, "#e6b35a", align="right")
    p.text("halawiyatnour.lb", 30, 230, 360, 22, "Cairo", 12, 400, "#f6efe4", align="right", opacity=0.8)
    p.shape("sparkle", 40, 40, 28, 28, "#e6b35a", opacity=0.9)
    p.shape("sparkle", 70, 48, 16, 16, "#8c3b2a", opacity=0.7)
    p.shape("rect", 0, H - 8, W, 8, "#e6b35a")
    return pack({
        "g": 2206, "category": "business-card", "stem": "beirut-kenafeh-atelier-card",
        "name": "Beirut Kenafeh Atelier Card",
        "tags": ["business-card", "arabic", "beirut", "pastry", "kenafeh", "food", "gold", "rtl"],
        "palette": pal,
        "description": "A Beirut pastry card: espresso field, gold Kufic shop name, right-aligned Arabic contact line.",
        "zh_name": "贝鲁特库纳法名片",
        "zh_tags": ["名片", "阿拉伯文", "贝鲁特", "甜点", "库纳法", "金色"],
        "zh_desc": "贝鲁特甜点名片：咖啡底、金色店名、右对齐阿拉伯文联系行。",
        "fr_name": "Carte kenafeh de Beyrouth",
        "fr_tags": ["carte de visite", "arabe", "beyrouth", "pâtisserie", "kenafeh", "or"],
        "fr_desc": "Carte de pâtisserie : champ espresso, nom doré, contacts alignés à droite.",
    }, [p.dump()])


def t_goldsmith():
    W, H = DIMS["business-card"]
    pal = ["#1a1a1a", "#c9a36a", "#efe7d8", "#4a2a22"]
    p = Page(W, H, "#1a1a1a")
    p.shape("ring", 22, 90, 110, 110, "#c9a36a", opacity=0.9)
    p.shape("circle", 52, 120, 50, 50, "#c9a36a", opacity=0.35)
    p.text("נועה זהב", 150, 70, 340, 40, "Heebo", 22, 600, "#efe7d8", align="right")
    p.text("צורפת  ·  תל אביב", 150, 114, 340, 28, "Assistant", 14, 400, "#c9a36a", align="right")
    p.line(250, 160, 200, "#4a2a22", strokeWidth=1)
    p.text("Dizengoff 118  ·  03-441-902", 150, 180, 340, 24, "Assistant", 12, 400, "#efe7d8", align="right")
    p.text("noazahav.studio", 150, 230, 340, 22, "Heebo", 12, 400, "#c9a36a", align="right", letterSpacing=0.08)
    p.shape("sparkle", 40, 36, 18, 18, "#c9a36a", opacity=0.7)
    p.shape("rect", 0, 0, W, 6, "#c9a36a")
    return pack({
        "g": 2207, "category": "business-card", "stem": "telaviv-goldsmith-noa-zahav",
        "name": "Tel Aviv Goldsmith Card",
        "tags": ["business-card", "hebrew", "tel-aviv", "jewelry", "goldsmith", "fashion", "gold", "rtl"],
        "palette": pal,
        "description": "A Tel Aviv goldsmith card: black field, brass ring mark, Hebrew name in Heebo aligned to the right.",
        "zh_name": "特拉维夫金匠名片",
        "zh_tags": ["名片", "希伯来文", "特拉维夫", "珠宝", "金匠", "时尚"],
        "zh_desc": "特拉维夫金匠名片：黑底、黄铜圆环、Heebo 希伯来文右对齐。",
        "fr_name": "Carte d'orfèvre à Tel-Aviv",
        "fr_tags": ["carte de visite", "hébreu", "tel-aviv", "bijou", "orfèvre", "or"],
        "fr_desc": "Carte d'orfèvre : champ noir, anneau laiton, nom hébreu à droite.",
    }, [p.dump()])


def t_naxos():
    W, H = DIMS["invitation"]
    pal = ["#f6efe8", "#2f4a3a", "#c4a07a", "#6b3a3a", "#e8d5b0"]
    p = Page(W, H, lin("#f9f4ec", "#ead9c4", 180))
    p.shape("frame-border", 40, 40, 920, 1320, "transparent", stroke="#2f4a3a", strokeWidth=2)
    p.shape("frame-border", 52, 52, 896, 1296, "transparent", stroke="#c4a07a", strokeWidth=1, opacity=0.6)
    p.shape("leaf", 470, 80, 60, 80, "#2f4a3a", rotation=-20, opacity=0.8)
    p.shape("leaf", 500, 90, 48, 70, "#c4a07a", rotation=18, opacity=0.8)
    p.text("ΝΑΞΟΣ", 80, 180, 840, 30, "Syne", 14, 700, "#6b3a3a", align="center", letterSpacing=0.4)
    p.text("Ελένη  &  Νίκος", 80, 230, 840, 80, "Noto Serif", 40, 600, "#2f4a3a", align="center")
    p.line(350, 330, 300, "#c4a07a", strokeWidth=1)
    p.text("σας καλούν στον γάμο τους", 80, 360, 840, 40, "Manrope", 16, 400, "#6b3a3a", align="center")
    p.image(180, 430, 640, 420, radius=8, filters={"saturate": 80, "contrast": 108})
    p.text("12 Σεπτεμβρίου 2026", 80, 890, 840, 40, "Noto Serif", 22, 600, "#2f4a3a", align="center")
    p.text("ελαιώνας στον Απείρανθο  ·  18:00", 80, 940, 840, 36, "Manrope", 16, 400, "#6b3a3a", align="center")
    p.text("δείπνο υπό τους κορμούς", 80, 1020, 840, 36, "Manrope", 15, 400, "#c4a07a", align="center")
    p.shape("flower-5", 470, 1120, 60, 60, "#6b3a3a", opacity=0.7)
    p.text("RSVP  ·  naxosolive.gr", 80, 1220, 840, 30, "Manrope", 13, 500, "#2f4a3a",
           align="center", letterSpacing=0.16)
    return pack({
        "g": 2208, "category": "invitation", "stem": "naxos-olive-grove-wedding",
        "name": "Naxos Olive Grove Wedding",
        "tags": ["invitation", "greek", "naxos", "wedding", "olive", "island", "serif", "cream"],
        "palette": pal,
        "description": "A Naxos olive-grove wedding invite: double frame, two leaves, Greek serif names and a grove photo.",
        "zh_name": "纳克索斯橄榄园婚礼请柬",
        "zh_tags": ["邀请函", "希腊文", "纳克索斯", "婚礼", "橄榄", "海岛"],
        "zh_desc": "纳克索斯橄榄园婚礼请柬：双线框、两片叶、希腊衬线姓名与园景照片。",
        "fr_name": "Mariage dans l'oliveraie de Naxos",
        "fr_tags": ["invitation", "grec", "naxos", "mariage", "olivier", "île"],
        "fr_desc": "Faire-part : double filet, deux feuilles, noms grecs, photo d'oliveraie.",
    }, [p.dump()])


def t_baekil():
    W, H = DIMS["invitation"]
    pal = ["#f7f1ea", "#7a3048", "#c4a07a", "#2b211c", "#e8d5b0"]
    p = Page(W, H, "#f7f1ea")
    p.shape("circle", 300, -80, 400, 400, rad("#7a3048", a0=0.12))
    p.shape("flower-8", 80, 80, 70, 70, "#c4a07a", opacity=0.7)
    p.shape("flower-8", 850, 80, 70, 70, "#7a3048", opacity=0.55)
    p.text("백일잔치", 80, 160, 840, 40, "Noto Sans KR", 16, 500, "#7a3048",
           align="center", letterSpacing=0.32)
    p.text("이서준", 80, 220, 840, 90, "Gowun Batang", 56, 700, "#2b211c", align="center")
    p.text("태어난 지 백 날, 함께 밥을 나눕니다", 80, 320, 840, 40, "Noto Sans KR", 16, 400, "#7a3048",
           align="center")
    p.image(200, 400, 600, 520, radius=16, filters={"saturate": 85, "contrast": 108})
    p.text("2026. 4. 18  토  12:00", 80, 960, 840, 40, "Noto Sans KR", 18, 500, "#2b211c", align="center")
    p.text("한남동  ·  작은 마당", 80, 1010, 840, 36, "Noto Sans KR", 16, 400, "#7a3048", align="center")
    p.line(350, 1080, 300, "#c4a07a", strokeWidth=1)
    p.text("돌옷 대신 흰 두루마기  ·  선물 사양", 80, 1120, 840, 36, "Noto Sans KR", 14, 400, "#2b211c",
           align="center", opacity=0.75)
    p.shape("flower-5", 470, 1220, 60, 60, "#7a3048", opacity=0.7)
    return pack({
        "g": 2209, "category": "invitation", "stem": "busan-baekil-janchi-seojun",
        "name": "Baekil First Hundred Days",
        "tags": ["invitation", "korean", "baekil", "family", "baby", "busan", "blush", "ceremony"],
        "palette": pal,
        "description": "A Korean baekil invitation: blush paper, Gowun Batang name, peony corners and a courtyard photo.",
        "zh_name": "百日宴请柬",
        "zh_tags": ["邀请函", "韩文", "百日宴", "家庭", "婴儿", "庆典"],
        "zh_desc": "韩国百日宴请柬：腮红纸、Gowun Batang 姓名、牡丹转角与庭院照片。",
        "fr_name": "Invitation baekil",
        "fr_tags": ["invitation", "coréen", "baekil", "famille", "bébé", "cérémonie"],
        "fr_desc": "Invitation des cent jours : papier blush, nom Batang, pivoines en coin.",
    }, [p.dump()])


def t_thai_menu():
    W, H = DIMS["menu"]
    pal = ["#f4efe6", "#1f3d2b", "#c45c26", "#2f5a54", "#e8d5b0"]
    p = Page(W, H, lin("#f7f3ea", "#eadfc8", 180))
    p.shape("rect", 0, 0, W, 18, "#1f3d2b")
    p.shape("rect", 0, H - 18, W, 18, "#c45c26")
    p.text("แม่น้ำเจ้าพระยา", 50, 50, 694, 36, "Prompt", 14, 500, "#c45c26",
           align="center", letterSpacing=0.2)
    p.text("ครัวคุณหญิง", 50, 90, 694, 70, "Taviraj", 36, 600, "#1f3d2b", align="center")
    p.line(247, 170, 300, "#2f5a54", strokeWidth=1)
    dishes = [
        ("ยำ", [("ยำมะม่วง", "180"), ("ยำสมุนไพร", "160")]),
        ("ต้ม", [("ต้มยำกุ้ง", "240"), ("แกงเลียง", "180")]),
        ("ผัด", [("ผัดกระเพราปู", "260"), ("ข้าวผัดสับปะรด", "190")]),
        ("ของหวาน", [("ข้าวเหนียวมะม่วง", "140"), ("ทับทิมกรอบ", "120")]),
    ]
    y = 200
    for sec, items in dishes:
        p.text(sec, 70, y, 200, 32, "Prompt", 16, 600, "#c45c26", letterSpacing=0.16)
        y += 40
        for name, price in items:
            p.text(name, 70, y, 480, 28, "Sarabun", 16, 500, "#1f3d2b")
            p.line(300, y + 16, 300, "#2f5a54", strokeWidth=1, strokeStyle="dotted", opacity=0.5)
            p.text(price, 620, y, 100, 28, "Sarabun", 16, 600, "#c45c26", align="right")
            y += 40
        y += 16
    p.text("ที่นั่งริมน้ำ  ·  18:00–22:00", 50, 1020, 694, 28, "Sarabun", 13, 400, "#2f5a54",
           align="center", letterSpacing=0.08)
    return pack({
        "g": 2210, "category": "menu", "stem": "chaophraya-khun-ying-kitchen",
        "name": "Chao Phraya Khun Ying Menu",
        "tags": ["menu", "thai", "bangkok", "riverside", "food", "restaurant", "green", "gold"],
        "palette": pal,
        "description": "A Chao Phraya riverside menu: Taviraj masthead, dotted baht leaders, four Thai sections on warm paper.",
        "zh_name": "湄南河坤英厨房菜单",
        "zh_tags": ["菜单", "泰文", "曼谷", "河边", "餐厅", "美食"],
        "zh_desc": "湄南河边菜单：Taviraj 店招、虚线价格引导、四段泰文菜组。",
        "fr_name": "Menu Khun Ying sur le Chao Phraya",
        "fr_tags": ["menu", "thaï", "bangkok", "fleuve", "restaurant", "cuisine"],
        "fr_desc": "Menu de berge : enseigne Taviraj, filets pointillés, quatre sections thaïes.",
    }, [p.dump()])


def t_yerevan():
    W, H = DIMS["menu"]
    pal = ["#f3ebe0", "#6b1d2a", "#c4a07a", "#2a2418", "#7a8a78"]
    p = Page(W, H, "#f3ebe0")
    p.shape("frame-border", 32, 32, 730, 1059, "transparent", stroke="#6b1d2a", strokeWidth=2)
    p.text("ԵՐԵՎԱՆ", 60, 60, 674, 28, "Noto Sans Armenian", 14, 600, "#c4a07a",
           align="center", letterSpacing=0.28)
    p.text("Թոնիր", 60, 96, 674, 70, "Noto Serif Armenian", 40, 600, "#6b1d2a", align="center")
    p.text("լավաշ, խորոված, գինի", 60, 170, 674, 28, "Noto Sans Armenian", 14, 400, "#2a2418",
           align="center")
    p.line(247, 214, 300, "#c4a07a", strokeWidth=1)
    rows = [
        ("Լավաշ", "տաք, կակաչով", "1.2"),
        ("Խորոված", "խոզի, խոտաբույս", "4.8"),
        ("Դոլմա", "խաղողի տերև", "3.4"),
        ("Հարիսա", "ձմեռային", "2.9"),
        ("Գաթա", "քաղցր", "1.6"),
        ("Արենի", "կարմիր գինի", "3.2"),
    ]
    for i, (n, d, pr) in enumerate(rows):
        y = 250 + i * 110
        p.text(n, 80, y, 420, 32, "Noto Serif Armenian", 20, 600, "#2a2418")
        p.text(d, 80, y + 36, 420, 24, "Noto Sans Armenian", 13, 400, "#7a8a78")
        p.text(pr, 560, y, 140, 32, "Noto Serif Armenian", 20, 600, "#6b1d2a", align="right")
    p.text("տոնիրի կրակը չի հանգչում", 60, 980, 674, 28, "Noto Sans Armenian", 13, 400, "#6b1d2a",
           align="center")
    return pack({
        "g": 2211, "category": "menu", "stem": "yerevan-tonir-table-menu",
        "name": "Yerevan Tonir Table Menu",
        "tags": ["menu", "armenian", "yerevan", "tonir", "food", "wine", "lavash", "heritage"],
        "palette": pal,
        "description": "A Yerevan tonir menu: Armenian serif masthead, six fire-oven dishes, burgundy prices on stone paper.",
        "zh_name": "埃里温土炉餐桌菜单",
        "zh_tags": ["菜单", "亚美尼亚文", "埃里温", "土炉", "美食", "葡萄酒"],
        "zh_desc": "埃里温土炉菜单：亚美尼亚衬线店招、六道火炉菜、酒红价格。",
        "fr_name": "Menu tonir d'Erevan",
        "fr_tags": ["menu", "arménien", "erevan", "tonir", "cuisine", "vin"],
        "fr_desc": "Menu de four tonir : enseigne serif arménienne, six plats, prix bordeaux.",
    }, [p.dump()])


def t_islay():
    W, H = DIMS["brochure"]
    pal = ["#1a2230", "#c9a36a", "#e8d5b0", "#4a5c6e", "#8c3b2a"]
    # outside
    o = Page(W, H, "#1a2230", "p1")
    col = W / 3
    o.shape("rect", col * 2, 0, col, H, lin("#243044", "#1a2230", 180))
    o.text("ISLAY", col * 2 + 30, 80, col - 60, 30, "Oswald", 14, 500, "#c9a36a",
           align="center", letterSpacing=0.36)
    o.text("Peat\nCoast", col * 2 + 24, 130, col - 48, 160, "Fraunces", 36, 600, "#e8d5b0",
           align="center", lineHeight=1.02)
    o.image(col * 2 + 30, 330, col - 60, 280, radius=4, filters={"saturate": 70, "contrast": 114})
    o.text("three distillery walks  ·  2026", col * 2 + 24, 640, col - 48, 50, "Figtree", 13, 400, "#c9a36a",
           align="center")
    o.text("fold here", 40, 40, col - 80, 24, "Figtree", 11, 400, "#4a5c6e", letterSpacing=0.16)
    o.text("Map on the reverse. Bring wool.", 40, 200, col - 80, 80, "Figtree", 16, 400, "#e8d5b0", lineHeight=1.4)
    o.shape("rect", col, 0, col, H, "#243044")
    o.text("Port Ellen\nBowmore\nBruichladdich", col + 30, 220, col - 60, 200, "Fraunces", 22, 500, "#e8d5b0",
           lineHeight=1.6)
    o.text("ferry from Kennacraig", col + 30, 560, col - 60, 40, "Figtree", 13, 400, "#c9a36a")
    pages = [o.dump()]
    inn = Page(W, H, "#e8d5b0", "p2")
    for i, (t, d) in enumerate([
        ("Port Ellen", "Malting floors, sea wind, two hours on foot."),
        ("Bowmore", "Round church, noon dram, peat reek."),
        ("Laddie", "Colourful stills, barley field behind."),
    ]):
        x = 24 + i * (W / 3)
        inn.shape("rect", x, 24, W / 3 - 36, H - 48, "#f4efe6")
        inn.text(f"0{i+1}", x + 20, 50, 200, 28, "Oswald", 14, 500, "#8c3b2a", letterSpacing=0.16)
        inn.text(t, x + 20, 90, W / 3 - 76, 50, "Fraunces", 24, 600, "#1a2230")
        inn.text(d, x + 20, 160, W / 3 - 76, 100, "Figtree", 14, 400, "#4a5c6e", lineHeight=1.4)
        inn.image(x + 20, 300, W / 3 - 76, 360, radius=4, filters={"saturate": 75, "contrast": 110})
    pages.append(inn.dump())
    return pack({
        "g": 2212, "category": "brochure", "stem": "islay-peat-coast-trail",
        "name": "Islay Peat Coast Brochure",
        "tags": ["brochure", "english", "islay", "whisky", "travel", "scotland", "peat", "trifold"],
        "palette": pal,
        "description": "A trifold Islay whisky-coast brochure: slate outside, three inner walks with photos and peat-gold type.",
        "zh_name": "艾雷岛泥煤海岸折页",
        "zh_tags": ["宣传册", "英文", "艾雷岛", "威士忌", "旅行", "苏格兰"],
        "zh_desc": "三折艾雷岛威士忌海岸折页：石板外页、内页三条步行线与泥煤金标题。",
        "fr_name": "Brochure côte de tourbe d'Islay",
        "fr_tags": ["brochure", "anglais", "islay", "whisky", "voyage", "écosse"],
        "fr_desc": "Dépliant trois volets : extérieur ardoise, trois marches intérieures.",
    }, pages)


def t_fes():
    W, H = DIMS["brochure"]
    pal = ["#2f5a54", "#c4a574", "#f3ebe0", "#8c3b2a", "#1a120e"]
    o = Page(W, H, "#2f5a54", "p1")
    col = W / 3
    o.shape("scalloped-edge", col * 2, 0, col, 80, "#c4a574", opacity=0.5)
    o.text("فاس", col * 2 + 24, 120, col - 48, 50, "Reem Kufi", 28, 600, "#c4a574", align="center")
    o.text("رياض\nالحمام", col * 2 + 20, 180, col - 40, 140, "Amiri", 32, 700, "#f3ebe0",
           align="center", lineHeight=1.15)
    o.image(col * 2 + 28, 360, col - 56, 300, radius=8, filters={"saturate": 80, "contrast": 108})
    o.text("week-end hammam", col * 2 + 24, 690, col - 48, 30, "Figtree", 12, 500, "#c4a574",
           align="center", letterSpacing=0.08)
    o.shape("rect", 0, 0, col * 2, H, "#1a120e")
    o.text("Riad Nur", 40, 80, col * 2 - 80, 40, "Cinzel", 18, 600, "#c4a574", letterSpacing=0.28)
    o.text("Steam, lime, and a quiet courtyard in the medina.", 40, 140, col * 2 - 80, 70, "Figtree", 16, 400, "#f3ebe0", lineHeight=1.4)
    o.text("Friday–Sunday  ·  Fès el-Bali", 40, 240, col * 2 - 80, 30, "Figtree", 13, 400, "#c4a574")
    pages = [o.dump()]
    inn = Page(W, H, "#f3ebe0", "p2")
    for i, (ar, fr, d) in enumerate([
        ("حمام", "Hammam", "Black soap, warm marble, 90 minutes."),
        ("شاي", "Tea court", "Mint, orange blossom, shade."),
        ("غرفة", "Room", "Six suites, lime plaster, no TV."),
    ]):
        x = 24 + i * (W / 3)
        inn.text(ar, x + 20, 50, W / 3 - 60, 40, "Amiri", 22, 700, "#8c3b2a", align="right")
        inn.text(fr, x + 20, 100, W / 3 - 60, 36, "Cinzel", 16, 600, "#2f5a54", letterSpacing=0.12)
        inn.text(d, x + 20, 160, W / 3 - 60, 80, "Figtree", 14, 400, "#1a120e", lineHeight=1.4)
        inn.image(x + 20, 280, W / 3 - 60, 420, radius=6, filters={"saturate": 75, "contrast": 108})
    pages.append(inn.dump())
    return pack({
        "g": 2213, "category": "brochure", "stem": "fes-riad-hammam-weekend",
        "name": "Fes Riad Hammam Brochure",
        "tags": ["brochure", "arabic", "fes", "hammam", "riad", "wellness", "morocco", "trifold"],
        "palette": pal,
        "description": "A Fes riad-hammam trifold: scalloped gold on cedar, Arabic cover, three inner rooms with photos.",
        "zh_name": "非斯庭院浴场折页",
        "zh_tags": ["宣传册", "阿拉伯文", "非斯", "哈玛姆", "庭院", "疗愈", "摩洛哥"],
        "zh_desc": "非斯庭院浴场三折页：雪松底金边、阿拉伯文封面、内页三间房。",
        "fr_name": "Brochure hammam de Fès",
        "fr_tags": ["brochure", "arabe", "fès", "hammam", "riad", "bien-être", "maroc"],
        "fr_desc": "Dépliant : or festonné, couverture arabe, trois chambres intérieures.",
    }, pages)


def t_tet():
    W, H = DIMS["card"]
    pal = ["#8c1d1d", "#f2c14e", "#f7f0e6", "#1a120e", "#2f5a54"]
    p = Page(W, H, "#8c1d1d")
    p.shape("frame-border", 36, 36, W - 72, H - 72, "transparent", stroke="#f2c14e", strokeWidth=3)
    p.shape("frame-border", 52, 52, W - 104, H - 104, "transparent", stroke="#f7f0e6", strokeWidth=1, opacity=0.4)
    p.shape("flower-8", 120, 80, 80, 80, "#f2c14e", opacity=0.9)
    p.shape("flower-8", 1200, 80, 80, 80, "#f2c14e", opacity=0.9)
    p.text("TẾT 2026", 200, 90, 1000, 36, "Oswald", 16, 500, "#f2c14e",
           align="center", letterSpacing=0.4)
    p.text("Lì xì\nấm no", 160, 180, 1080, 280, "Playfair Display", 72, 700, "#f7f0e6",
           align="center", lineHeight=0.98)
    p.image(460, 500, 480, 280, radius=8, filters={"saturate": 90, "contrast": 108})
    p.text("gia đình họp mặt  ·  Sài Gòn", 160, 820, 1080, 40, "Figtree", 18, 400, "#f2c14e",
           align="center", letterSpacing=0.08)
    p.text("chúc một năm mới an khang", 160, 880, 1080, 36, "Figtree", 16, 400, "#f7f0e6",
           align="center", opacity=0.85)
    p.shape("flower-8", 120, 840, 64, 64, "#f2c14e", opacity=0.7)
    p.shape("flower-8", 1216, 840, 64, 64, "#f2c14e", opacity=0.7)
    p.shape("sparkle", 680, 70, 24, 24, "#f7f0e6", opacity=0.6)
    return pack({
        "g": 2214, "category": "card", "stem": "saigon-tet-li-xi-envelope",
        "name": "Saigon Tết Lì Xì Card",
        "tags": ["card", "vietnamese", "tet", "saigon", "festival", "red", "gold", "new-year"],
        "palette": pal,
        "description": "A Sài Gòn Tết greeting card: lacquer red, gold peonies, Playfair Vietnamese wish and a family photo frame.",
        "zh_name": "西贡春节利是卡",
        "zh_tags": ["卡片", "越南文", "春节", "西贡", "节日", "红金"],
        "zh_desc": "西贡春节贺卡：漆红底、金色牡丹、Playfair 越南文祝福与家庭照片框。",
        "fr_name": "Carte lì xì de Tết",
        "fr_tags": ["carte", "vietnamien", "têt", "saigon", "fête", "rouge", "or"],
        "fr_desc": "Carte de Tết : rouge laque, pivoines or, vœu vietnamien Playfair.",
    }, [p.dump()])


def t_pet():
    W, H = DIMS["card"]
    pal = ["#efe7d8", "#2f2a26", "#b85c38", "#7a8a78", "#4a5c6e"]
    p = Page(W, H, "#efe7d8")
    p.shape("rect", 0, 0, 520, H, "#2f2a26")
    p.image(40, 80, 440, 560, radius=12, filters={"saturate": 80, "contrast": 110})
    p.shape("heart", 40, 80, 48, 44, "#b85c38", opacity=0.9)
    p.text("ALFAMA", 600, 80, 720, 30, "Oswald", 14, 500, "#b85c38", letterSpacing=0.32)
    p.text("Retrato\ndo cão", 600, 130, 720, 200, "Fraunces", 56, 600, "#2f2a26", lineHeight=0.98)
    p.text("Estúdio de retrato animal em Lisboa. Luz de janela, sem flash.", 600, 360, 700, 80, "Figtree", 18, 400, "#4a5c6e", lineHeight=1.4)
    p.text("sábados  ·  Rua dos Remédios 14", 600, 480, 700, 36, "Figtree", 16, 500, "#7a8a78")
    p.shape("pill", 600, 560, 280, 48, "#b85c38")
    p.text("marcar hora", 600, 572, 280, 28, "Figtree", 14, 600, "#efe7d8", align="center")
    p.text("alfamaccao.pt", 600, 840, 700, 30, "Figtree", 14, 400, "#4a5c6e", letterSpacing=0.12)
    return pack({
        "g": 2215, "category": "card", "stem": "alfama-cao-retrato-estudio",
        "name": "Alfama Dog Portrait Card",
        "tags": ["card", "portuguese", "lisbon", "pets", "portrait", "dog", "studio", "warm"],
        "palette": pal,
        "description": "A Lisbon pet-portrait card: charcoal photo column, Fraunces Portuguese title, terracotta booking pill.",
        "zh_name": "阿尔法玛宠物肖像卡",
        "zh_tags": ["卡片", "葡萄牙文", "里斯本", "宠物", "肖像", "狗", "工作室"],
        "zh_desc": "里斯本宠物肖像卡：木炭照片栏、Fraunces 葡文标题、陶土预约胶囊。",
        "fr_name": "Carte portrait canin d'Alfama",
        "fr_tags": ["carte", "portugais", "lisbonne", "animaux", "portrait", "chien"],
        "fr_desc": "Carte de studio : colonne photo, titre Fraunces, pilule terracotta.",
    }, [p.dump()])


def t_csa():
    W, H = DIMS["newsletter"]
    pal = ["#f4f7ef", "#1f3d2b", "#c45c26", "#e8d5b0", "#2f5a54"]
    p = Page(W, H, "#f4f7ef")
    p.shape("rect", 0, 0, W, 160, "#1f3d2b")
    p.text("ROOF  ·  ISSUE 14", 40, 30, 736, 24, "Oswald", 12, 500, "#e8d5b0", letterSpacing=0.28)
    p.text("Brooklyn CSA", 40, 64, 736, 50, "Fraunces", 32, 600, "#f4f7ef")
    p.text("week of 8 june  ·  tomatoes first", 40, 118, 736, 24, "Figtree", 13, 400, "#e8d5b0")
    p.image(40, 180, 736, 280, radius=6, filters={"saturate": 90, "contrast": 108})
    p.text("In the crate", 40, 490, 736, 36, "Fraunces", 22, 600, "#1f3d2b")
    for i, (n, d) in enumerate([
        ("Tomatoes", "first blush from the 12th floor"),
        ("Basil", "cut in the morning, stems in water"),
        ("Cucumber", "small, for the pickle jar"),
        ("Eggs", "from the Greenpoint coop, 6"),
    ]):
        y = 540 + i * 70
        p.shape("rect", 40, y, 8, 44, "#c45c26")
        p.text(n, 64, y, 280, 24, "Figtree", 16, 600, "#1f3d2b")
        p.text(d, 64, y + 24, 680, 24, "Figtree", 13, 400, "#2f5a54")
    p.shape("rounded-rect", 40, 840, 736, 160, "#1f3d2b")
    p.text("Pickup  ·  Sat 9–12  ·  roof hatch B", 60, 870, 700, 30, "Figtree", 16, 500, "#e8d5b0")
    p.text("If rain: lobby of 88 N 6th. Bring a tote.", 60, 910, 700, 30, "Figtree", 14, 400, "#f4f7ef")
    p.text("unsubscribe at roofcsa.nyc/leave", 40, 1020, 736, 20, "Figtree", 11, 400, "#2f5a54", align="center")
    return pack({
        "g": 2216, "category": "newsletter", "stem": "brooklyn-rooftop-csa-issue14",
        "name": "Brooklyn Rooftop CSA Letter",
        "tags": ["newsletter", "english", "brooklyn", "csa", "farm", "food", "community", "green"],
        "palette": pal,
        "description": "A Brooklyn rooftop-CSA letter: moss header, crate photo, four produce rows and a dark pickup box.",
        "zh_name": "布鲁克林屋顶 CSA 简报",
        "zh_tags": ["简报", "英文", "布鲁克林", "社区农业", "食物", "屋顶"],
        "zh_desc": "布鲁克林屋顶 CSA 简报：苔绿页眉、菜箱照片、四行出货与深色取货盒。",
        "fr_name": "Lettre CSA du toit de Brooklyn",
        "fr_tags": ["newsletter", "anglais", "brooklyn", "csa", "ferme", "alimentation"],
        "fr_desc": "Lettre de CSA : en-tête mousse, photo de caisse, quatre lignes de récolte.",
    }, [p.dump()])


def t_kente():
    W, H = DIMS["website"]
    pal = ["#1a120e", "#d45b2a", "#f2c14e", "#2f6b4f", "#efe7d8"]
    p = Page(W, H, "#1a120e")
    # nav
    p.text("LOOM HOUSE", 48, 28, 280, 28, "Oswald", 14, 500, "#f2c14e", letterSpacing=0.2)
    p.text("Cloth   Atelier   Visit", 860, 28, 520, 28, "Figtree", 14, 400, "#efe7d8", align="right")
    p.shape("rect", 0, 72, W, 2, "#d45b2a", opacity=0.6)
    p.text("Kente\nfrom the loom", 48, 120, 700, 180, "Fraunces", 56, 600, "#efe7d8", lineHeight=0.98)
    p.text("Handwoven strips in Accra. Gold, forest, and a slow shuttle.", 48, 330, 620, 60, "Figtree", 18, 400, "#f2c14e", lineHeight=1.4)
    p.shape("pill", 48, 420, 200, 48, "#d45b2a")
    p.text("Book a visit", 48, 432, 200, 28, "Figtree", 14, 600, "#efe7d8", align="center")
    p.image(800, 110, 580, 420, radius=8, filters={"saturate": 108, "contrast": 110})
    # three tiles
    for i, (t, d) in enumerate([
        ("Gold weft", "Ceremonial wraps, 12-strip."),
        ("Forest warp", "Daily cloth, indigo edge."),
        ("Studio hours", "Tue–Sat, 10–16, Osu."),
    ]):
        x = 48 + i * 460
        p.shape("rounded-rect", x, 580, 430, 280, "#241814")
        p.shape("rect", x, 580, 430, 8, "#f2c14e" if i == 0 else "#2f6b4f" if i == 1 else "#d45b2a")
        p.text(t, x + 24, 620, 380, 40, "Fraunces", 22, 600, "#efe7d8")
        p.text(d, x + 24, 680, 380, 60, "Figtree", 16, 400, "#f2c14e", lineHeight=1.4)
    p.text("Loom House  ·  Accra  ·  loomhouse.gh", 48, 960, 1344, 28, "Figtree", 13, 400, "#2f6b4f",
           letterSpacing=0.08)
    return pack({
        "g": 2217, "category": "website", "stem": "accra-kente-loom-house",
        "name": "Accra Kente Loom House",
        "tags": ["website", "english", "accra", "kente", "fashion", "ghana", "craft", "gold", "landing"],
        "palette": pal,
        "description": "An Accra kente atelier landing: espresso field, gold weft photo, three cloth tiles and a visit pill.",
        "zh_name": "阿克拉肯特织坊网页",
        "zh_tags": ["网页", "英文", "阿克拉", "肯特布", "时尚", "加纳", "手作"],
        "zh_desc": "阿克拉肯特织坊首页：咖啡底、金纬照片、三张布料磁贴与预约胶囊。",
        "fr_name": "Maison du kente à Accra",
        "fr_tags": ["site", "anglais", "accra", "kente", "mode", "ghana", "artisanat"],
        "fr_desc": "Landing d'atelier : champ espresso, photo de trame or, trois tuiles de tissu.",
    }, [p.dump()])


def t_annapurna():
    W, H = DIMS["photo-collage"]
    pal = ["#efe7d8", "#2f4a6e", "#8c3b2a", "#c4a07a", "#1f1a16"]
    p = Page(W, H, "#efe7d8")
    p.text("ANNAPURNA  ·  TEAHOUSE", 60, 36, 960, 28, "Oswald", 13, 500, "#8c3b2a",
           align="center", letterSpacing=0.28)
    frames = [
        (40, 80, 640, 420),
        (700, 80, 340, 200),
        (700, 300, 340, 200),
        (40, 520, 330, 420),
        (390, 520, 330, 420),
        (740, 520, 300, 420),
    ]
    for i, (x, y, w, h) in enumerate(frames):
        p.image(x, y, w, h, radius=6, filters={"saturate": 82, "contrast": 110, "sepia": 4})
        p.shape("frame-border", x, y, w, h, "transparent", stroke="#2f4a6e", strokeWidth=1, opacity=0.35)
    p.text("Ghorepani to Poon Hill  ·  2026", 40, 970, 1000, 28, "Figtree", 14, 400, "#2f4a6e",
           align="center", letterSpacing=0.08)
    return pack({
        "g": 2218, "category": "photo-collage", "stem": "annapurna-teahouse-trek-album",
        "name": "Annapurna Teahouse Album",
        "tags": ["photo-collage", "english", "nepal", "annapurna", "trek", "travel", "mountains", "album"],
        "palette": pal,
        "description": "An Annapurna teahouse collage: six window-light frames on bone paper, navy keylines, a quiet trail caption.",
        "zh_name": "安娜普尔纳茶屋相册",
        "zh_tags": ["照片拼贴", "英文", "尼泊尔", "安娜普尔纳", "徒步", "旅行"],
        "zh_desc": "安娜普尔纳茶屋拼贴：骨色纸上六扇窗格照片、海军蓝细框。",
        "fr_name": "Album teahouse de l'Annapurna",
        "fr_tags": ["pêle-mêle", "anglais", "népal", "annapurna", "trek", "voyage"],
        "fr_desc": "Collage de trek : six cadres, papier os, filets marine.",
    }, [p.dump()])


def t_cleanup():
    W, H = DIMS["announcement"]
    pal = ["#e8f0ea", "#1f3d2b", "#2f5a54", "#c45c26", "#f4f7ef"]
    p = Page(W, H, "#e8f0ea")
    p.shape("rect", 0, 0, W, 16, "#1f3d2b")
    p.shape("leaf", 80, 60, 50, 70, "#2f5a54", rotation=-20)
    p.shape("leaf", 120, 80, 40, 56, "#1f3d2b", rotation=16)
    p.text("西湖  ·  公益", 80, 160, 920, 36, "Noto Sans SC", 16, 500, "#c45c26", letterSpacing=0.24)
    p.text("湖岸清扫日", 70, 210, 940, 90, "Noto Serif SC", 52, 600, "#1f3d2b")
    p.text("带手套来。落叶、瓶盖、被风吹来的塑料。", 80, 320, 920, 50, "Noto Sans SC", 18, 400, "#2f5a54")
    p.image(80, 400, 920, 520, radius=12, filters={"saturate": 80, "contrast": 108})
    p.shape("rounded-rect", 80, 960, 920, 220, "#1f3d2b")
    p.text("4 月 12 日  周日  8:00", 110, 990, 860, 40, "Noto Sans SC", 22, 500, "#f4f7ef")
    p.text("断桥西  ·  自备手套  ·  结束后有热茶", 110, 1040, 860, 36, "Noto Sans SC", 16, 400, "#e8f0ea")
    p.text("杭州西湖志愿者社  ·  无需报名", 110, 1090, 860, 30, "Noto Sans SC", 14, 400, "#c45c26")
    p.text("雨天顺延一周", 80, 1220, 920, 30, "Noto Sans SC", 14, 400, "#2f5a54", align="center")
    return pack({
        "g": 2219, "category": "announcement", "stem": "hangzhou-xihu-shore-cleanup",
        "name": "West Lake Shore Cleanup",
        "tags": ["announcement", "simplified-chinese", "hangzhou", "west-lake", "volunteer", "ngo", "green", "community"],
        "palette": pal,
        "description": "A Hangzhou West Lake cleanup notice: moss paper, Song title, lakeshore photo and a dark schedule card.",
        "zh_name": "西湖湖岸清扫日",
        "zh_tags": ["公告", "简体中文", "杭州", "西湖", "志愿", "公益", "社区"],
        "zh_desc": "杭州西湖清扫公告：苔绿纸、宋体标题、湖岸照片与深色日程卡。",
        "fr_name": "Nettoyage des rives du lac de l'Ouest",
        "fr_tags": ["annonce", "chinois", "hangzhou", "lac de l'ouest", "bénévolat", "communauté"],
        "fr_desc": "Annonce de nettoyage : papier mousse, titre Song, photo de rive, carte d'horaire.",
    }, [p.dump()])


def t_shiraz():
    W, H = DIMS["quote"]
    pal = ["#1a2e2a", "#c4a574", "#f3ebe0", "#6b1d2a", "#2a2418"]
    p = Page(W, H, lin("#142622", "#1c3832", 135))
    p.shape("frame-border", 48, 48, 984, 984, "transparent", stroke="#c4a574", strokeWidth=2)
    p.shape("flower-8", 490, 80, 100, 100, "#c4a574", opacity=0.35)
    p.shape("quote-mark", 120, 220, 80, 70, "#6b1d2a", opacity=0.7)
    p.text("شب که باغ\nبیدار است", 120, 320, 840, 220, "Amiri", 52, 700, "#f3ebe0",
           align="center", lineHeight=1.25)
    p.text("دل به نور آرام می‌گیرد", 140, 560, 800, 60, "Noto Naskh Arabic", 24, 400, "#c4a574",
           align="center")
    p.line(390, 660, 300, "#c4a574", strokeWidth=1)
    p.text("باغ نو  ·  شیراز", 140, 700, 800, 40, "Cairo", 16, 500, "#f3ebe0",
           align="center", letterSpacing=0.12)
    p.text("a garden line, newly written", 140, 900, 800, 30, "Figtree", 13, 400, "#c4a574",
           align="center", letterSpacing=0.14, opacity=0.7)
    p.shape("leaf", 80, 860, 40, 56, "#c4a574", rotation=-30, opacity=0.45)
    p.shape("leaf", 960, 860, 40, 56, "#c4a574", rotation=30, opacity=0.45)
    p.shape("crescent", 820, 200, 70, 70, "#c4a574", opacity=0.25, rotation=40)
    p.shape("circle", 120, 960, 12, 12, "#6b1d2a", opacity=0.6)
    p.shape("circle", 948, 960, 12, 12, "#6b1d2a", opacity=0.6)
    return pack({
        "g": 2220, "category": "quote", "stem": "shiraz-garden-night-verse",
        "name": "Shiraz Garden Night Verse",
        "tags": ["quote", "persian", "shiraz", "poetry", "garden", "gold", "literature", "night"],
        "palette": pal,
        "description": "A Shiraz garden verse square: cedar night, brass frame, Amiri couplet and a small nightingale-gold bloom.",
        "zh_name": "设拉子夜花园诗句",
        "zh_tags": ["语录", "波斯文", "设拉子", "诗歌", "花园", "金色", "文学"],
        "zh_desc": "设拉子花园诗句方图：雪松夜色、铜框、Amiri 对句与一朵夜莺金花。",
        "fr_name": "Vers de jardin à Chiraz",
        "fr_tags": ["citation", "persan", "chiraz", "poésie", "jardin", "or", "littérature"],
        "fr_desc": "Carré de vers : nuit cèdre, cadre laiton, distique Amiri.",
    }, [p.dump()])


def t_wagashi():
    W, H = DIMS["email"]
    pal = ["#f7f1ea", "#6b3a3a", "#c4a07a", "#2b211c", "#7a8a78"]
    p = Page(W, H, "#f7f1ea")
    p.shape("rect", 0, 0, W, 8, "#6b3a3a")
    p.text("金沢  ·  月次", 30, 28, 540, 24, "Noto Sans JP", 12, 500, "#6b3a3a",
           align="center", letterSpacing=0.28)
    p.text("和菓子の便り", 30, 60, 540, 50, "Shippori Mincho", 28, 600, "#2b211c", align="center")
    p.image(30, 130, 540, 280, radius=6, filters={"saturate": 78, "contrast": 108})
    p.text("三月は桜餅", 30, 430, 540, 36, "Shippori Mincho", 20, 600, "#6b3a3a", align="center")
    p.text("塩漬け桜の葉を、今年は加賀の農家から。店頭は土曜朝十時。", 50, 480, 500, 70, "Noto Sans JP", 14, 400, "#2b211c",
           align="center", lineHeight=1.5)
    p.shape("rounded-rect", 40, 580, 520, 160, "#efe6da")
    p.text("3.14  土  10:00", 60, 600, 480, 28, "Noto Sans JP", 16, 500, "#6b3a3a", align="center")
    p.text("片町  ·  一箱六個  ·  予約可", 60, 640, 480, 28, "Noto Sans JP", 14, 400, "#2b211c", align="center")
    p.text("wagashi-tsukinami.jp", 60, 680, 480, 24, "Noto Sans JP", 12, 400, "#7a8a78", align="center")
    p.line(200, 780, 200, "#c4a07a", strokeWidth=1)
    p.text("配信停止はフッターから", 30, 820, 540, 24, "Noto Sans JP", 11, 400, "#7a8a78",
           align="center")
    p.shape("leaf", 270, 900, 28, 40, "#7a8a78", rotation=20, opacity=0.7)
    p.text("© 月次  金沢", 30, 1020, 540, 22, "Noto Sans JP", 11, 400, "#c4a07a", align="center")
    return pack({
        "g": 2221, "category": "email", "stem": "kanazawa-wagashi-tsukinami",
        "name": "Kanazawa Wagashi Monthly",
        "tags": ["email", "japanese", "kanazawa", "wagashi", "sweets", "seasonal", "food", "paper"],
        "palette": pal,
        "description": "A Kanazawa wagashi email: paper field, Shippori title, sakura-mochi photo and a small reservation card.",
        "zh_name": "金泽和菓子月信",
        "zh_tags": ["电子邮件", "日文", "金泽", "和菓子", "时令", "甜点"],
        "zh_desc": "金泽和菓子邮件：纸色底、明朝标题、樱饼照片与小型预约卡。",
        "fr_name": "Lettre wagashi de Kanazawa",
        "fr_tags": ["e-mail", "japonais", "kanazawa", "wagashi", "saison", "sucré"],
        "fr_desc": "E-mail de pâtisserie : papier, titre mincho, photo de sakura-mochi.",
    }, [p.dump()])


BUILDERS = [
    t_matcha, t_hammam, t_hanbok, t_alebrije, t_cricket,
    t_sauna, t_krathong, t_glacier, t_silk,
    t_capoeira, t_eggcoffee, t_olive, t_vinyl,
    t_quinoa, t_riga, t_ceramics, t_shea,
    t_kathputli, t_mbalax, t_templefood, t_surf,
    t_fado, t_jazz, t_nightmarket,
    t_lucha, t_rainjazz, t_cairobooks,
    t_liguria, t_ayurveda, t_selecao,
    t_ceramista, t_ikebana,
    t_alpenmilch, t_tavla,
    t_kenafeh, t_goldsmith,
    t_naxos, t_baekil,
    t_thai_menu, t_yerevan,
    t_islay, t_fes,
    t_tet, t_pet,
    t_csa, t_kente, t_annapurna, t_cleanup, t_shiraz, t_wagashi,
]


def main():
    assert len(BUILDERS) == 50, len(BUILDERS)
    OUT.mkdir(parents=True, exist_ok=True)
    for fn in BUILDERS:
        save(fn())
    print(f"\n✓ {len(BUILDERS)} templates written")


if __name__ == "__main__":
    main()





