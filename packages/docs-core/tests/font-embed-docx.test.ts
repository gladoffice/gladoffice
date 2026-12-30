// SPDX-License-Identifier: Apache-2.0
// Fonts embedded in a Word package (docs/spec/font-embedding.md, section 5, Acceptance › docx).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  buildBlankDocx,
  deobfuscateOdttf,
  isSfnt,
  parseDocx,
  parseFontTable,
  saveDocx,
} from '@gladoffice/docx-engine'
import type { EmbedFace, FontEmbedSetting } from '@gladoffice/platform/font-embed'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { embedDocxFonts, obfuscateOdttf, readDocxFontEmbedding } from '../src/font-embed/docx'
import { docxFontUses } from '../src/font-embed/docx-font-uses'

const font = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, `../../ui/src/fonts/${name}.ttf`)))
const REGULAR = font('Carlito-Regular')
const BOLD = font('Carlito-Bold')
const ITALIC = font('Caladea-Italic')

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

/** A small docx: styles, a theme and runs in several fonts, scripts and styles. */
function sampleDocx(extra: Record<string, string> = {}): Uint8Array {
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>`,
    '_rels/.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/theme" Target="theme/theme1.xml"/></Relationships>`,
    'word/theme/theme1.xml': `${DECL}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements><a:fontScheme name="T"><a:majorFont><a:latin typeface="Heading Face"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Body Face"/><a:ea typeface="Body EA"/><a:cs typeface="Body CS"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
    'word/styles.xml': `${DECL}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:cstheme="minorBidi"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:b/></w:rPr></w:style><w:style w:type="character" w:styleId="Emph"><w:name w:val="Emph"/><w:rPr><w:i/></w:rPr></w:style></w:styles>`,
    'word/document.xml': `${DECL}<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p><w:p><w:r><w:rPr><w:rFonts w:ascii="Test Sans" w:hAnsi="Test Sans"/></w:rPr><w:t xml:space="preserve">Ab é</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Test Sans" w:hAnsi="Test Sans"/><w:b/></w:rPr><w:t>Bold</w:t></w:r><w:r><w:rPr><w:rStyle w:val="Emph"/></w:rPr><w:t>em 中文</w:t></w:r><w:r><w:rPr><w:rtl/></w:rPr><w:t>שלום</w:t></w:r><w:del w:id="1" w:author="A"><w:r><w:rPr><w:rFonts w:ascii="Deleted Face"/></w:rPr><w:delText>gone</w:delText></w:r></w:del><w:r><w:rPr><w:rFonts w:ascii="Changed Face"/><w:rPrChange w:id="2" w:author="A"><w:rPr><w:rFonts w:ascii="Old Face"/></w:rPr></w:rPrChange></w:rPr><w:t>x</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`,
    ...extra,
  }
  return zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))
}

const face = (family: string, style: EmbedFace['style'], bytes: Uint8Array, stored = false) => ({
  family,
  style,
  bytes,
  stored,
})
const ON: FontEmbedSetting = { embed: true, scope: 'characters', families: null }
const OFF: FontEmbedSetting = { embed: false, scope: 'characters', families: null }
const text = (parts: Record<string, Uint8Array>, name: string) => strFromU8(parts[name])
/** byte equality (vitest's deep equality is slow on fonts) */
const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  !!a && !!b && Buffer.from(a).equals(Buffer.from(b))

describe('docx font uses', () => {
  it('the font uses resolve runs, styles, theme fonts and scripts', () => {
    const uses = docxFontUses(unzipSync(sampleDocx()))
    const of = (family: string) => uses.find((use) => use.family === family)?.text
    expect(of('Heading Face')).toEqual({ bold: 'Title' })
    expect(of('Test Sans')).toEqual({ regular: 'Abé', bold: 'Bold' })
    expect(of('Body Face')).toEqual({ italic: 'em' })
    expect(of('Body EA')).toEqual({ italic: '中文' })
    expect(of('Body CS')).toEqual({ regular: 'שלום' })
    expect(of('Changed Face')).toEqual({ regular: 'x' })
    expect(of('Deleted Face')).toBeUndefined()
    expect(of('Old Face')).toBeUndefined()
  })
})

