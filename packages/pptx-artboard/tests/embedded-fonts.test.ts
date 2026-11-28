// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { createBlankPptx } from '@gladoffice/pptx-engine'
import { decodeEmbeddedFont } from '../src/embedded-fonts'
import { importPptx, savePptxOnto } from '../src/index'
import { ctf, FontBytes, mtx, sum32, table } from './mtx-fixtures'

const ttf = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, '../../ui/src/fonts/Carlito-Regular.ttf')),
)
const FONT_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font'

interface EotOptions {
  version?: number
  flags?: number
  root?: string
  signature?: Uint8Array
  eudc?: Uint8Array
}

/** Build the published EOT fields independently of the decoder. */
function eot(font: Uint8Array = ttf, options: EotOptions = {}): Uint8Array {
  const version = options.version ?? 0x00020001
  const flags = options.flags ?? 0
  const bytes: number[] = [...new Uint8Array(80)]
  const word = (v: number) => bytes.push(v & 255, (v >>> 8) & 255)
  const dword = (v: number) => {
    word(v)
    word(v >>> 16)
  }
  const string = (value: string) => {
    const data = Buffer.from(value, 'utf16le')
    word(0)
    word(data.length)
    bytes.push(...data)
  }
  for (const value of ['Carlito', 'Regular', 'Version 1.0', 'Carlito Regular']) string(value)
  if (version >= 0x00020001) string(options.root ?? '')
  if (version === 0x00020002) {
    const root = Buffer.from(options.root ?? '', 'utf16le')
    dword(root.reduce((sum, b) => sum + b, 0) ^ 0x50475342)
    dword(932)
    word(0)
    const signature = options.signature ?? new Uint8Array()
    word(signature.length)
    bytes.push(...signature)
    dword(0)
    const eudc = options.eudc ?? new Uint8Array()
    dword(eudc.length)
    bytes.push(...eudc)
  }
  const result = new Uint8Array(bytes.length + font.length)
  result.set(bytes)
  result.set(flags & 0x10000000 ? font.map((b) => b ^ 0x50) : font, bytes.length)
  const view = new DataView(result.buffer)
  view.setUint32(0, result.length, true)
  view.setUint32(4, font.length, true)
  view.setUint32(8, version, true)
  view.setUint32(12, flags, true)
  view.setUint16(34, 0x504c, true)
  return result
}

function expectFont(bytes: Uint8Array | null) {
  expect(bytes).not.toBeNull()
  expect(Buffer.compare(Buffer.from(bytes!), Buffer.from(ttf))).toBe(0)
}

function compressedFont(): Uint8Array {
  const empty = new FontBytes().word(0).finish()
  const triangle = new FontBytes()
    .word(1)
    .compact(2)
    .byte(11, 1, 10)
    .byte(10, 20, 10)
    .compact(0)
    .compact(0)
    .finish()
  return mtx(ctf([empty, triangle]))
}

function expectReconstructedFont(bytes: Uint8Array | null) {
  expect(bytes).not.toBeNull()
  expect(sum32(bytes!)).toBe(0xb1b0afba)
  expect(table(bytes!, 'loca')).toEqual(new FontBytes().long(0).long(0).long(30).finish())
  expect(table(bytes!, 'glyf').subarray(0, 10)).toEqual(
    new FontBytes().word(1, 0, 0, 10, 20).finish(),
  )
}

