# Font fixtures

The NotoSansSC/TC/JP test fonts are small subsets of the regional Noto Sans CJK
programs instantiated at weight 400. They cover the regression test strings. All are
from Noto Sans CJK 2.004, commit `523d033d6cb47f4a80c58a35753646f5c3608a78`
of https://github.com/notofonts/noto-cjk (OFL-1.1).

`RareHan-Test.ttf` is a subset of the renamed Hanazono 2017 HanaMinB program,
covering supplementary ideographs including U+20000 and U+20BB7. Its original
source archive is mirrored by Debian. Full font licenses: `NotoSansCJK-OFL.txt` here and `assets/fonts/Hanazono-LICENSE.txt`.

Unicode aliases have distinct glyph IDs so PDFium preserves original codepoints
(for example U+6587 and the Kangxi radical U+2F42). Rebuild all programs and fixtures
with `python3 scripts/build-cjk-font.py` (fonttools 4.63.0). The script pins source
hashes; update application integrity hashes if shipped programs change.
