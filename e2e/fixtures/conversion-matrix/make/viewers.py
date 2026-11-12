# SPDX-License-Identifier: Apache-2.0
# Generates the viewers section's small text-made fixtures (stdlib only):
#   python3 -I make/viewers.py viewers
import base64, json, os, struct, sys, zipfile

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
p = lambda n: os.path.join(out, n)

def write(name, data):
    with open(p(name), 'wb') as f:
        f.write(data)

# a quoted-printable mail with an encoded subject and a text attachment
write('mail.eml', (
    'From: Ada Sender <ada@example.org>\r\nTo: Bo Receiver <bo@example.org>\r\n'
    'Subject: =?UTF-8?B?' + base64.b64encode('Quarterly café report'.encode()).decode() + '?=\r\n'
    'Date: Wed, 11 Nov 2026 10:00:00 +0000\r\nMIME-Version: 1.0\r\n'
    'Content-Type: multipart/mixed; boundary="BOUND"\r\n\r\n--BOUND\r\n'
    'Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n'
    'Hello Bo,=0D=0AThe numbers are in: revenue rose 12 percent.=0D=0A\r\n--BOUND\r\n'
    'Content-Type: text/plain; name="notes.txt"\r\nContent-Disposition: attachment; filename="notes.txt"\r\n'
    'Content-Transfer-Encoding: base64\r\n\r\n' + base64.b64encode(b'Attachment body line\n').decode() + '\r\n--BOUND--\r\n'
).encode())

# a unit cube of 12 triangles as OBJ, a self-contained glTF (buffer as data:) and GLB
V = [(0,0,0),(1,0,0),(1,1,0),(0,1,0),(0,0,1),(1,0,1),(1,1,1),(0,1,1)]
T = [(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
write('cube.obj', ('# cube\no Cube\n' + ''.join('v %g %g %g\n' % v for v in V)
                   + ''.join('f %d %d %d\n' % (a + 1, b + 1, c + 1) for a, b, c in T)).encode())
pos = b''.join(struct.pack('<3f', *v) for v in V)
idx = b''.join(struct.pack('<3H', *t) for t in T)
buf = pos + idx
gl = {'asset': {'version': '2.0', 'generator': 'gladoffice-matrix'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
      'nodes': [{'mesh': 0, 'name': 'Cube'}],
      'meshes': [{'name': 'Cube', 'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1}]}],
      'buffers': [{'byteLength': len(buf)}],
      'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(pos), 'target': 34962},
                      {'buffer': 0, 'byteOffset': len(pos), 'byteLength': len(idx), 'target': 34963}],
      'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 8, 'type': 'VEC3', 'min': [0,0,0], 'max': [1,1,1]},
                    {'bufferView': 1, 'componentType': 5123, 'count': 36, 'type': 'SCALAR'}]}
inline = json.loads(json.dumps(gl))
inline['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(buf).decode()
write('cube.gltf', json.dumps(inline).encode())
j = json.dumps(gl).encode(); j += b' ' * ((4 - len(j) % 4) % 4)
b = buf + b'\0' * ((4 - len(buf) % 4) % 4)
write('cube.glb', struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(b)) + struct.pack('<II', len(j), 0x4E4F534A) + j
      + struct.pack('<II', len(b), 0x004E4942) + b)

# an FB2 book zipped as FBZ
fb2 = '''<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><genre>prose</genre><author><first-name>Ada</first-name><last-name>Writer</last-name></author><book-title>A Matrix Tale</book-title><lang>en</lang></title-info>
<document-info><id>matrix-tale-1</id><version>1.0</version></document-info></description>
<body><section><title><p>Chapter One</p></title><p>It began on a quiet morning in the matrix.</p></section>
<section><title><p>Chapter Two</p></title><p>The second chapter ends the tale.</p></section></body></FictionBook>'''
with zipfile.ZipFile(p('tale.fbz'), 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('tale.fb2', fb2)

# a comic of three pages (made after photo.png and photo.jpg, see viewers.sh)
with zipfile.ZipFile(p('comic.cbz'), 'w') as z:
    z.writestr('page1.png', open(p('photo.png'), 'rb').read())
    z.writestr('page2.jpg', open(p('photo.jpg'), 'rb').read())
    z.writestr('page10.png', open(p('photo.png'), 'rb').read())

# short texts in legacy encodings, with Windows line endings
write('gbk.txt', '城市和人口：东京有三千七百万人。\r\n第二行文字。\r\n'.encode('gb18030'))
write('sjis.txt', '東京の人口は約千四百万人です。\r\n二行目です。\r\n'.encode('shift_jis'))
write('euckr.txt', '서울의 인구는 약 천만 명입니다.\r\n둘째 줄입니다.\r\n'.encode('euc-kr'))
write('utf16.txt', '﻿UTF-16 text: Grüße, 你好\r\nline two\r\n'.encode('utf-16-le'))

# a drawing for Open with Image
write('drawing.svg', b'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60" viewBox="0 0 80 60">'
      b'<rect width="80" height="60" fill="#3366cc"/><circle cx="40" cy="30" r="20" fill="#ffcc00"/></svg>\n')
