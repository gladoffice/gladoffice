// SPDX-License-Identifier: Apache-2.0
// Fonts embedded in a PowerPoint save (docs/spec/font-embedding.md, 5, pptx).
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { decodeEmbeddedFont, exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import type { EmbedFace, FontEmbedSetting } from '@gladoffice/platform/font-embed'
import { validatePptx, xmllintAvailable } from '../../../../tools/ooxml-validate/validate-pptx.mjs'
import { createDocument, createText } from '../utils/factory'
import { embedPptxFonts } from './embed-fonts'

// a real face under a test family name
const ttf = new Uint8Array(
  readFileSync(new URL('../../../ui/src/fonts/Carlito-Regular.ttf', import.meta.url)),
)
const bold = ttf.slice()
const face = (style: EmbedFace['style'], bytes = ttf, family = 'Test Sans'): EmbedFace => ({
  family,
  style,
  bytes,
  stored: false,
})
const ON: FontEmbedSetting = { embed: true, scope: 'glyphs', families: null }
const OFF: FontEmbedSetting = { embed: false, scope: 'glyphs', families: null }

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
    expect(doc.fonts).toEqual({ embed: true, scope: 'glyphs', families: ['Test Sans'] })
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

  it('Used characters writes saveSubsetFonts; Used slices and Whole font do not and reopen as Whole font', async () => {
    const plain = await deck()
    for (const scope of ['glyphs', 'slices', 'font'] as const) {
      const bytes = await embedPptxFonts(plain, [face('regular')], { ...ON, scope })
      const presentation = text(unzipSync(bytes), 'ppt/presentation.xml')
      expect(presentation.includes('saveSubsetFonts="1"')).toBe(scope === 'glyphs')
      expect((await importPptx(bytes)).doc.fonts).toEqual({
        embed: true,
        scope: scope === 'glyphs' ? 'glyphs' : 'font',
        families: ['Test Sans'],
      })
    }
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
    expect(await embedPptxFonts(whole, stored, { ...ON, scope: 'slices' })).toBe(whole)
    expect(await embedPptxFonts(embedded, [face('regular'), face('bold', bold)], ON)).not.toBe(
      embedded,
    )
  })

  it.runIf(xmllintAvailable())(
    'the written pptx validates against the PresentationML schema',
    async () => {
      const faces = [face('regular'), face('italic'), face('regular', ttf, 'Other & "Co"')]
      expect(await validatePptx(await embedPptxFonts(await deck(), faces, ON))).toEqual([])
    },
  )
})
