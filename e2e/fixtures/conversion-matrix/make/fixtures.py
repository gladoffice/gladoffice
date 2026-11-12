# SPDX-License-Identifier: Apache-2.0
# Generates the small synthetic fixtures for the CLI conversion matrix (stdlib only).
import io, json, os, struct, sys, tarfile, gzip, zipfile, zlib

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
p = lambda n: os.path.join(out, n)

def png(w, h):
    rows = b''
    for y in range(h):
        rows += b'\x00' + b''.join((bytes([200, 30, 40]) if x < w // 2 else bytes([30, 60, 200])) for x in range(w))
    def chunk(t, d):
        c = t + d
        return struct.pack('>I', len(d)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')

pic = png(40, 30)
open(p('pic.png'), 'wb').write(pic)

open(p('matrix.md'), 'w').write("""# Conversion Matrix

A paragraph with **bold** and *italic* text.

## Second Heading

| Item | Qty |
| ---- | --- |
| Widget | 42 |
| Gadget | 7 |

![A picture](pic.png)

- first bullet
- second bullet

```python
print("hello")
```
""")

open(p('matrix.html'), 'w').write("""<!doctype html><html><head><meta charset="utf-8"><title>Conversion Matrix</title></head><body>
<h1>Conversion Matrix</h1>
<p>A paragraph with <b>bold</b> and <i>italic</i> text.</p>
<table border="1"><tr><th>Item</th><th>Qty</th></tr><tr><td>Widget</td><td>42</td></tr><tr><td>Gadget</td><td>7</td></tr></table>
<p><img src="pic.png" width="80" height="60" alt="A picture"></p>
<h2 style="page-break-before: always">Second Page</h2>
<p>Text on the second page.</p>
</body></html>
""")

open(p('matrix.csv'), 'w', newline='').write('Item,Qty,Price\r\nWidget,42,3.5\r\n"Gadget, large",7,12\r\nÜnïcode 中文,1,0.25\r\n')

open(p('matrix.abc'), 'w').write("""X:1
T:Matrix Tune
M:4/4
L:1/8
Q:1/4=100
K:G
"G"G2 B2 d2 B2 | "C"c2 e2 "D"d2 c2 | "G"B2 G2 "D"A2 F2 | "G"G8 |]
""")

# a format-0 MIDI file: tempo, one track of four quarter notes C D E F (480 ticks per quarter)
def vlq(n):
    b = [n & 0x7f]; n >>= 7
    while n: b.insert(0, (n & 0x7f) | 0x80); n >>= 7
    return bytes(b)
ev = b'\x00\xff\x51\x03\x07\xa1\x20'          # 120 bpm
ev += b'\x00\xff\x58\x04\x04\x02\x18\x08'      # 4/4
ev += b'\x00\xff\x03\x0bMatrix Midi'
ev += b'\x00\xc0\x00'                          # piano
for note in (60, 62, 64, 65):
    ev += b'\x00' + bytes([0x90, note, 90]) + vlq(480) + bytes([0x80, note, 0])
ev += b'\x00\xff\x2f\x00'
open(p('matrix.mid'), 'wb').write(b'MThd' + struct.pack('>IHHH', 6, 0, 1, 480) + b'MTrk' + struct.pack('>I', len(ev)) + ev)

# a two-chapter EPUB 3 with a picture
z = zipfile.ZipFile(p('matrix.epub'), 'w')
z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', compress_type=zipfile.ZIP_DEFLATED)
z.writestr('OEBPS/content.opf', '''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:5f0c3f9e-0000-4000-8000-000000000001</dc:identifier><dc:title>Matrix Book</dc:title><dc:language>en</dc:language><dc:creator>GladOffice Tests</dc:creator><meta property="dcterms:modified">2026-11-12T00:00:00Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="pic.png" media-type="image/png"/></manifest>
<spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>''', compress_type=zipfile.ZIP_DEFLATED)
xh = lambda t, body: f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>{t}</title></head><body>{body}</body></html>'
z.writestr('OEBPS/nav.xhtml', xh('Contents', '<nav epub:type="toc"><ol><li><a href="c1.xhtml">Chapter One</a></li><li><a href="c2.xhtml">Chapter Two</a></li></ol></nav>'), compress_type=zipfile.ZIP_DEFLATED)
z.writestr('OEBPS/c1.xhtml', xh('Chapter One', '<h1>Chapter One</h1><p>The first chapter text.</p><p><img src="pic.png" alt="pic"/></p>'), compress_type=zipfile.ZIP_DEFLATED)
z.writestr('OEBPS/c2.xhtml', xh('Chapter Two', '<h1>Chapter Two</h1><p>The second chapter text.</p>'), compress_type=zipfile.ZIP_DEFLATED)
z.writestr('OEBPS/pic.png', pic, compress_type=zipfile.ZIP_DEFLATED)
z.close()

open(p('matrix.ics'), 'w', newline='').write('\r\n'.join([
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GladOffice//Matrix//EN',
  'BEGIN:VEVENT', 'UID:a@matrix', 'DTSTAMP:20261112T090000Z', 'DTSTART:20261120T090000Z', 'DTEND:20261120T100000Z', 'SUMMARY:Matrix Review', 'LOCATION:Room 4', 'DESCRIPTION:Check every route', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:b@matrix', 'DTSTAMP:20261112T090000Z', 'DTSTART;VALUE=DATE:20261201', 'SUMMARY:All-day Planning\\, part 2', 'END:VEVENT',
  'END:VCALENDAR', '']))

open(p('matrix.vcf'), 'w', newline='').write('\r\n'.join([
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Ada Matrix', 'N:Matrix;Ada;;;', 'EMAIL:ada@example.com', 'TEL;TYPE=CELL:+1 555 0100', 'ORG:Example Org', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:4.0', 'FN:Bo Zhang', 'EMAIL:bo@example.org', 'END:VCARD', '']))

nb = {'nbformat': 4, 'nbformat_minor': 5, 'metadata': {'kernelspec': {'name': 'python3', 'display_name': 'Python 3', 'language': 'python'}, 'language_info': {'name': 'python'}},
  'cells': [
    {'cell_type': 'markdown', 'id': 'm1', 'metadata': {}, 'source': ['# Matrix Notebook\n', 'Some *markdown* text.']},
    {'cell_type': 'code', 'id': 'c1', 'metadata': {}, 'execution_count': 1, 'source': ['x = 6 * 7\n', 'print(x)'], 'outputs': [{'output_type': 'stream', 'name': 'stdout', 'text': ['42\n']}]},
    {'cell_type': 'code', 'id': 'c2', 'metadata': {}, 'execution_count': 2, 'source': ['x'], 'outputs': [{'output_type': 'execute_result', 'execution_count': 2, 'metadata': {}, 'data': {'text/plain': ['42'], 'image/png': __import__('base64').b64encode(pic).decode()}}]},
  ]}
open(p('matrix.ipynb'), 'w').write(json.dumps(nb, indent=1))

files = {'readme.txt': b'Matrix archive readme\n', 'docs/a.txt': b'alpha\n', 'docs/pic.png': pic}
def tar(path, mode):
    with tarfile.open(path, mode) as t:
        for name, data in files.items():
            info = tarfile.TarInfo(name); info.size = len(data); info.mtime = 1762905600
            t.addfile(info, io.BytesIO(data))
tar(p('matrix.tar'), 'w')
tar(p('matrix.tgz'), 'w:gz')
with gzip.GzipFile(p('matrix.txt.gz'), 'wb', mtime=1762905600) as g:
    g.write(b'Single gzipped text line\n' * 10)
print('ok')
