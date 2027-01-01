// SPDX-License-Identifier: Apache-2.0
// Font embedding from the command line (docs/spec/font-embedding.md, 6): --embed-fonts and
// the `fonts` field of docs read, slides read and design read.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import JSZip from 'jszip'
import { unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { docFontsOf } from '@gladoffice/artboard/export/glad-fonts'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import { embedDocxFonts, readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { FONT_EMBED_SCOPES, type EmbedFontRow, type FontUse } from '@gladoffice/platform/font-embed'
import { parseArgs } from '../src/args'
import { embedFontsFlag } from '../src/embed-fonts'
import { embedFontsInto, readFileFonts } from '../src/formats/font-embed'
import { run, tempDir } from './helpers'

// the core decides the statuses; here every family the file embeds is stored, Lora is hosted
vi.mock('@gladoffice/fonts/embed', async () => {
  const { replacedFonts } = await vi.importActual<typeof import('@gladoffice/fonts/substitution')>(
    '@gladoffice/fonts/substitution',
  )
  const fontEmbedRows = async (
    uses: FontUse[],
    stored: { family: string }[],
  ): Promise<EmbedFontRow[]> =>
    uses.map((use) => {
      const isStored = stored.some((face) => face.family === use.family)
      const status = isStored ? 'stored' : use.family === 'Lora' ? 'hosted' : 'missing'
      return {
        family: use.family,
        status,
        selectable: status !== 'missing',
        checked: status !== 'missing',
        star: false,
        styles: Object.keys(use.text) as EmbedFontRow['styles'],
      }
    })
  return {
    fontEmbedRows,
    unavailableFonts: async (uses: FontUse[], stored: { family: string }[]) =>
      replacedFonts(await fontEmbedRows(uses, stored)),
    // a face for every family and style the text uses (the real core subsets the hosted files),
    // its characters after the header in UTF-8, standing in for the glyphs a cut keeps
    embedFaces: async (uses: FontUse[]) => ({
      faces: uses.flatMap((use) =>
        (Object.keys(use.text) as EmbedFontRow['styles']).map((style) => ({
          family: use.family,
          style,
          bytes: Uint8Array.from([...FACE, ...new TextEncoder().encode(use.text[style])]),
          stored: false,
        })),
      ),
      kept: [],
    }),
  }
})

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

/** a sfnt-looking face: TrueType magic and padding */
const FACE = Uint8Array.from([0, 1, 0, 0, ...new Array(60).fill(7)])

/** the corpus docx with a Lora run, an embedded Gelasio face and embedding on */
async function docxWithFonts(path: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(DOCX))
  const document = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    document.replace(
      '</w:body>',
      '<w:p><w:r><w:rPr><w:rFonts w:ascii="Lora" w:hAnsi="Lora"/><w:b/></w:rPr><w:t>Bold Lora</w:t></w:r>' +
        '<w:r><w:rPr><w:rFonts w:ascii="Gelasio"/></w:rPr><w:t>Kept</w:t></w:r></w:p></w:body>',
    ),
  )
  // the corpus file has no settings part; the reader looks only at its two toggles
  zip.file(
    'word/settings.xml',
    '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:embedTrueTypeFonts/><w:saveSubsetFonts/></w:settings>',
  )
  zip.file(
    'word/fontTable.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<w:font w:name="Gelasio"><w:embedRegular r:id="rIdF1" w:fontKey="{00000000-0000-0000-0000-000000000000}"/></w:font>' +
      '<w:font w:name="Lora"/></w:fonts>',
  )
  zip.file(
    'word/_rels/fontTable.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/></Relationships>',
  )
  zip.file('word/fonts/font1.odttf', FACE)
  writeFileSync(path, await zip.generateAsync({ type: 'uint8array' }))
  return path
}

