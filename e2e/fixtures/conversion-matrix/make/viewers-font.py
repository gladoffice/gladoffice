# SPDX-License-Identifier: Apache-2.0
# A three-glyph CFF font (OTF) drawn here, for the Font viewer (fontTools):
#   python3 make/viewers-font.py viewers/matrix.otf
import sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen

names = ['.notdef', 'A', 'B']
fb = FontBuilder(1000, isTTF=False)
fb.setupGlyphOrder(names)
fb.setupCharacterMap({0x41: 'A', 0x42: 'B'})
glyphs = {}
for name in names:
    pen = T2CharStringPen(600, None)
    pen.moveTo((100, 0)); pen.lineTo((500, 0)); pen.lineTo((300, 700)); pen.closePath()
    glyphs[name] = pen.getCharString()
fb.setupCFF('MatrixSans-Regular', {'FullName': 'Matrix Sans Regular'}, glyphs, {})
fb.setupHorizontalMetrics({n: (600, 100) for n in names})
fb.setupHorizontalHeader(ascent=800, descent=-200)
fb.setupNameTable({'familyName': 'Matrix Sans', 'styleName': 'Regular', 'version': 'Version 1.000'})
fb.setupOS2(sTypoAscender=800, usWinAscent=800, usWinDescent=200)
fb.setupPost()
fb.save(sys.argv[1])
