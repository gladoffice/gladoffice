// SPDX-License-Identifier: Apache-2.0
// Fonts embedded in a PowerPoint save (docs/spec/font-embedding.md, 5, pptx).
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { decodeEmbeddedFont, exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import {
  FONT_EMBED_SCOPES,
  type EmbedFace,
  type FontEmbedSetting,
} from '@gladoffice/platform/font-embed'
import { validatePptx, xmllintAvailable } from '../../../../tools/ooxml-validate/validate-pptx.mjs'
import { gladFontSetting } from '../export/glad-fonts'
import { createDocument, createText } from '../utils/factory'
import { embedPptxFonts } from './embed-fonts'
import { DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'

// a real face under a test family name
const ttf = new Uint8Array(
  readFileSync(new URL('../../../ui/src/fonts/Carlito-Regular.ttf', import.meta.url)),
)
const bold = ttf.slice()
const face = (
  style: EmbedFace['style'],
  bytes: Uint8Array = ttf,
  family = 'Test Sans',
): EmbedFace => ({
  family,
  style,
  bytes,
  stored: false,
})
const ON: FontEmbedSetting = { embed: true, scope: 'characters', families: null }
const OFF: FontEmbedSetting = { embed: false, scope: 'characters', families: null }
const CUSTOM = 'docProps/custom.xml'
const CUSTOM_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties'
const VT_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes'
const CUSTOM_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties'
const CUSTOM_TYPE = 'application/vnd.openxmlformats-officedocument.custom-properties+xml'
const PROPERTY_FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}'

async function deck(): Promise<Uint8Array> {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements.push(createText({ text: 'Hello', fontFamily: 'Test Sans' }))
  return (await exportPptx(doc)).bytes
}

const text = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name]!)

