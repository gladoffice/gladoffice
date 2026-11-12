# SPDX-License-Identifier: Apache-2.0
# Writes a minimal BIFF12 .xlsb (MS-XLSB) with one sheet: the same rows as matrix.csv.
import struct, sys, zipfile

def rec(typ, body=b''):
    t = bytes([typ]) if typ < 0x80 else bytes([(typ & 0x7F) | 0x80, typ >> 7])
    n, size = len(body), b''
    while True:
        b = n & 0x7F; n >>= 7
        size += bytes([b | 0x80]) if n else bytes([b])
        if not n: break
    return t + size + body
ws = lambda s: struct.pack('<I', len(s)) + s.encode('utf-16-le')

rows = [['Item', 'Qty', 'Price'], ['Widget', 42, 3.5], ['Gadget, large', 7, 12], ['Ünïcode 中文', 1, 0.25]]
wb = rec(0x83) + rec(0x99, struct.pack('<I', 0) + struct.pack('<I', 0) + struct.pack('<I', 0) + ws('')) + rec(0x8F) \
   + rec(0x9C, struct.pack('<II', 0, 1) + ws('rId1') + ws('Matrix')) + rec(0x90) + rec(0x84)
sh = rec(0x81) + rec(0x94, struct.pack('<IIII', 0, len(rows) - 1, 0, 2)) + rec(0x91)
for r, row in enumerate(rows):
    sh += rec(0x00, struct.pack('<IIHBBI', r, 0, 0x0F0, 0, 0, 0) + b'\x00' * 0)
    for c, v in enumerate(row):
        head = struct.pack('<II', c, 0)
        sh += rec(0x06, head + ws(v)) if isinstance(v, str) else rec(0x05, head + struct.pack('<d', float(v)))
sh += rec(0x92) + rec(0x82)

ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/><Override PartName="/xl/worksheets/sheet1.bin" ContentType="application/vnd.ms-excel.worksheet"/></Types>'
rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.bin"/></Relationships>'
wbrels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.bin"/></Relationships>'
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', ct); z.writestr('_rels/.rels', rels)
    z.writestr('xl/workbook.bin', wb); z.writestr('xl/_rels/workbook.bin.rels', wbrels)
    z.writestr('xl/worksheets/sheet1.bin', sh)
print('ok')
