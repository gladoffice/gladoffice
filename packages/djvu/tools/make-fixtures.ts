// SPDX-License-Identifier: Apache-2.0
/**
 * Makes the DjVu test fixtures in tests/fixtures/ (a build tool, never shipped).
 *
 * The pictures are ours, drawn in code (tests/pictures.ts). DjVuLibre's command-line programs
 * (GPL; run as programs only, never read, linked or shipped) encode them and render the
 * reference bitmaps the tests compare against: c44 (IW44), cjb2 (JB2), djvumake, djvused,
 * djvm, djvmcvt, bzz, ddjvu. The shared-dictionary fixture is encoded by tools/jb2-encoder.ts
 * (DjVuLibre has no tool that writes one) and rendered by ddjvu like the others.
 *
 * Usage (DjVuLibre 3.5.29 unpacked from the Ubuntu packages djvulibre-bin and libdjvulibre21
 * without root: apt-get download, then dpkg -x into one folder):
 *
 *   DJVULIBRE=/path/to/root DJVU_WORK=/path/to/scratch bun packages/djvu/tools/make-fixtures.ts
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  blank,
  colourPicture,
  disc,
  drawText,
  edgePicture,
  fill,
  glyph,
  greyPicture,
  textPage,
  toPbm,
  toPpm,
  type Bitmap,
} from '../tests/pictures'
import { fixtureText } from '../tests/text'
import { readIff } from '../src/iff'
import { encodeJb2, type Jb2Record } from './jb2-encoder'

const root = process.env.DJVULIBRE
const work = process.env.DJVU_WORK
if (!root || !work)
  throw new Error('Set DJVULIBRE (unpacked DjVuLibre) and DJVU_WORK (a scratch folder)')
const out = join(import.meta.dirname, '..', 'tests', 'fixtures')
mkdirSync(out, { recursive: true })
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

function tool(name: string, args: string[]): void {
  execFileSync(join(root!, 'usr/bin', name), args, {
    cwd: work,
    env: { ...process.env, LD_LIBRARY_PATH: join(root!, 'usr/lib/x86_64-linux-gnu') },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}
const w = (name: string) => join(work!, name)
const put = (name: string, data: Uint8Array) => writeFileSync(w(name), data)
const keep = (from: string, to = from) => copyFileSync(w(from), join(out, to))
/** Keeps a reference bitmap BZZ-packed (the tests unpack it with our own BZZ decoder). */
function keepPacked(from: string, to: string): void {
  tool('bzz', ['-e', w(from), w(to)])
  keep(to)
}

// BZZ: a text longer than one 10 KB block, so the stream holds several blocks.
put('text.txt', new TextEncoder().encode(fixtureText()))
tool('bzz', ['-e10', w('text.txt'), w('text.bzz')])
keep('text.bzz')

// JB2: a page of text, lossless, 157 x 93 (not a multiple of 32).
const lines = ['HELLO WORLD.', 'DJVU MASKS ARE', 'SHAPES, LINES', 'AND MORE TEXT', 'HELLO AGAIN']
const maskPage = textPage(157, 93, lines, 2)
disc(maskPage, 140, 78, 9)
fill(maskPage, 2, 89, 40, 2)
put('mask.pbm', toPbm(maskPage))
tool('cjb2', [w('mask.pbm'), w('mask.djvu')])
tool('ddjvu', ['-format=pbm', w('mask.djvu'), w('mask.ref.pbm')])
keep('mask.djvu')
keep('mask.ref.pbm', 'mask.pbm')

// JB2 with refinement: the lossy encoder codes look-alike letters by refining a library shape.
const longLines = [
  'THE QUICK BROWN DJVU',
  'PAGES HOLD SCANNED TEXT',
  'WITH MASKS AND COLOURS',
  'LINES, WORDS.',
  'MORE WORDS HERE.',
]
put('refine.pbm', toPbm(textPage(300, 200, [...longLines, ...longLines], 2)))
tool('cjb2', ['-losslevel', '200', w('refine.pbm'), w('refine.djvu')])
tool('ddjvu', ['-format=pbm', w('refine.djvu'), w('refine.ref.pbm')])
keep('refine.djvu')
keep('refine.ref.pbm', 'refine.pbm')