describe('embedded font decoding', () => {
  it('an EOT built from the repository TTF decodes back to the same bytes', () => {
    expectFont(decodeEmbeddedFont(eot()))
  })

  it.each([0x00010000, 0x00020001, 0x00020002])(
    'all supported EOT versions locate the font after variable metadata (%i)',
    (version) => {
      expectFont(
        decodeEmbeddedFont(
          eot(ttf, {
            version,
            root: 'https://example.test/\0https://example.org/\0',
            signature: new Uint8Array([1, 2, 3]),
            eudc: new Uint8Array([5, 6, 7, 8, 9]),
          }),
        ),
      )
    },
  )

  it('obfuscated EOT decodes without changing the input', () => {
    const bytes = eot(ttf, { version: 0x00020002, flags: 0x10000000 })
    const before = bytes.slice()
    const output = decodeEmbeddedFont(bytes)
    expectFont(output)
    expect(Buffer.compare(Buffer.from(bytes), Buffer.from(before))).toBe(0)
    output![0] = 255
    expect(Buffer.compare(Buffer.from(bytes), Buffer.from(before))).toBe(0)
  })

  it('bare single-face sfnt data decodes from a nonzero byte offset', () => {
    for (const font of [ttf, eot(), Buffer.from(ttf), Buffer.from(eot())]) {
      const padded = new Uint8Array(font.length + 18)
      padded.fill(255)
      padded.set(font, 7)
      const input = padded.subarray(7, 7 + font.length)
      const output = decodeEmbeddedFont(input)
      expectFont(output)
      output![0] = 255
      expect(input[0]).toBe(font[0])
    }
  })

  it('Node buffer input is copied rather than shared', () => {
    for (const input of [Buffer.from(ttf), Buffer.from(eot())]) {
      const before = Buffer.from(input)
      const output = decodeEmbeddedFont(input)
      expectFont(output)
      output!.fill(0)
      expect(Buffer.compare(input, before)).toBe(0)
    }
  })

  it('corrupt input returns null without throwing', () => {
    const valid = eot()
    const cases: Uint8Array[] = [new Uint8Array([0, 1, 0, 0]), valid.slice(0, -1)]
    for (let size = 0; size < 100; size++) cases.push(valid.slice(0, size))
    const mutations = [
      (v: DataView) => v.setUint32(0, valid.length + 1, true),
      (v: DataView) => v.setUint32(4, 0, true),
      (v: DataView) => v.setUint32(4, valid.length, true),
      (v: DataView) => v.setUint32(8, 0x00020003, true),
      (v: DataView) => v.setUint16(34, 0, true),
      (v: DataView) => v.setUint16(80, 1, true),
      (v: DataView) => v.setUint16(82, 0xffff, true),
      (v: DataView) => v.setUint16(82, 0xfffe, true),
      (v: DataView) => v.setUint16(82, 2, true),
    ]
    for (const mutate of mutations) {
      const bytes = valid.slice()
      mutate(new DataView(bytes.buffer))
      cases.push(bytes)
    }
    const extra = new Uint8Array(valid.length + 1)
    extra.set(valid)
    new DataView(extra.buffer).setUint32(0, extra.length, true)
    cases.push(extra)
    const wrongChecksum = eot(ttf, { version: 0x00020002 })
    wrongChecksum[wrongChecksum.length - ttf.length - 20] ^= 1
    cases.push(wrongChecksum)
    for (const bytes of cases) expect(decodeEmbeddedFont(bytes)).toBeNull()
  })

  it('a font signature does not hide a corrupt sfnt table directory', () => {
    const damaged = [
      (v: DataView) => v.setUint16(4, 0, false),
      (v: DataView) => v.setUint16(4, 0xffff, false),
      (v: DataView) => v.setUint32(20, 0xffffffff, false),
      (v: DataView) => v.setUint32(24, 0xffffffff, false),
    ]
    for (const mutate of damaged) {
      const bytes = ttf.slice()
      mutate(new DataView(bytes.buffer))
      expect(decodeEmbeddedFont(bytes)).toBeNull()
      expect(decodeEmbeddedFont(eot(bytes))).toBeNull()
    }
  })

  it('compressed bytes are not mistaken for an uncompressed font', () => {
    expect(decodeEmbeddedFont(eot(ttf, { flags: 0x4 }))).toBeNull()
    expect(decodeEmbeddedFont(eot(ttf, { flags: 0x10000004 }))).toBeNull()
  })

  it.each([0x4, 0x10000004])(
    'compressed EOT reconstructs TrueType glyphs after optional XOR removal (%i)',
    (flags) => {
      const input = eot(compressedFont(), { version: 0x00020002, flags })
      const before = input.slice()
      expectReconstructedFont(decodeEmbeddedFont(input))
      expect(input).toEqual(before)
    },
  )
})

interface Face {
  family: string
  style: 'regular' | 'bold' | 'italic' | 'boldItalic'
  data?: Uint8Array
  target?: string
  type?: string
  external?: boolean
}

