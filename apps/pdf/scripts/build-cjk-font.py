# SPDX-License-Identifier: Apache-2.0
"""Rebuild the regular CJK font: python -m pip install fonttools==4.63.0."""
import argparse
import gzip
import tarfile
import hashlib
import io
from copy import deepcopy
from pathlib import Path
from urllib.request import urlopen

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
NOTO_COMMIT = '523d033d6cb47f4a80c58a35753646f5c3608a78'
SOURCE_HASHES = {
    'SC': 'd68bafcb48a2707749396aa12bbbd833cb70401f3a9a689fd2902c7e0d295964',
    'JP': 'f4b373b226668ee33a6e54b02823dcd2d1209f17159f777421ae8c2275160369',
    'TC': 'ac091cc8cd19e848202afc8fe6d3809b4526c8fdbdb4be82da20c4f785949591',
}
HANAZONO_URL = 'https://deb.debian.org/debian/pool/main/f/fonts-hanazono/fonts-hanazono_20170904.orig.tar.bz2'
HANAZONO_SHA = 'b1a342c74d07c54b27d861c826f33014192bcccfa675c68f7eb926d316dbe020'
FIXTURE_TEXT = ''.join(map(chr, range(32, 127))) + '你好世界中文测试日本語こんにちはカタカナ繁體编辑狗。⽂直骨令返漢'

def download(url, sha):
    data = urlopen(url, timeout=120).read()
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError('Font source checksum mismatch')
    return data


def unique_unicode_glyphs(font):
    # PDFium builds a glyph-ID -> Unicode map when embedding TrueType fonts.
    # Noto shares glyphs between unified ideographs and Kangxi radicals, which
    # otherwise makes e.g. U+6587 extract as the Kangxi radical U+2F42. Give each Unicode
    # scalar its own glyph ID, preserving the outlines and horizontal/vertical metrics.
    used = set()
    order = list(font.getGlyphOrder())
    for codepoint, glyph in sorted(font.getBestCmap().items()):
        if glyph in used:
            unique = f'otp.uni{codepoint:04X}'
            font['glyf'][unique] = deepcopy(font['glyf'][glyph])
            font['hmtx'].metrics[unique] = font['hmtx'].metrics[glyph]
            if 'vmtx' in font:
                font['vmtx'].metrics[unique] = font['vmtx'].metrics[glyph]
            order.append(unique)
            for table in font['cmap'].tables:
                if table.isUnicode() and codepoint in table.cmap:
                    table.cmap[codepoint] = unique
        used.add(glyph)
    font.setGlyphOrder(order)


def fixture(font, name, text):
    options = subset.Options()
    options.name_IDs = ['*']
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    font.save(ROOT / f'tests/fixtures/fonts/{name}-Test.ttf')


def build_region(region):
    url = f'https://raw.githubusercontent.com/notofonts/noto-cjk/{NOTO_COMMIT}/Sans/Variable/TTF/Subset/NotoSans{region}-VF.ttf'
    data = download(url, SOURCE_HASHES[region])
    font = TTFont(io.BytesIO(data), recalcTimestamp=False)
    font = instantiateVariableFont(font, {'wght': 400}, inplace=True, updateFontNames=True)
    unique_unicode_glyphs(font)
    target = ROOT / f'assets/fonts/NotoSans{region}-Regular.ttf'
    font.save(target)
    print(target.name, hashlib.sha256(target.read_bytes()).hexdigest(), flush=True)
    fixture(font, f'NotoSans{region}', FIXTURE_TEXT)


def build_rare():
    data = download(HANAZONO_URL, HANAZONO_SHA)
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:bz2') as archive:
        def read(name):
            entry = next(m for m in archive.getmembers() if m.name == name or m.name.endswith('/' + name))
            return archive.extractfile(entry).read()
        source = read('HanaMinB.ttf')
        (ROOT / 'assets/fonts/Hanazono-LICENSE.txt').write_bytes(read('LICENSE.txt'))
    font = TTFont(io.BytesIO(source), recalcTimestamp=False)
    unique_unicode_glyphs(font)
    # The derivative uses a new family name, respecting OFL reserved names.
    names = {1: 'GladOffice Rare Han', 2: 'Regular', 3: 'GladOfficeRareHan-Regular-20170904',
             4: 'GladOffice Rare Han Regular', 6: 'GladOfficeRareHan-Regular',
             16: 'GladOffice Rare Han', 17: 'Regular'}
    for record in font['name'].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    buffer = io.BytesIO()
    font.save(buffer)
    program = buffer.getvalue()
    # Served gzipped: the raw program is over the 25 MiB per-file hosting limit.
    target = ROOT / 'assets/fonts/RareHan.ttf.gz'
    target.write_bytes(gzip.compress(program, 9, mtime=0))
    print('RareHan.ttf', hashlib.sha256(program).hexdigest(), flush=True)
    fixture(font, 'RareHan', ' 𠀀𠮷𪚥𫠝𬺡')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--font', choices=['all', 'SC', 'TC', 'JP', 'rare'], default='all')
    args = parser.parse_args()
    for region in SOURCE_HASHES:
        if args.font in ('all', region):
            build_region(region)
    if args.font in ('all', 'rare'):
        build_rare()


if __name__ == '__main__':
    main()