describe('embedPptxFonts', () => {
  it('embedded pptx fonts are EOT fntdata parts in the embedded font list', async () => {
    const out = unzipSync(
      await embedPptxFonts(await deck(), [face('regular'), face('bold', bold)], ON),
    )
    const xml = text(out, 'ppt/presentation.xml')
    const list = /<p:embeddedFontLst>.*<\/p:embeddedFontLst>/.exec(xml)![0]
    expect(list).toMatch(
      /^<p:embeddedFontLst><p:embeddedFont><p:font typeface="Test Sans"\/><p:regular r:id="(rId\d+)"\/><p:bold r:id="(rId\d+)"\/><\/p:embeddedFont><\/p:embeddedFontLst>$/,
    )
    // after notesSz, as pml.xsd orders it
    expect(xml.indexOf('<p:embeddedFontLst>')).toBeGreaterThan(xml.indexOf('<p:notesSz'))
    const fonts = Object.keys(out).filter((name) => name.startsWith('ppt/fonts/'))
    expect(fonts.sort()).toEqual(['ppt/fonts/font1.fntdata', 'ppt/fonts/font2.fntdata'])
    const rels = text(out, 'ppt/_rels/presentation.xml.rels')
    for (const part of fonts)
      expect(rels).toContain(
        `Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="${part.slice(4)}"`,
      )
    expect(text(out, '[Content_Types].xml')).toContain(
      '<Default Extension="fntdata" ContentType="application/x-fontdata"/>',
    )
    // EOT 2.1, uncompressed and not XORed
    const eot = new DataView(out['ppt/fonts/font1.fntdata']!.buffer)
    expect(eot.getUint32(8, true)).toBe(0x00020001)
    expect(eot.getUint32(12, true)).toBe(0)
    expect(eot.getUint16(34, true)).toBe(0x504c)
    expect(eot.getUint32(28, true)).toBe(400)
  })

  it('a deck its fonts push past the limits GladOffice opens is refused, not written', async () => {
    const small = { ...DEFAULT_ZIP_LIMITS, maxTotalBytes: 200_000 }
    const plain = await deck()
    expect(Object.values(unzipSync(plain)).reduce((n, b) => n + b.length, 0)).toBeLessThan(
      small.maxTotalBytes,
    )
    await expect(embedPptxFonts(plain, [face('regular')], ON, small)).rejects.toThrow(/limit/)
  })

  it('an embedded pptx font decodes back to the face that was written', async () => {
    const out = unzipSync(await embedPptxFonts(await deck(), [face('regular')], ON))
    const decoded = decodeEmbeddedFont(out['ppt/fonts/font1.fntdata']!)
    expect(decoded && Buffer.compare(Buffer.from(decoded), Buffer.from(ttf))).toBe(0)
    // and Slides reads it back as the deck's own face, with the setting
    const { doc, fonts } = await importPptx(
      await embedPptxFonts(await deck(), [face('regular')], ON),
    )
    expect(fonts.map(({ family, bold, italic }) => ({ family, bold, italic }))).toEqual([
      { family: 'Test Sans', bold: false, italic: false },
    ])
    expect(doc.fonts).toEqual({ embed: true, scope: 'characters', families: ['Test Sans'] })
  })

  it('the presentation names embedTrueTypeFonts and saveSubsetFonts', async () => {
    const tag = async (setting: FontEmbedSetting, bytes?: Uint8Array) =>
      /<p:presentation\b[^>]*>/.exec(
        text(
          unzipSync(await embedPptxFonts(bytes ?? (await deck()), [face('regular')], setting)),
          'ppt/presentation.xml',
        ),
      )![0]
    expect(await tag(ON)).toMatch(/ embedTrueTypeFonts="1" saveSubsetFonts="1"/)
    const whole = await tag({ ...ON, scope: 'font' })
    expect(whole).toContain(' embedTrueTypeFonts="1"')
    expect(whole).not.toContain('saveSubsetFonts')
    // turned off: the attributes, the list, the parts and their relationships go
    const embedded = await embedPptxFonts(await deck(), [face('regular')], ON)
    const off = unzipSync(await embedPptxFonts(embedded, [], OFF))
    expect(await tag(OFF, embedded)).not.toMatch(/embedTrueTypeFonts|saveSubsetFonts/)
    expect(text(off, 'ppt/presentation.xml')).not.toContain('embeddedFontLst')
    expect(Object.keys(off).some((name) => name.startsWith('ppt/fonts/'))).toBe(false)
    expect(text(off, 'ppt/_rels/presentation.xml.rels')).not.toContain('relationships/font"')
  })

  it('each scope maps to saveSubsetFonts, and Used slices to the GladOfficeFontScope custom property', async () => {
    const plain = await deck()
    const rootRels = text(unzipSync(plain), '_rels/.rels')
    const slices = await embedPptxFonts(plain, [face('regular')], { ...ON, scope: 'slices' })
    const sliced = unzipSync(slices)
    expect(text(sliced, CUSTOM)).toContain(
      `<Properties xmlns="${CUSTOM_NS}" xmlns:vt="${VT_NS}">` +
        `<property fmtid="${PROPERTY_FMTID}" pid="2" name="GladOfficeFontScope"><vt:lpwstr>slices</vt:lpwstr></property>`,
    )
    expect(text(sliced, '_rels/.rels')).toContain(`Type="${CUSTOM_REL}" Target="${CUSTOM}"`)
    expect(text(sliced, '[Content_Types].xml')).toContain(
      `<Override PartName="/${CUSTOM}" ContentType="${CUSTOM_TYPE}"/>`,
    )
    expect(text(sliced, 'ppt/presentation.xml')).not.toContain('saveSubsetFonts')

    for (const setting of [
      { ...ON, scope: 'font' } as const,
      ON,
      { ...OFF, scope: 'slices' } as const,
    ]) {
      const files = unzipSync(
        await embedPptxFonts(slices, [{ ...face('regular'), stored: true }], setting),
      )
      expect(text(files, 'ppt/presentation.xml').includes('saveSubsetFonts="1"')).toBe(
        setting.embed && setting.scope === 'characters',
      )
      expect(files[CUSTOM]).toBeUndefined()
      expect(text(files, '_rels/.rels')).toBe(rootRels)
      expect(text(files, '[Content_Types].xml')).not.toContain(CUSTOM)
    }
  })

  it('a pptx reopens with the scope it was saved with', async () => {
    const plain = await deck()
    for (const scope of FONT_EMBED_SCOPES) {
      const setting = { ...ON, scope, families: ['Test Sans'] }
      const bytes = await embedPptxFonts(plain, [face('regular')], setting)
      const { doc, fonts } = await importPptx(bytes)
      expect(doc.fonts).toEqual(setting)
      const stored = { ...face('regular', fonts[0]!.bytes, fonts[0]!.family), stored: true }
      expect(await embedPptxFonts(bytes, [stored], gladFontSetting(doc.fonts))).toBe(bytes)
    }
  })

  it("another program's custom property survives adding and removing Used slices", async () => {
    const files = unzipSync(await deck())
    const other = `<cp:property fmtid="${PROPERTY_FMTID}" pid='12' name="Client"><vt:lpwstr>Contoso</vt:lpwstr></cp:property>`
    const custom = `<cp:Properties xmlns:cp="${CUSTOM_NS}" xmlns:vt="${VT_NS}">${other}</cp:Properties>`
    const rels = text(files, '_rels/.rels').replace(
      '</Relationships>',
      `<Relationship Id='rId20' Type='${CUSTOM_REL}' Target='/${CUSTOM}'/></Relationships>`,
    )
    const types = text(files, '[Content_Types].xml').replace(
      '</Types>',
      `<Override PartName='/${CUSTOM}' ContentType='${CUSTOM_TYPE}'/></Types>`,
    )
    files[CUSTOM] = strToU8(custom)
    files['_rels/.rels'] = strToU8(rels)
    files['[Content_Types].xml'] = strToU8(types)

    const font = { ...face('regular'), stored: true }
    const slices = await embedPptxFonts(zipSync(files), [face('regular')], {
      ...ON,
      scope: 'slices',
    })
    const sliced = unzipSync(slices)
    expect(text(sliced, CUSTOM)).toContain(other)
    expect(text(sliced, CUSTOM)).toContain(
      `<cp:property fmtid="${PROPERTY_FMTID}" pid="13" name="GladOfficeFontScope">`,
    )
    expect((await importPptx(slices)).doc.fonts?.scope).toBe('slices')

    const whole = unzipSync(await embedPptxFonts(slices, [font], { ...ON, scope: 'font' }))
    expect(text(whole, CUSTOM)).toBe(custom)
    expect(text(whole, '_rels/.rels')).toBe(rels)
    expect(text(whole, '[Content_Types].xml').match(/docProps\/custom\.xml/g)).toHaveLength(1)
  })

  it('a pptx saved with an unchanged setting keeps every part byte-identical', async () => {
    const plain = await deck()
    expect(await embedPptxFonts(plain, [], OFF)).toBe(plain)
    const embedded = await embedPptxFonts(plain, [face('regular'), face('bold', bold)], ON)
    const stored = [
      { ...face('bold', bold), stored: true },
      { ...face('regular'), stored: true },
    ]
    expect(await embedPptxFonts(embedded, stored, ON)).toBe(embedded)
    // a changed setting or a new face rewrites it
    const whole = await embedPptxFonts(embedded, stored, { ...ON, scope: 'font' })
    expect(whole).not.toBe(embedded)
    expect(await embedPptxFonts(whole, stored, { ...ON, scope: 'slices' })).not.toBe(whole)
    expect(await embedPptxFonts(embedded, [face('regular'), face('bold', bold)], ON)).not.toBe(
      embedded,
    )
  })

  it.runIf(xmllintAvailable())(
    'the written pptx validates against the PresentationML schema',
    async () => {
      const faces = [face('regular'), face('italic'), face('regular', ttf, 'Other & "Co"')]
      const plain = await deck()
      expect(await validatePptx(await embedPptxFonts(plain, faces, ON))).toEqual([])
      expect(
        await validatePptx(await embedPptxFonts(plain, faces, { ...ON, scope: 'slices' })),
      ).toEqual([])
    },
  )
})