async function presentation(faces: Face[]): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await createBlankPptx())
  const xml = await zip.file('ppt/presentation.xml')!.async('string')
  const rels = await zip.file('ppt/_rels/presentation.xml.rels')!.async('string')
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const families = new Map<string, string[]>()
  const relationships: string[] = []
  faces.forEach((face, i) => {
    const id = `embedded${i}`
    const path = `ppt/fonts/face${i}.fntdata`
    const styles = families.get(face.family) ?? []
    styles.push(`<p:${face.style} r:id="${id}"/>`)
    families.set(face.family, styles)
    relationships.push(
      `<Relationship Id="${id}" Type="${face.type ?? FONT_REL}" ` +
        `Target="${face.target ?? `fonts/face${i}.fntdata`}"` +
        `${face.external ? ' TargetMode="External"' : ''}/>`,
    )
    if (face.data) zip.file(path, face.data)
  })
  const declarations = [...families].map(
    ([family, styles]) =>
      `<p:embeddedFont><p:font typeface="${escape(family)}"/>` +
      `${styles.join('')}</p:embeddedFont>`,
  )
  zip.file(
    'ppt/presentation.xml',
    xml.replace(
      '</p:presentation>',
      `<p:embeddedFontLst>${declarations.join('')}</p:embeddedFontLst></p:presentation>`,
    ),
  )
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    rels.replace('</Relationships>', `${relationships.join('')}</Relationships>`),
  )
  return zip.generateAsync({ type: 'uint8array' })
}