// IW44: a grey picture and a colour one (three progressive chunks each, the default), neither
// a multiple of 32 pixels wide.
put('grey.pgm', toPpm(greyPicture(64, 48), true))
tool('c44', [w('grey.pgm'), w('grey.djvu')])
tool('ddjvu', ['-format=pgm', w('grey.djvu'), w('grey.ref.pgm')])
keep('grey.djvu')
keepPacked('grey.ref.pgm', 'grey.pgm.bzz')
put('colour.ppm', toPpm(colourPicture(77, 45)))
tool('c44', [w('colour.ppm'), w('colour.djvu')])
tool('ddjvu', ['-format=ppm', w('colour.djvu'), w('colour.ref.ppm')])
keep('colour.djvu')
keepPacked('colour.ref.ppm', 'colour.ppm.bzz')

// Half-resolution chroma (c44 -crcbhalf: the delay byte's top bit clear), an odd size.
put('half-47x61c.ppm', toPpm(edgePicture(47, 61)))
tool('c44', ['-crcbhalf', w('half-47x61c.ppm'), w('half-47x61c.djvu')])
tool('ddjvu', ['-format=ppm', w('half-47x61c.djvu'), w('half-47x61c.ref.ppm')])
keep('half-47x61c.djvu')
keepPacked('half-47x61c.ref.ppm', 'half-47x61c.ppm.bzz')

// Legacy standalone IW44 picture files (FORM:PM44 colour, FORM:BM44 grey): the grey and colour
// pictures' BG44 chunks rewrapped, as older encoders wrote them. ddjvu opens each as one page
// and draws exactly the picture above, so the tests reuse those references (checked here).
for (const [from, kind, ext] of [
  ['colour', 'PM44', 'ppm'],
  ['grey', 'BM44', 'pgm'],
] as const) {
  const page = readFileSync(w(`${from}.djvu`))
  const iw = readIff(page).children!.filter((c) => c.id === 'BG44')
  const name = `${from}-${kind.toLowerCase()}.djvu`
  put(
    name,
    withMagic(
      form(
        kind,
        iw.map((c) => chunk(kind, page.subarray(c.start, c.end))),
      ),
    ),
  )
  tool('ddjvu', [`-format=${ext}`, w(name), w(`${name}.ref.${ext}`)])
  if (!readFileSync(w(`${name}.ref.${ext}`)).equals(readFileSync(w(`${from}.ref.${ext}`))))
    throw new Error(`${name} does not render as ${from}.djvu`)
  keep(name)
}

// IW44 pictures of sizes that are not multiples of 32, with detail up to the right and bottom
// edges: the partial blocks and the transform's ends (grey keeps only the red channel).
for (const [width, height, grey] of [
  [33, 33, true],
  [47, 61, true],
  [100, 70, true],
  [47, 61, false],
  [181, 40, false],
] as const) {
  const name = `edge-${width}x${height}${grey ? 'g' : 'c'}`
  const ext = grey ? 'pgm' : 'ppm'
  put(`${name}.${ext}`, toPpm(edgePicture(width, height), grey))
  tool('c44', [w(`${name}.${ext}`), w(`${name}.djvu`)])
  tool('ddjvu', [`-format=${ext}`, w(`${name}.djvu`), w(`${name}.ref.${ext}`)])
  keep(`${name}.djvu`)
  keepPacked(`${name}.ref.${ext}`, `${name}.${ext}.bzz`)
}

// A compound page: the mask, a foreground at 1/12 and a background at 1/3 of the page.
tool('djvuextract', [w('mask.djvu'), `Sjbz=${w('mask.sjbz')}`])
put('bg.ppm', toPpm(colourPicture(Math.ceil(157 / 3), Math.ceil(93 / 3))))
const fgPic = colourPicture(Math.ceil(157 / 12), Math.ceil(93 / 12))
for (let i = 0; i < fgPic.rgb.length; i++) fgPic.rgb[i] = 255 - fgPic.rgb[i]!
put('fg.ppm', toPpm(fgPic))
tool('c44', [w('bg.ppm'), w('bg.djvu')])
tool('c44', ['-slice', '74', w('fg.ppm'), w('fg.djvu')])
tool('djvuextract', [w('bg.djvu'), `BG44=${w('bg.iw4')}`])
tool('djvuextract', [w('fg.djvu'), `BG44=${w('fg.iw4')}`])
tool('djvumake', [
  w('compound.djvu'),
  'INFO=157,93',
  `Sjbz=${w('mask.sjbz')}`,
  `FG44=${w('fg.iw4')}`,
  `BG44=${w('bg.iw4')}`,
])
tool('ddjvu', ['-format=ppm', w('compound.djvu'), w('compound.ref.ppm')])
tool('ddjvu', ['-format=ppm', '-subsample=2', w('compound.djvu'), w('compound-2.ref.ppm')])
keep('compound.djvu')
keepPacked('compound.ref.ppm', 'compound.ppm.bzz')
keepPacked('compound-2.ref.ppm', 'compound-2.ppm.bzz')

