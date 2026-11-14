#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Build the two tiny Outfit subsets that draw the word GladOffice like the logo.

The logo's wordmark is Outfit converted to outlines. Fitted against the outline paths
of apps/web/public/gladoffice-logo.svg (2026-11-14), it is Outfit at 78 units with
"Glad" at weight 700 and "Office" at weight 400, letter-spacing -0.022 em, without
kerning or ligatures, on one baseline (docs/spec/shell.md, Brand wordmark).

Input: the hosted Outfit variable font (Latin slice, unchanged Google Fonts file):
packages/fonts/hosted/outfit/6c18d579fd87c377.woff2 (OFL-1.1, no Reserved Font Name).
Output: packages/ui/src/fonts/wordmark-glad.woff2 (G, l, a, d at 700) and
packages/ui/src/fonts/wordmark-office.woff2 (O, f, i, c, e at 400), each a static instance
without layout tables or hinting; the copyright and license URL name records stay.

Usage: python3 tools/build-wordmark-font.py (after `bun run assets:fetch`, which brings the
hosted fonts)
"""

from io import BytesIO
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "packages/fonts/hosted/outfit/6c18d579fd87c377.woff2"
PARTS = (("Glad", 700, "wordmark-glad.woff2"), ("Office", 400, "wordmark-office.woff2"))


def build(text: str, weight: int) -> bytes:
    font = instancer.instantiateVariableFont(TTFont(SOURCE), {"wght": weight})
    options = Options()
    options.flavor = "woff2"
    options.layout_features = []
    options.drop_tables += ["GDEF", "GPOS", "GSUB", "STAT"]
    options.hinting = False
    options.notdef_outline = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 14]
    options.name_languages = [0x409]
    subsetter = Subsetter(options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    font.flavor = "woff2"
    # keep the source's dates, so a rebuild gives the same bytes
    font.recalcTimestamp = False
    out = BytesIO()
    font.save(out)
    return out.getvalue()


for text, weight, name in PARTS:
    data = build(text, weight)
    (ROOT / "packages/ui/src/fonts" / name).write_bytes(data)
    print(f"{name}: {len(data)} bytes")