describe('embedDocxFonts', () => {
  it('embedded docx fonts are obfuscated odttf parts with font keys', async () => {
    const out = unzipSync(
      await embedDocxFonts(
        sampleDocx(),
        [face('Test Sans', 'regular', REGULAR), face('Test Sans', 'bold', BOLD)],
        ON,
      ),
    )
    const odttf = Object.keys(out).filter((name) => name.endsWith('.odttf'))
    expect(odttf.sort()).toEqual(['word/fonts/font1.odttf', 'word/fonts/font2.odttf'])
    for (const name of odttf) {
      expect(isSfnt(out[name])).toBe(false)
      // only the first 32 bytes change
      const source = out[name].length === REGULAR.length ? REGULAR : BOLD
      expect(same(out[name].subarray(32), source.subarray(32))).toBe(true)
      expect(same(out[name].subarray(0, 32), source.subarray(0, 32))).toBe(false)
    }
    const table = parseFontTable(text(out, 'word/fontTable.xml'))
    const keys = Object.values(table.find((e) => e.name === 'Test Sans')!.embedded!).map(
      (ref) => ref.fontKey,
    )
    expect(keys).toHaveLength(2)
    for (const key of keys) expect(key).toMatch(/^\{[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/)
    expect(new Set(keys).size).toBe(2)
  })

  it('the font table, its relationships, content types and settings name each embedded face', async () => {
    const out = unzipSync(
      await embedDocxFonts(
        sampleDocx(),
        [
          face('Test Sans', 'regular', REGULAR),
          face('Test Sans', 'bold', BOLD),
          face('Test Serif', 'italic', ITALIC),
        ],
        ON,
      ),
    )
    const table = text(out, 'word/fontTable.xml')
    expect(table).toMatch(
      /<w:font w:name="Test Sans">(?:<w:\w+ w:val="\w+"\/>)+<w:embedRegular r:id="rId\d+" w:fontKey="\{[^"]+\}"\/><w:embedBold r:id=/,
    )
    expect(table).toMatch(
      /<w:font w:name="Test Serif">(?:<w:\w+ w:val="\w+"\/>)+<w:embedItalic r:id=/,
    )
    const rels = text(out, 'word/_rels/fontTable.xml.rels')
    expect(rels.match(/relationships\/font" Target="fonts\/font\d\.odttf"/g)).toHaveLength(3)
    const ct = text(out, '[Content_Types].xml')
    expect(ct).toContain(
      '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>',
    )
    expect(ct).toContain('PartName="/word/fontTable.xml"')
    expect(ct).toContain('PartName="/word/settings.xml"')
    expect(text(out, 'word/settings.xml')).toContain('<w:embedTrueTypeFonts/><w:saveSubsetFonts/>')
    const docRels = text(out, 'word/_rels/document.xml.rels')
    expect(docRels).toContain('relationships/fontTable" Target="fontTable.xml"')
    expect(docRels).toContain('relationships/settings" Target="settings.xml"')
    // the engine reads them back
    const parsed = await parseDocx(zipSync(out))
    expect(parsed.embeddedFonts?.map((f) => [f.family, f.bold, f.italic])).toEqual([
      ['Test Sans', false, false],
      ['Test Sans', true, false],
      ['Test Serif', false, true],
    ])
  })

  it('keeps replacement patterns in a family name as text', async () => {
    const out = unzipSync(
      await embedDocxFonts(sampleDocx(), [face("Cost $'000", 'regular', REGULAR)], ON),
    )
    const table = text(out, 'word/fontTable.xml')
    expect(table).toContain('<w:font w:name="Cost $&#39;000">')
    expect(table.match(/<\/w:fonts>/g)).toHaveLength(1)
  })

  it('an embedded docx font de-obfuscates back to the face that was written', async () => {
    const bytes = await embedDocxFonts(sampleDocx(), [face('Test Sans', 'regular', REGULAR)], ON)
    const out = unzipSync(bytes)
    const ref = parseFontTable(text(out, 'word/fontTable.xml'))[0].embedded!.regular!
    expect(same(deobfuscateOdttf(out['word/fonts/font1.odttf'], ref.fontKey), REGULAR)).toBe(true)
    expect(same(obfuscateOdttf(obfuscateOdttf(REGULAR, ref.fontKey!), ref.fontKey!), REGULAR)).toBe(
      true,
    )
    // the engine Docs opens with reads the same face
    const parsed = await parseDocx(bytes)
    expect(same(parsed.embeddedFonts![0].data, REGULAR)).toBe(true)
  })

  it('turning embedding off removes the font parts, relationships and settings', async () => {
    const embedded = await embedDocxFonts(
      sampleDocx(),
      [face('Test Sans', 'regular', REGULAR), face('Test Serif', 'italic', ITALIC)],
      ON,
    )
    const off = unzipSync(await embedDocxFonts(embedded, [], OFF))
    expect(Object.keys(off).filter((name) => name.endsWith('.odttf'))).toEqual([])
    expect(off['word/_rels/fontTable.xml.rels']).toBeUndefined()
    expect(text(off, 'word/fontTable.xml')).not.toMatch(/w:embed/)
    expect(text(off, '[Content_Types].xml')).not.toContain('odttf')
    expect(text(off, 'word/settings.xml')).not.toMatch(/embedTrueTypeFonts|saveSubsetFonts/)
    // unchecking one family drops only its slot
    const one = unzipSync(
      await embedDocxFonts(embedded, [face('Test Sans', 'regular', REGULAR, true)], ON),
    )
    expect(Object.keys(one).filter((name) => name.endsWith('.odttf'))).toHaveLength(1)
    expect(text(one, 'word/fontTable.xml')).not.toContain('w:embedItalic')
    expect(text(one, 'word/_rels/fontTable.xml.rels').match(/<Relationship\b/g)).toHaveLength(1)
    expect(readDocxFontEmbedding(zipSync(one)).setting).toEqual({
      embed: true,
      scope: 'characters',
      families: ['Test Sans'],
    })
  })

  it('a docx saved with an unchanged setting keeps every part byte-identical', async () => {
    const embedded = await embedDocxFonts(
      sampleDocx(),
      [face('Test Sans', 'regular', REGULAR), face('Test Sans', 'bold', BOLD)],
      ON,
    )
    const { setting, stored } = readDocxFontEmbedding(embedded)
    expect(stored.map((f) => [f.family, f.style])).toEqual([
      ['Test Sans', 'regular'],
      ['Test Sans', 'bold'],
    ])
    const again = await embedDocxFonts(
      embedded,
      stored.map((f) => ({ ...f, stored: true })),
      setting,
    )
    expect(again).toBe(embedded)
    // the parts too, when another part changed and the package is written again
    const before = unzipSync(embedded)
    const changed = await embedDocxFonts(
      embedded,
      [...stored.map((f) => ({ ...f, stored: true })), face('Test Serif', 'italic', ITALIC)],
      setting,
    )
    const after = unzipSync(changed)
    for (const name of ['word/fonts/font1.odttf', 'word/fonts/font2.odttf', 'word/document.xml'])
      expect(same(after[name], before[name])).toBe(true)
    // and a file without fonts that saves without embedding is left as it was
    const plain = sampleDocx()
    expect(await embedDocxFonts(plain, [face('Test Sans', 'regular', REGULAR)], OFF)).toBe(plain)
  })

  it('each scope maps to saveSubsetFonts, and Used slices to the GladOfficeFontScope variable', async () => {
    const settingsOf = async (scope: FontEmbedSetting['scope']) =>
      text(
        unzipSync(
          await embedDocxFonts(sampleDocx(), [face('Test Sans', 'regular', REGULAR)], {
            ...ON,
            scope,
          }),
        ),
        'word/settings.xml',
      )
    const glyphs = await settingsOf('characters')
    expect(glyphs).toContain('<w:saveSubsetFonts/>')
    expect(glyphs).not.toContain('GladOfficeFontScope')
    const font = await settingsOf('font')
    expect(font).toContain('<w:embedTrueTypeFonts/>')
    expect(font).not.toMatch(/saveSubsetFonts|GladOfficeFontScope/)
    const slices = await settingsOf('slices')
    expect(slices).not.toContain('saveSubsetFonts')
    expect(slices).toContain(
      '<w:docVars><w:docVar w:name="GladOfficeFontScope" w:val="slices"/></w:docVars>',
    )
    // turning embedding off drops the variable and the w:docVars it made
    const sliced = await embedDocxFonts(sampleDocx(), [face('Test Sans', 'regular', REGULAR)], {
      ...ON,
      scope: 'slices',
    })
    expect(text(unzipSync(await embedDocxFonts(sliced, [], OFF)), 'word/settings.xml')).not.toMatch(
      /docVar/,
    )
    // another program's variables stay
    const own = sampleDocx({
      'word/settings.xml': `${DECL}<w:settings xmlns:w="${W}"><w:compat/><w:docVars><w:docVar w:name="Client" w:val="A"/></w:docVars><w:rsids/></w:settings>`,
      'word/_rels/document.xml.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/settings" Target="settings.xml"/></Relationships>`,
    })
    const both = text(
      unzipSync(
        await embedDocxFonts(own, [face('Test Sans', 'regular', REGULAR)], {
          ...ON,
          scope: 'slices',
        }),
      ),
      'word/settings.xml',
    )
    expect(both).toContain(
      '<w:docVars><w:docVar w:name="Client" w:val="A"/><w:docVar w:name="GladOfficeFontScope" w:val="slices"/></w:docVars><w:rsids/>',
    )
  })

  it('a docx reopens with the scope it was saved with', async () => {
    for (const scope of ['font', 'slices', 'characters'] as const) {
      const saved = await embedDocxFonts(sampleDocx(), [face('Test Sans', 'regular', REGULAR)], {
        ...ON,
        scope,
      })
      expect(readDocxFontEmbedding(saved).setting.scope, scope).toBe(scope)
      // saved again unchanged: the same bytes
      const { setting, stored } = readDocxFontEmbedding(saved)
      expect(
        await embedDocxFonts(
          saved,
          stored.map((f) => ({ ...f, stored: true })),
          setting,
        ),
      ).toBe(saved)
    }
  })

  it('reads a docx without a setting as the default', () => {
    expect(readDocxFontEmbedding(sampleDocx())).toEqual({
      setting: { embed: false, scope: 'characters', families: null },
      stored: [],
    })
  })

  it.skipIf(!xmllintAvailable())(
    'the written docx validates against the WordprocessingML schema',
    async () => {
      const base = sampleDocx({
        'word/settings.xml': `${DECL}<w:settings xmlns:w="${W}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:compat/></w:settings>`,
        'word/_rels/document.xml.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/theme" Target="theme/theme1.xml"/><Relationship Id="rId3" Type="${R}/settings" Target="settings.xml"/></Relationships>`,
      })
      const out = await embedDocxFonts(
        base,
        [face('Test Sans', 'regular', REGULAR), face('Test Sans', 'boldItalic', BOLD)],
        { embed: true, scope: 'characters', families: ['Test Sans'] },
      )
      const settings = text(unzipSync(out), 'word/settings.xml')
      expect(settings).toContain(
        '<w:zoom w:percent="100"/><w:embedTrueTypeFonts/><w:saveSubsetFonts/><w:defaultTabStop',
      )
      // the fixture's theme holds only its fonts
      const problems = await validateOoxml(out)
      expect(problems.filter((p) => p.part !== 'word/theme/theme1.xml')).toEqual([])
      // Used slices: the variable in w:docVars, after w:compat
      const sliced = await embedDocxFonts(base, [face('Test Sans', 'regular', REGULAR)], {
        embed: true,
        scope: 'slices',
        families: ['Test Sans'],
      })
      expect(text(unzipSync(sliced), 'word/settings.xml')).toContain('<w:compat/><w:docVars>')
      const sliceProblems = await validateOoxml(sliced)
      expect(sliceProblems.filter((p) => p.part !== 'word/theme/theme1.xml')).toEqual([])
    },
  )
})

describe('a new document saved with its settings edited', () => {
  it('a new docx saved with Used slices and Mirror margins keeps mode 15 and one settings part', async () => {
    // both writers reuse the blank document's settings part (docs-word-fidelity.md, 17;
    // review P3 of fix/font-embed-office-b37)
    const blank = await buildBlankDocx()
    const edited = await saveDocx(await parseDocx(blank), [{ kind: 'original', docxIndex: 0 }], {
      mirrorMargins: true,
    })
    const slices: FontEmbedSetting = { embed: true, scope: 'slices', families: null }
    const saved = await embedDocxFonts(edited, [face('Carlito', 'regular', REGULAR)], slices)
    expect(readDocxFontEmbedding(saved).setting).toMatchObject({ embed: true, scope: 'slices' })
    const parts = unzipSync(saved)
    const settings = text(parts, 'word/settings.xml')
    expect(settings).toMatch(/<w:compatSetting w:name="compatibilityMode"[^>]* w:val="15"\/>/)
    expect(settings).toMatch(/<w:mirrorMargins\/>/)
    expect(settings).toMatch(/<w:embedTrueTypeFonts\/>/)
    const rels = text(parts, 'word/_rels/document.xml.rels')
    expect(rels.match(/relationships\/settings"/g)).toHaveLength(1)
    const types = text(parts, '[Content_Types].xml')
    expect(types.match(/PartName="\/word\/settings\.xml"/g)).toHaveLength(1)
    expect(Object.keys(parts).filter((name) => /settings/i.test(name))).toEqual([
      'word/settings.xml',
    ])
  })
})