// Per-blit colours (FGbz) over a white background.
tool('djvumake', [
  w('palette.djvu'),
  'INFO=157,93',
  `Sjbz=${w('mask.sjbz')}`,
  'FGbz=#c01010:0,0,80,40#1030c0:80,0,77,93#108020:0,40,80,53',
])
tool('ddjvu', ['-format=ppm', w('palette.djvu'), w('palette.ref.ppm')])
keep('palette.djvu')
keepPacked('palette.ref.ppm', 'palette.ppm.bzz')

// A bundled document: page 1 the mask with hidden text, page 2 the compound page turned.
copyFileSync(w('mask.djvu'), w('p1.djvu'))
copyFileSync(w('compound.djvu'), w('p2.djvu'))
writeFileSync(
  w('p1.txt'),
  '(page 0 0 157 93 (line 4 60 120 80 (word 4 60 50 80 "HELLO") (word 60 60 120 80 "WORLD."))\n (line 4 30 120 50 (word 4 30 120 50 "AGAIN")))\n',
)
tool('djvused', [w('p1.djvu'), '-e', `select 1; set-txt ${w('p1.txt')}`, '-s'])
tool('djvused', [w('p2.djvu'), '-e', 'select 1; set-rotation 1', '-s'])
tool('djvm', ['-c', w('bundle.djvu'), 'p1.djvu', 'p2.djvu'])
tool('ddjvu', ['-format=ppm', '-page=2', '-subsample=4', w('bundle.djvu'), w('bundle-2.ref.ppm')])
keep('bundle.djvu')
keepPacked('bundle-2.ref.ppm', 'bundle-2-sub4.ppm.bzz')

// The same document as an indirect one: an index file naming the page files.
mkdirSync(w('indirect'))
tool('djvmcvt', ['-i', w('bundle.djvu'), w('indirect'), 'index.djvu'])
keep('indirect/index.djvu', 'indirect.djvu')

// A shared shape dictionary (FORM:DJVI with Djbz, INCLuded by two pages), every JB2 record type.
const letters = 'ABCDEGHILMNORSTUWY.'
const shapes: Bitmap[] = [...letters].map((c) => trimmed(glyph(c, 2)))
const dictRecords: Jb2Record[] = shapes.map((s) => ({
  type: 'new',
  shape: s,
  image: false,
  library: true,
}))
dictRecords.push({ type: 'comment', text: 'GladOffice fixture' })
// A refined look-alike that only the library holds (an O with a notch).
const notched = cloneShape(shapes[letters.indexOf('O')]!)
notched.bits[0] = 1
dictRecords.push({
  type: 'refine',
  match: letters.indexOf('O'),
  shape: notched,
  image: false,
  library: true,
})
const dictShapes = [...shapes, trimmed(notched)]
const djbz = encodeJb2(0, 0, dictRecords)
put('dict.iff', withMagic(form('DJVI', [chunk('Djbz', djbz)])))
const pageSize = [170, 70] as const
for (const [n, words] of [
  [1, ['HELLO WORLD', 'SHARED SHAPES']],
  [2, ['MORE LETTERS', 'O.O.O.']],
] as const) {
  const recs: Jb2Record[] = []
  words.forEach((word, row) => {
    let x = 4 + row
    let first = true
    for (const c of word) {
      const i = letters.indexOf(c)
      if (i >= 0) {
        recs.push({ type: 'copy', match: i, x, y: 6 + row * 20, newLine: first })
        first = false
      }
      x += 12
    }
  })
  // The other record types: a numcoder reset, a refined copy (image only), a new shape for
  // the image and library then a copy of it, a refinement added to both, a non-symbol.
  recs.push({ type: 'reset' })
  const lib = dictShapes.length
  recs.push({
    type: 'refine',
    match: dictShapes.length - 1,
    shape: notched,
    image: true,
    library: false,
    x: 4,
    y: 46,
    newLine: true,
  })
  const star = blank(9, 9)
  drawText(star, '.', 0, 0, 1)
  fill(star, 4, 0, 1, 9)
  fill(star, 0, 4, 9, 1)
  recs.push({ type: 'new', shape: star, image: true, library: true, x: 20, y: 46 })
  recs.push({ type: 'copy', match: lib, x: 34, y: 46 })
  const bar = blank(14, 4)
  fill(bar, 0, 0, 14, 4)
  recs.push({ type: 'new', shape: bar, image: true, library: false, x: 50, y: 50 })
  recs.push({
    type: 'refine',
    match: lib,
    shape: cloneShape(star, 1),
    image: true,
    library: true,
    x: 70,
    y: 46,
  })
  recs.push({ type: 'comment', text: `page ${n}` })
  const square = blank(6, 6)
  fill(square, 0, 0, 6, 6)
  recs.push({ type: 'nonsymbol', shape: square, x: pageSize[0] - 10, y: pageSize[1] - 10 })
  const sjbz = encodeJb2(pageSize[0], pageSize[1], recs, dictShapes)
  const info = new Uint8Array([0, pageSize[0], 0, pageSize[1], 26, 0, 300 & 255, 300 >> 8, 22, 1])
  put(
    `d${n}.djvu`,
    withMagic(
      form('DJVU', [
        chunk('INFO', info),
        chunk('INCL', new TextEncoder().encode('dict.iff')),
        chunk('Sjbz', sjbz),
      ]),
    ),
  )
}
tool('djvm', ['-c', w('dict.djvu'), 'd1.djvu', 'd2.djvu'])
tool('ddjvu', ['-format=pbm', '-page=1', w('dict.djvu'), w('dict-1.ref.pbm')])
tool('ddjvu', ['-format=pbm', '-page=2', w('dict.djvu'), w('dict-2.ref.pbm')])
keep('dict.djvu')
keep('dict-1.ref.pbm', 'dict-1.pbm')
keep('dict-2.ref.pbm', 'dict-2.pbm')