describe('PPTX embedded font import', () => {
  it('import returns every declared embedded face with its family and style', async () => {
    const { doc, fonts } = await importPptx(
      await presentation(
        (['regular', 'bold', 'italic', 'boldItalic'] as const).map((style, i) => ({
          family: 'Carlito & Partners',
          style,
          data: eot(ttf, { flags: i % 2 ? 0x10000000 : 0 }),
        })),
      ),
    )
    expect(fonts.map(({ family, bold, italic }) => ({ family, bold, italic }))).toEqual([
      { family: 'Carlito & Partners', bold: false, italic: false },
      { family: 'Carlito & Partners', bold: true, italic: false },
      { family: 'Carlito & Partners', bold: false, italic: true },
      { family: 'Carlito & Partners', bold: true, italic: true },
    ])
    expect(doc.fonts).toEqual({ embed: true, scope: 'font', families: ['Carlito & Partners'] })
    for (const font of fonts) expectFont(font.bytes)
  })

  it('the GladOfficeFontScope custom property takes precedence over saveSubsetFonts', async () => {
    const zip = await JSZip.loadAsync(
      await presentation([{ family: 'Carlito', style: 'regular', data: eot() }]),
    )
    const path = 'ppt/presentation.xml'
    zip.file(
      path,
      (await zip.file(path)!.async('string')).replace(
        '<p:presentation ',
        '<p:presentation saveSubsetFonts="1" ',
      ),
    )
    const custom = 'docProps/custom.xml'
    const properties =
      '<cp:Properties xmlns:cp="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:v="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<cp:property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Client"><v:lpwstr>slices</v:lpwstr></cp:property>' +
      '<cp:property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="3" name="GladOfficeFontScope"><v:lpwstr>VALUE</v:lpwstr></cp:property></cp:Properties>'
    zip.file(custom, properties.replace('VALUE', 'font'))
    const read = async () =>
      (await importPptx(await zip.generateAsync({ type: 'uint8array' }))).doc.fonts
    expect(await read()).toEqual({ embed: true, scope: 'characters', families: ['Carlito'] })
    zip.file(custom, properties.replace('VALUE', 'slices'))
    expect(await read()).toEqual({ embed: true, scope: 'slices', families: ['Carlito'] })
  })

  it('bad font relationships do not discard other embedded faces', async () => {
    const { fonts } = await importPptx(
      await presentation([
        { family: 'Missing', style: 'regular' },
        { family: 'Corrupt', style: 'regular', data: new Uint8Array([1, 2, 3]) },
        { family: 'External', style: 'bold', data: eot(), external: true },
        { family: 'Wrong type', style: 'regular', data: eot(), type: FONT_REL + 's' },
        { family: 'Compressed', style: 'regular', data: eot(ttf, { flags: 4 }) },
        { family: '', style: 'regular', data: eot() },
        { family: 'Carlito', style: 'italic', data: eot(), target: '/ppt/fonts/face6.fntdata' },
      ]),
    )
    expect(fonts).toHaveLength(1)
    expect(fonts[0]).toMatchObject({ family: 'Carlito', bold: false, italic: true })
    expectFont(fonts[0]!.bytes)
  })

  it('a presentation without embedded fonts returns an empty font list', async () => {
    expect((await importPptx(await createBlankPptx())).fonts).toEqual([])
  })

  it('font families decode numeric XML character references once', async () => {
    const zip = await JSZip.loadAsync(
      await presentation([{ family: 'Encoded family', style: 'regular', data: eot() }]),
    )
    const path = 'ppt/presentation.xml'
    zip.file(
      path,
      (await zip.file(path)!.async('string')).replace(
        'Encoded family',
        'Carlito&#32;Review&#x20;Face&#x1F642; &amp;#32;',
      ),
    )
    const { fonts } = await importPptx(await zip.generateAsync({ type: 'uint8array' }))
    expect(fonts.map((face) => face.family)).toEqual(['Carlito Review Face🙂 &#32;'])
  })

  it('font relationships use the exact Transitional or Strict vocabulary', async () => {
    const { fonts } = await importPptx(
      await presentation([
        { family: 'Transitional', style: 'regular', data: eot(), type: FONT_REL },
        {
          family: 'Strict',
          style: 'regular',
          data: eot(),
          type: 'http://purl.oclc.org/ooxml/officeDocument/relationships/font',
        },
        {
          family: 'Unrelated',
          style: 'regular',
          data: eot(),
          type: 'https://example.test/relationships/font',
        },
      ]),
    )
    expect(fonts.map((face) => face.family)).toEqual(['Transitional', 'Strict'])
  })

  it('import decodes compressed embedded fonts with their declared styles', async () => {
    const { fonts } = await importPptx(
      await presentation([
        { family: 'Embedded MTX', style: 'regular', data: eot(compressedFont(), { flags: 0x4 }) },
        {
          family: 'Embedded MTX',
          style: 'boldItalic',
          data: eot(compressedFont(), { flags: 0x10000004 }),
        },
        {
          family: 'Corrupt MTX',
          style: 'regular',
          data: eot(new Uint8Array([3, 0]), { flags: 0x4 }),
        },
      ]),
    )
    expect(fonts.map(({ family, bold, italic }) => ({ family, bold, italic }))).toEqual([
      { family: 'Embedded MTX', bold: false, italic: false },
      { family: 'Embedded MTX', bold: true, italic: true },
    ])
    for (const font of fonts) expectReconstructedFont(font.bytes)
  })

  it('import hands the stored embedded fonts to a supplied decoder, off the import thread', async () => {
    const received: { family: string; bold: boolean; compressed: boolean }[] = []
    const { fonts } = await importPptx(
      await presentation([
        { family: 'Embedded MTX', style: 'bold', data: eot(compressedFont(), { flags: 0x4 }) },
      ]),
      {
        decodeFonts: async (files) => {
          for (const file of files)
            received.push({
              family: file.family,
              bold: file.bold,
              compressed: decodeEmbeddedFont(file.bytes) !== null && file.bytes.length > 0,
            })
          return files.flatMap((file) => {
            const bytes = decodeEmbeddedFont(file.bytes)
            return bytes ? [{ ...file, bytes }] : []
          })
        },
      },
    )
    expect(received).toEqual([{ family: 'Embedded MTX', bold: true, compressed: true }])
    expect(fonts).toHaveLength(1)
    expectReconstructedFont(fonts[0]!.bytes)
  })

  it.each(['uncompressed', 'MTX with XOR'])(
    'embedded font extraction leaves an unchanged package byte-identical (%s)',
    async (kind) => {
      const data = kind === 'uncompressed' ? eot() : eot(compressedFont(), { flags: 0x10000004 })
      const bytes = await presentation([{ family: 'Embedded', style: 'regular', data }])
      const original = bytes.slice()
      const { doc, source, fonts } = await importPptx(bytes)
      expect(fonts).toHaveLength(1)
      fonts[0]!.bytes.fill(0)
      expect(Buffer.compare(Buffer.from(bytes), Buffer.from(original))).toBe(0)
      const saved = await savePptxOnto(doc, { bytes, source, snapshot: structuredClone(doc) })
      const before = await JSZip.loadAsync(original)
      const after = await JSZip.loadAsync(saved.bytes)
      expect(Object.keys(after.files).sort()).toEqual(Object.keys(before.files).sort())
      for (const path of Object.keys(before.files).filter((p) => !before.files[p]!.dir)) {
        const a = await before.file(path)!.async('nodebuffer')
        const b = await after.file(path)!.async('nodebuffer')
        expect(Buffer.compare(a, b), path).toBe(0)
      }
    },
  )
})