describe('--embed-fonts', () => {
  it('all is the default choice, a list names the families, absent keeps the stored setting', () => {
    const flag = (...argv: string[]) => embedFontsFlag(parseArgs(argv))
    expect(flag('--embed-fonts', 'all')).toEqual({
      embed: true,
      scope: 'characters',
      families: null,
    })
    expect(flag('--embed-fonts')).toEqual({ embed: true, scope: 'characters', families: null })
    expect(flag('--embed-fonts', 'Lora, Inter,Lora')).toEqual({
      embed: true,
      scope: 'characters',
      families: ['Lora', 'Inter'],
    })
    expect(flag()).toBeUndefined()
    expect(() => flag('--embed-fonts', ' , ')).toThrow(/comma-separated/)
  })

  it('convert --embed-fonts all writes the hosted fonts into the docx', async () => {
    const dir = tempDir()
    const source = join(dir, 'in.md')
    writeFileSync(source, '# Title\n\nSome **bold** text.\n')
    const out = join(dir, 'out.docx')
    const r = await run(['convert', source, out, '--embed-fonts', 'all'])
    expect(r.code, r.stderr).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const settings = await zip.file('word/settings.xml')!.async('string')
    expect(settings).toContain('<w:embedTrueTypeFonts')
    const table = await zip.file('word/fontTable.xml')!.async('string')
    expect(table).toMatch(/<w:embed(?:Regular|Bold) [^>]*w:fontKey=/)
    // Word draws East Asian text with an embedded face only under an East Asian charset
    for (const entry of table.match(/<w:font\b[\s\S]*?<\/w:font>/g) ?? [])
      if (entry.includes('<w:embed')) expect(entry).toMatch(/<w:charset w:val="[0-9A-F]{2}"\/>/)
    expect(Object.keys(zip.files).filter((name) => name.endsWith('.odttf')).length).toBeGreaterThan(
      0,
    )
  })

  it('create --embed-fonts embeds the fonts of a new document and deck', async () => {
    const dir = tempDir()
    const md = join(dir, 'a.md')
    writeFileSync(md, '# Title\n\ntext\n')
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'addElement',
          target: { slide: 0 },
          kind: 'textbox',
          offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
          paragraphs: [{ runs: [{ text: 'Hi', fontFamily: 'Lora' }] }],
        },
      ]),
    )
    for (const [type, from, file] of [
      ['docx', '--from', md],
      ['pptx', '--ops', ops],
    ]) {
      const out = join(dir, `new.${type}`)
      const args = ['create', '--type', type!, from!, file!, '--embed-fonts', '--out', out]
      const r = await run([...args, '--json'])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.fonts.embedded.length).toBeGreaterThan(0)
      const zip = unzipSync(readFileSync(out))
      expect(Object.keys(zip).some((name) => /\/fonts\//.test(name))).toBe(true)
    }
  })

  it("a docx run's East Asian font is embedded with its charset when its ascii font differs", async () => {
    const zip = await JSZip.loadAsync(readFileSync(DOCX))
    const document = await zip.file('word/document.xml')!.async('string')
    zip.file(
      'word/document.xml',
      document.replace(
        '</w:body>',
        '<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Noto Sans TC"/><w:lang w:eastAsia="zh-TW"/></w:rPr><w:t>Ab 中文</w:t></w:r></w:p></w:body>',
      ),
    )
    const out = await embedFontsInto(
      await zip.generateAsync({ type: 'uint8array' }),
      'docx',
      { embed: true, scope: 'characters', families: null },
      { warn: () => {} },
    )
    expect(out.embedded).toContain('Noto Sans TC')
    const table = new TextDecoder().decode(unzipSync(out.bytes)['word/fontTable.xml'])
    const entry = /<w:font w:name="Noto Sans TC">[\s\S]*?<\/w:font>/.exec(table)?.[0]
    expect(entry).toContain('<w:charset w:val="88"/>')
    const face = readDocxFontEmbedding(out.bytes).stored.find((f) => f.family === 'Noto Sans TC')
    expect(new TextDecoder().decode(face?.bytes.subarray(FACE.length))).toBe('中文')
  })

  it("a docx's one walk of the runs gives the faces' characters and the writer's charsets", async () => {
    const zip = await JSZip.loadAsync(readFileSync(DOCX))
    const document = await zip.file('word/document.xml')!.async('string')
    zip.file(
      'word/document.xml',
      document.replace(
        '</w:body>',
        '<w:p><w:r><w:rPr><w:rFonts w:eastAsia="Noto Sans JP"/></w:rPr><w:t>かな</w:t></w:r></w:p></w:body>',
      ),
    )
    const file = await readFileFonts(await zip.generateAsync({ type: 'uint8array' }), 'docx')
    expect(file.uses.map((use) => use.family)).toContain('Noto Sans JP')
    expect(file.charsets?.get('noto sans jp')).toBe('80')
  })
})