// A many-page bundle: 24 pages, the compound page and the two shared-dictionary pages in turn
// (for the test that opening reads no page data and decodes the shared dictionary once).
const many: string[] = []
for (let i = 0; i < 24; i++) {
  const name = `m${String(i + 1).padStart(2, '0')}.djvu`
  copyFileSync(w(['compound.djvu', 'd1.djvu', 'd2.djvu'][i % 3]!), w(name))
  many.push(name)
}
tool('djvm', ['-c', w('many.djvu'), ...many])
keep('many.djvu')

function trimmed(bm: Bitmap): Bitmap {
  let x0 = bm.width
  let x1 = -1
  let y0 = bm.height
  let y1 = -1
  for (let y = 0; y < bm.height; y++)
    for (let x = 0; x < bm.width; x++)
      if (bm.bits[y * bm.width + x]) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
  const out = blank(x1 - x0 + 1, y1 - y0 + 1)
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++)
      out.bits[y * out.width + x] = bm.bits[(y + y0) * bm.width + x + x0]!
  return out
}

/** A copy of a shape, `grow` blank columns wider on the right (to code a size change). */
function cloneShape(s: Bitmap, grow = 0): Bitmap {
  const out = blank(s.width + grow, s.height)
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) out.bits[y * out.width + x] = s.bits[y * s.width + x]!
  if (grow) out.bits[out.width - 1] = 1
  return out
}

function chunk(id: string, data: Uint8Array): Uint8Array {
  const c = new Uint8Array(8 + data.length + (data.length & 1))
  c.set(new TextEncoder().encode(id))
  new DataView(c.buffer).setUint32(4, data.length)
  c.set(data, 8)
  return c
}

function form(kind: string, chunks: Uint8Array[]): Uint8Array {
  const body = new Uint8Array(4 + chunks.reduce((n, c) => n + c.length, 0))
  body.set(new TextEncoder().encode(kind))
  let at = 4
  for (const c of chunks) {
    body.set(c, at)
    at += c.length
  }
  return chunk('FORM', body)
}

function withMagic(b: Uint8Array): Uint8Array {
  const o = new Uint8Array(4 + b.length)
  o.set(new TextEncoder().encode('AT&T'))
  o.set(b, 4)
  return o
}

console.log(
  'fixtures written to',
  out,
  readFileSync(join(out, 'dict.djvu')).length,
  'bytes for dict.djvu',
)
