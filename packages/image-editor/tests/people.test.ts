// SPDX-License-Identifier: Apache-2.0
// The people named in a photo, in the file a save writes after the picture was cropped, turned or
// flipped (docs/spec/image-editor.md, What a file holds beside the picture).
import { readPsd, writePsdUint8Array } from 'ag-psd'
import { zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { carried } from '../src/formats/carry'
import { finish } from '../src/formats/finish'
import { withChunksAfterHead } from '../src/formats/png-info'
import { encodeTiff } from '../src/formats/tiff'
import { ascii, exifBlock, jpegFile, page, resource, THUMBNAIL, tiffBlock } from './file-parts'
import { solid } from './harness'

const picture = solid(5, 3, [10, 200, 30, 255])
const png = encodePng(5, 3, new Uint8Array(picture.data))
const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1')

const list = (tag: string, kind: string, words: string[]) =>
  `<${tag}><rdf:${kind}>${words.map((w) => `<rdf:li>${w}</rdf:li>`).join('')}</rdf:${kind}></${tag}>`

/** each field as its program writes it, with a person of its own */
const FIELDS = {
  'mwg-rs, attribute':
    '<mwg-rs:Regions rdf:parseType="Resource"><mwg-rs:RegionList><rdf:Bag><rdf:li><rdf:Description mwg-rs:Name="Ada" mwg-rs:Type="Face"/></rdf:li></rdf:Bag></mwg-rs:RegionList></mwg-rs:Regions>',
  'mwg-rs, element':
    '<mwg-rs:Regions><mwg-rs:RegionList><rdf:Bag><rdf:li><mwg-rs:Name>Bea &amp; Bo</mwg-rs:Name></rdf:li></rdf:Bag></mwg-rs:RegionList></mwg-rs:Regions>',
  Windows:
    '<MP:RegionInfo><rdf:Description><MPRI:Regions><rdf:Bag><rdf:li MPReg:PersonDisplayName="Cleo"/></rdf:Bag></MPRI:Regions></rdf:Description></MP:RegionInfo>',
  ACDSee:
    '<acdsee-rs:Regions><acdsee-rs:RegionList><rdf:Bag><rdf:li acdsee-rs:Name="Dora"/></rdf:Bag></acdsee-rs:RegionList></acdsee-rs:Regions>',
  'IPTC region': `<Iptc4xmpExt:ImageRegion><rdf:Bag><rdf:li>${list('Iptc4xmpExt:PersonInImage', 'Bag', ['Emmy'])}</rdf:li></rdf:Bag></Iptc4xmpExt:ImageRegion>`,
  'IPTC people': list('Iptc4xmpExt:PersonInImage', 'Bag', ['Fanny']),
  'IPTC details':
    '<Iptc4xmpExt:PersonInImageWDetails><rdf:Bag><rdf:li><Iptc4xmpExt:PersonName>Greta</Iptc4xmpExt:PersonName></rdf:li></rdf:Bag></Iptc4xmpExt:PersonInImageWDetails>',
  MediaPro: list('mediapro:People', 'Bag', ['Hedy']),
}
const NAMES = /Ada|Bea|Cleo|Dora|Emmy|Fanny|Greta|Hedy/g

const KEYWORDS =
  list('dc:subject', 'Bag', ['Pier', 'Ada', 'Bea &amp; Bo', 'Ivy']) +
  list('lr:hierarchicalSubject', 'Bag', ['Places|Pier', 'People|Cleo']) +
  list('digiKam:TagsList', 'Seq', ['Places/Pier', 'People/Dora']) +
  list('MicrosoftPhoto:LastKeywordXMP', 'Bag', ['People/Emmy'])
const CATEGORIES =
  'acdsee:categories="&lt;Categories&gt;&lt;Category Assigned=&quot;1&quot;&gt;Pier&lt;/Category&gt;' +
  '&lt;Category Assigned=&quot;1&quot;&gt;Ada&lt;/Category&gt;&lt;/Categories&gt;"'

const packet = (body: string) =>
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" dc:title="Harbour" ${CATEGORIES}>` +
  `${list('dc:creator', 'Seq', ['Ivy'])}${body}</rdf:Description></rdf:RDF></x:xmpmeta>`
const PACKET = packet(Object.values(FIELDS).join('') + KEYWORDS)

const keyword = (word: string) => concat([[0x1c, 2, 25, 0, word.length], ascii(word)])
const IPTC = concat([keyword('Pier'), keyword('Ada'), [0x1c, 2, 0x78, 0, 4], ascii('Mole')])
const wide = (s: string) => concat([...s].map((c) => ascii(`${c}\0`)))

const psd = (imageResources: Parameters<typeof writePsdUint8Array>[0]['imageResources']) =>
  writePsdUint8Array({ width: 5, height: 3, imageData: picture, imageResources })
const PNG_XMP = 'XML:com.adobe.xmp\0\0\0\0\0'
/** a text chunk of ImageMagick's, with `data` as digits in lines */
const raw = (name: string, data: Uint8Array, packed = false) => {
  const digits = Buffer.from(data)
    .toString('hex')
    .replace(/.{72}/g, (line) => `${line}\n`)
  const body = ascii(`\n${name}\n${String(data.length).padStart(8)}\n${digits}\n`)
  const head = ascii(`Raw profile type ${name}\0`)
  return packed
    ? pngChunk('zTXt', concat([head, [0], zlibSync(body)]))
    : pngChunk('tEXt', concat([head, body]))
}

const SOURCES: [string, Uint8Array, Uint8Array][] = [
  ['JPEG', jpegFile({ xmp: PACKET, photoshop: resource(1028, IPTC) }), jpegFile()],
  ['PNG', withChunksAfterHead(png, [pngChunk('iTXt', ascii(PNG_XMP + PACKET))]), png],
  [
    'TIFF',
    tiffBlock([
      page(4, 8, [
        [700, 1, ascii(PACKET)],
        [33723, 7, IPTC],
      ]),
    ]),
    encodeTiff(picture),
  ],
  ['PSD', psd({ xmpMetadata: PACKET, iptcData: IPTC }), psd({})],
]

describe('the people of a photo', () => {
  it.each(SOURCES)('a %s names nobody in it once it was cut or turned', (_name, source, target) => {
    const saved = latin1(carried(target, source, false, true))
    expect(saved.match(NAMES)).toBeNull()
    // the title, the author, who is a keyword too, and the other keywords
    expect(saved).toContain('Harbour')
    expect(saved.match(/Ivy/g)).toHaveLength(2)
    expect(saved.match(/<rdf:li>(Places[|/])?Pier/g)).toHaveLength(3)
    expect(saved).toContain('&gt;Pier&lt;')
    const kept = latin1(carried(target, source))
    expect(new Set(kept.match(NAMES)).size).toBe(8)
  })

  it.each(Object.entries(FIELDS))('the field of %s goes alone', (_name, field) => {
    const saved = latin1(carried(jpegFile(), jpegFile({ xmp: packet(field) }), false, true))
    expect(saved.match(/Bea|Cleo|Dora|Emmy|Fanny|Greta|Hedy|Regions|Person|People/g)).toBeNull()
    expect(saved).toContain('Harbour')
  })

  it('IPTC and EXIF keywords go only where a region has their name', () => {
    const exif = tiffBlock([[[0x9c9e, 1, wide('Pier;Ada;Ivy\0')]]])
    for (const [xmp, gone] of [
      [PACKET, true],
      [packet(KEYWORDS), false],
    ] as const) {
      const source = jpegFile({ exif, xmp, photoshop: resource(1028, IPTC) })
      const saved = carried(jpegFile(), source, false, true)
      expect(latin1(saved).includes(latin1(keyword('Ada')))).toBe(!gone)
      expect(latin1(saved)).toContain(latin1(keyword('Pier')))
      expect(latin1(saved)).toContain('Mole')
      expect(latin1(saved)).toContain(latin1(wide(gone ? 'Pier;Ivy\0' : 'Pier;Ada;Ivy\0')))
      expect(latin1(saved).includes('<rdf:li>Ada<')).toBe(!gone)
    }
  })

  it('a keyword is compared as the text it says, and a path by its last part', () => {
    const long = `Ada ${'Maria '.repeat(12)}Lovelace`
    const region = (name: string) =>
      `<mwg-rs:Regions><rdf:li><mwg-rs:Name xml:lang="x-default">${name}</mwg-rs:Name></rdf:li></mwg-rs:Regions>`
    const words = list('dc:subject', 'Bag', [
      'Zo&#xEB;',
      'Zo&#235;',
      'Places|Zoë|Pier',
      'Friends|Zoë',
    ])
    const language =
      '<dc:subject><rdf:Bag><rdf:li xml:lang="en">Zoë</rdf:li></rdf:Bag></dc:subject>'
    const xmp = packet(region('Zoë') + region(long) + words + language)
    const utf8 = (s: string) => new Uint8Array(Buffer.from(s))
    const set = (b: Uint8Array) => concat([[0x1c, 2, 25, 0, b.length], b])
    const [cut, windows] = [utf8(long).subarray(0, 64), Uint8Array.of(0x5a, 0x6f, 0xeb)]
    const iptc = concat([
      set(utf8('Zoë')),
      set(windows),
      set(cut),
      set(ascii('Ada')),
      keyword('Pier'),
    ])
    const source = jpegFile({
      xmp: latin1(utf8(xmp)),
      photoshop: resource(1028, iptc),
    })
    const saved = latin1(carried(jpegFile(), source, false, true))
    expect(saved).toContain(latin1(concat([set(ascii('Ada')), keyword('Pier')])))
    for (const gone of [utf8('Zoë'), windows, cut]) expect(saved).not.toContain(latin1(set(gone)))
    // a place that has a person's name in the middle of its path is none
    expect(saved.match(/<rdf:li[^<]*Zo[^<]*/g)).toEqual([latin1(utf8('<rdf:li>Places|Zoë|Pier'))])
  })

  it("a PSD still opens with its keywords' bytes in order", () => {
    const saved = carried(psd({}), SOURCES[3]![1], false, true)
    const read = readPsd(saved, { skipCompositeImageData: true }).imageResources!
    expect(latin1(new Uint8Array(read.iptcData!))).toBe(
      latin1(concat([keyword('Pier'), IPTC.subarray(-9)])),
    )
  })

  it("a PNG's XMP and EXIF in ImageMagick's text chunks are treated as its own", () => {
    const exif = concat([ascii('Exif\0\0'), exifBlock()])
    const note = pngChunk('tEXt', ascii('Comment\0Pier at dawn'))
    const jpegXmp = ascii(`http://ns.adobe.com/xap/1.0/\0${PACKET}`)
    for (const chunks of [
      [raw('xmp', ascii(PACKET)), raw('exif', exif)],
      [raw('xmp', ascii(PACKET), true), raw('exif', exif, true)],
      [raw('APP1', jpegXmp), raw('APP1', exif, true)],
      [raw('xmp', concat([[0xef, 0xbb, 0xbf], ascii(`\n ${PACKET}`)])), raw('exif', exif)],
    ]) {
      const source = withChunksAfterHead(png, [...chunks, note])
      for (const moved of [false, true]) {
        const done = finish({ bytes: png, source, info: undefined, paper: 'smooth', moved })
        const saved = latin1((done as { bytes: Uint8Array }).bytes)
        expect(saved).not.toContain('Raw profile')
        expect(saved).toContain('Harbour')
        expect(saved).toContain('Kamera')
        expect(saved).toContain('Pier at dawn')
        expect(saved).not.toContain(latin1(THUMBNAIL))
        expect(new Set(saved.match(NAMES)).size).toBe(moved ? 0 : 8)
      }
    }
  })

  it("a PNG's ImageMagick chunks that are not read here stay as they are until the picture is cut or turned", () => {
    const chunks = [
      raw('iptc', IPTC),
      raw('8bim', resource(1028, IPTC)),
      raw('xmp', ascii('no XML')),
      pngChunk('tEXt', ascii('Raw profile type exif\0damaged')),
    ]
    const source = withChunksAfterHead(png, chunks)
    for (const moved of [false, true]) {
      const done = finish({ bytes: png, source, info: undefined, paper: 'smooth', moved })
      const saved = latin1((done as { bytes: Uint8Array }).bytes)
      expect(chunks.map((c) => saved.includes(latin1(c)))).toEqual(chunks.map(() => !moved))
    }
  })
})