describe('fonts that will be replaced (font-embedding.md, 10)', () => {
  it('convert warns fonts_replaced with the families and their stand-ins', async () => {
    const dir = tempDir()
    const zip = await JSZip.loadAsync(readFileSync(await docxWithFonts(join(dir, 'fonts.docx'))))
    const document = await zip.file('word/document.xml')!.async('string')
    zip.file(
      'word/document.xml',
      document.replace(
        '</w:body>',
        '<w:p><w:r><w:rPr><w:rFonts w:ascii="Nowhere Sans"/></w:rPr><w:t>Gone</w:t></w:r></w:p></w:body>',
      ),
    )
    const source = join(dir, 'in.docx')
    writeFileSync(source, await zip.generateAsync({ type: 'uint8array' }))
    const replacedIn = async (out: string) => {
      const r = await run(['convert', source, join(dir, out), '--json'])
      expect(r.code, r.stdout).toBe(0)
      return (r.json().warnings as { code: string; message: string }[] | undefined)?.find(
        (w) => w.code === 'fonts_replaced',
      )
    }
    const warning = await replacedIn('out.html')
    expect(warning?.message).toContain('Nowhere Sans → a similar font')
    // hosted and stored families are available
    expect(warning?.message).not.toMatch(/Lora|Gelasio/)
    // a text file keeps no face, so nothing is replaced in it
    expect(await replacedIn('out.txt')).toBeUndefined()
  })

  it('a .glad folder still converts: the check never fails a conversion', async () => {
    const dir = tempDir()
    const doc = createDocument({ name: 'Folder', width: 400, height: 300 })
    doc.pages[0]!.elements = [createText({ text: 'Hi', fontFamily: 'Nowhere Sans' })]
    const folder = join(dir, 'Folder.glad')
    for (const [name, bytes] of Object.entries(unzipSync(await writeGlad(doc)))) {
      mkdirSync(dirname(join(folder, name)), { recursive: true })
      writeFileSync(join(folder, name), bytes)
    }
    const r = await run(['convert', folder, join(dir, 'out.html'), '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
  })
})

describe('fonts in reads', () => {
  it('docs read lists the fonts with their embedding status', async () => {
    const docx = await docxWithFonts(join(tempDir(), 'fonts.docx'))
    const r = await run(['docs', 'read', docx, '--json'])
    expect(r.code, r.stderr).toBe(0)
    const fonts = r.json().detail.fonts
    expect(fonts.setting).toEqual({ embed: true, scope: 'characters', families: ['Gelasio'] })
    expect(fonts.families).toEqual(
      expect.arrayContaining([
        { family: 'Lora', status: 'hosted', embedded: false },
        { family: 'Gelasio', status: 'stored', embedded: true },
      ]),
    )
  })

  it('reads each scope from the Word settings written by Docs', async () => {
    const docx = new Uint8Array(readFileSync(DOCX))
    const face = {
      family: 'Test Sans',
      style: 'regular' as const,
      bytes: new Uint8Array(readFileSync(join(REPO, 'packages/ui/src/fonts/Carlito-Regular.ttf'))),
      stored: false,
    }
    for (const scope of FONT_EMBED_SCOPES) {
      const bytes = await embedDocxFonts(docx, [face], { embed: true, scope, families: null })
      const file = await readFileFonts(bytes, 'docx')
      expect(file.setting).toEqual({ embed: true, scope, families: ['Test Sans'] })
    }
  })

  it("a docx's runs give each family's characters per style", async () => {
    const docx = await docxWithFonts(join(tempDir(), 'uses.docx'))
    const file = await readFileFonts(new Uint8Array(readFileSync(docx)), 'docx')
    expect(file.uses.find((use) => use.family === 'Lora')?.text.bold).toBe('BoldLra')
    expect(file.stored).toEqual([{ family: 'Gelasio', style: 'regular', bytes: FACE }])
  })

  it("a pptx's embedded font list and its runs are read", async () => {
    const zip = new JSZip()
    const presentation =
      '<p:presentation xmlns:p="p" embedTrueTypeFonts="1"><p:notesSz cx="1" cy="1"/>' +
      '<p:embeddedFontLst><p:embeddedFont><p:font typeface="Lora"/><p:regular r:id="rId9"/></p:embeddedFont></p:embeddedFontLst></p:presentation>'
    zip.file('ppt/presentation.xml', presentation)
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      '<Relationships><Relationship Id="rId9" Target="fonts/font1.fntdata"/></Relationships>',
    )
    // an EOT header: EOTSize, FontDataSize, Version, Flags, then the payload at the end
    const eot = new Uint8Array(16 + FACE.length)
    const view = new DataView(eot.buffer)
    view.setUint32(0, eot.length, true)
    view.setUint32(4, FACE.length, true)
    view.setUint32(8, 0x00020001, true)
    eot.set(FACE, 16)
    zip.file('ppt/fonts/font1.fntdata', eot)
    zip.file(
      'ppt/theme/theme1.xml',
      '<a:theme><a:majorFont><a:latin typeface="Inter"/></a:majorFont><a:minorFont><a:latin typeface="Lora"/></a:minorFont></a:theme>',
    )
    zip.file(
      'ppt/slides/slide1.xml',
      '<p:sld><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><a:r><a:t>Title</a:t></a:r></p:sp>' +
        '<p:sp><a:r><a:rPr i="1"/><a:t>body</a:t></a:r></p:sp></p:sld>',
    )
    const file = await readFileFonts(await zip.generateAsync({ type: 'uint8array' }), 'pptx')
    expect(file.setting).toEqual({ embed: true, scope: 'font', families: ['Lora'] })
    expect(file.stored).toEqual([{ family: 'Lora', style: 'regular', bytes: FACE }])
    expect(file.uses).toEqual([
      { family: 'Inter', text: { regular: 'Title' } },
      { family: 'Lora', text: { italic: 'body' } },
    ])
    zip.file(
      'ppt/presentation.xml',
      presentation.replace('embedTrueTypeFonts="1"', 'embedTrueTypeFonts="1" saveSubsetFonts="1"'),
    )
    const withCharacters = await readFileFonts(
      await zip.generateAsync({ type: 'uint8array' }),
      'pptx',
    )
    expect(withCharacters.setting.scope).toBe('characters')

    zip.file('ppt/presentation.xml', presentation)
    zip.file(
      'docProps/custom.xml',
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
        '<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="GladOfficeFontScope"><vt:lpwstr>slices</vt:lpwstr></property></Properties>',
    )
    const withSlices = await readFileFonts(await zip.generateAsync({ type: 'uint8array' }), 'pptx')
    expect(withSlices.setting).toEqual({ embed: true, scope: 'slices', families: ['Lora'] })
  })

  it("a .glad's fonts field and its texts are read from its page files", async () => {
    const doc = createDocument({ name: 'Fonts', width: 400, height: 300 })
    doc.pages[0]!.elements = [
      createText({ id: 't1', text: 'Hi', fontFamily: 'Lora', fontWeight: 700 }),
      createText({ id: 't2', text: 'Yo' }),
    ]
    doc.fonts = docFontsOf({ embed: true, scope: 'slices', families: null }, [
      { family: 'Lora', style: 'bold', bytes: FACE, stored: false },
    ])
    const bytes = await writeGlad(doc)
    expect(Object.keys(unzipSync(bytes))).toContain(`pages/${doc.pages[0]!.id}.json`)
    const file = await readFileFonts(bytes, 'glad')
    expect(file.setting).toEqual({ embed: true, scope: 'slices', families: null })
    expect(file.embedded).toEqual(['Lora'])
    expect(file.stored).toEqual([{ family: 'Lora', style: 'bold', bytes: FACE }])
    expect(file.uses).toEqual([
      { family: 'Lora', text: { bold: 'Hi' } },
      { family: 'Inter', text: { regular: 'Yo' } },
    ])
  })
})
