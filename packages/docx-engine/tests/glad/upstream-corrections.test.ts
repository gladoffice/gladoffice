// SPDX-License-Identifier: Apache-2.0
// Faults of upstream's engine that src/glad corrects with a one-line hook (UPSTREAM.md, docx-engine).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { bibliographyEntries, buildBlankDocx, parseDocx, saveDocx } from '../../src/index'
import * as decoders from '../../src/glad/image-decoders'
import { withoutWatermark } from '../../src/glad/hf-part'
import { splitXmlChildren } from '../../src/generate'
import * as metafile from '../../src/metafile'
import { parseSdtBlock } from '../../src/parse-sdt'
import { applyTrackedChangesXml, resolvePropChangeXml } from '../../src/revision-xml'
import { buildDocx } from '../helpers/build-docx'

const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`

it('a new document names GladOffice as its application, without a person', async () => {
  const zip = await JSZip.loadAsync(await buildBlankDocx({ wordDefaults: true }))
  const app = await zip.file('docProps/app.xml')!.async('string')
  expect(app).toContain('<Application>GladOffice</Application>')
  for (const name of Object.keys(zip.files).filter((n) => n.endsWith('.xml')))
    expect(await zip.file(name)!.async('string'), name).not.toMatch(/GenOffice|dc:creator/)
})

it('accepting a table whose every row is deleted leaves no table without rows', () => {
  const row = '<w:tr><w:trPr><w:del w:id="1" w:author="A"/></w:trPr><w:tc><w:p/></w:tc></w:tr>'
  const table = `<w:tbl><w:tblPr/><w:tblGrid/>${row}</w:tbl>`
  const { xml } = applyTrackedChangesXml(`<w:body>${p('a')}${table}${p('b')}</w:body>`, 'accept')
  expect(xml).toBe(`<w:body>${p('a')}${p('b')}</w:body>`)
})

it('an empty paragraph with attributes in a control keeps the bookmark after it', () => {
  const sdt =
    '<w:sdt><w:sdtPr/><w:sdtContent><w:bookmarkStart w:id="1" w:name="who"/>' +
    '<w:p w:rsidR="00000001"/><w:bookmarkEnd w:id="1"/></w:sdtContent></w:sdt>'
  const block = parseSdtBlock(sdt)!
  expect(block.pXml).toBe('<w:p w:rsidR="00000001"/>')
  expect(block.shell.closeXml).toBe('<w:bookmarkEnd w:id="1"/></w:sdtContent></w:sdt>')
})

it('a SET field shows nothing beside text, whether its result has the bookmark or not', async () => {
  const set = (result: string) =>
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> SET Rate 7 </w:instrText></w:r>' +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
  const run = '<w:r><w:t>7</w:t></w:r>'
  const marked = `<w:bookmarkStart w:id="0" w:name="Rate"/>${run}<w:bookmarkEnd w:id="0"/>`
  for (const result of [run, marked]) {
    const doc = await parseDocx(
      await buildDocx({ bodyXml: `<w:p><w:r><w:t>Rate:</w:t></w:r>${set(result)}</w:p>` }),
    )
    const [label, field] = doc.blocks[0]!.runs!
    expect(label!.text + field!.text.replace(/\u200b/g, '')).toBe('Rate:')
    // an edit beside it writes the field back with its result
    const runs = [{ ...label!, text: 'New rate:' }, field!]
    const saved = await JSZip.loadAsync(
      await saveDocx(doc, [
        {
          kind: 'generated',
          block: { type: 'paragraph', runs },
          docxIndex: 0,
          opened: { type: 'paragraph', runs: doc.blocks[0]!.runs! },
        },
      ]),
    )
    const xml = await saved.file('word/document.xml')!.async('string')
    const back = xml.slice(xml.indexOf('"separate"'), xml.indexOf('"end"'))
    expect(back.match(/<w:t\b[^>]*>7<\/w:t>/g)).toHaveLength(1)
    expect(back.includes('w:name="Rate"')).toBe(result === marked)
    expect(xml).not.toContain('\u200b')
  }
})

describe('a watermark taken out of a header', () => {
  const mark = '<w:r><w:pict><v:shape><v:textpath string="DRAFT"/></v:shape></w:pict></w:r>'
  const blocks = (xml: string) => splitXmlChildren(xml)
  const xmlOf = (list: ReturnType<typeof blocks>) => list.map((b) => b.xml).join('')

  it('leaves the text that stands in its paragraph', () => {
    const text = '<w:r><w:t>Page header</w:t></w:r>'
    expect(xmlOf(withoutWatermark(blocks(`<w:p>${text}${mark}</w:p>`), true))).toBe(
      `<w:p>${text}</w:p>`,
    )
  })

  it('leaves a paragraph in a part that would hold nothing', () => {
    expect(xmlOf(withoutWatermark(blocks(`<w:p>${mark}</w:p>`), true))).toBe('<w:p/>')
    expect(withoutWatermark(blocks(`<w:p>${mark}</w:p>`), false)).toEqual([])
  })
})

it('new drawing ids in a header part in a folder of its own stay as written', async () => {
  const picture =
    '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="7" name="P"/>' +
    '</wp:inline></w:drawing></w:r></w:p>'
  const zip = await JSZip.loadAsync(
    await buildDocx({ bodyXml: p('body') + picture, headerXml: p('top') }),
  )
  const header = await zip.file('word/header1.xml')!.async('string')
  zip.remove('word/header1.xml')
  const moved = header.replace(p('top'), picture)
  zip.file('word/bands/header1.xml', moved)
  for (const part of ['[Content_Types].xml', 'word/_rels/document.xml.rels'])
    zip.file(
      part,
      (await zip.file(part)!.async('string')).replace('header1.xml', 'bands/header1.xml'),
    )
  const doc = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
  const saved = await saveDocx(doc, [
    { kind: 'generated', block: { type: 'paragraph', runs: [{ text: 'new' }] } },
    ...doc.blocks
      .filter((b) => !b.hidden && b.docxIndex !== null)
      .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
  ])
  const out = await JSZip.loadAsync(saved)
  expect(await out.file('word/bands/header1.xml')!.async('string')).toBe(moved)
})

it('the light copies of the metafile checks agree with the decoder', () => {
  expect(decoders.MAX_METAFILE_RASTER_PX).toBe(metafile.MAX_METAFILE_RASTER_PX)
  for (const mime of ['image/x-emf', 'image/wmf', 'image/emz', 'image/png', undefined])
    expect(decoders.isMetafileMime(mime), mime).toBe(metafile.isMetafileMime(mime))
})

const NOTE_REF = '<w:r><w:footnoteReference w:id="2"/></w:r>'
const MATH = '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>'
const field = (code: string, result = '') =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r>${
    result && `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${result}</w:t></w:r>`
  }<w:r><w:fldChar w:fldCharType="end"/></w:r>`

it.each([
  ['a note reference', NOTE_REF],
  ['an equation', MATH],
  ['an index entry', field('XE "Term"')],
  ['a cross-reference', field('REF there \\h', 'there')],
])('a link around %s is read with it and written again', async (_, inner) => {
  const link = `<w:hyperlink w:anchor="x">${inner}</w:hyperlink>`
  const doc = await parseDocx(
    await buildDocx({ bodyXml: `<w:p><w:r><w:t>See </w:t></w:r>${link}</w:p>` }),
  )
  const runs = doc.blocks[0]!.runs!
  expect(runs.map((run) => run.link?.href)).toEqual([undefined, '#x'])
  const saved = await saveDocx(doc, [{ kind: 'generated', block: { type: 'paragraph', runs } }])
  const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  expect(xml.match(/<w:hyperlink w:anchor="x">/g)).toHaveLength(1)
})

it('a table row with fewer cells than the widest ends in grid space', async () => {
  const row = (n: number) => `<w:tr>${`<w:tc>${p('c')}</w:tc>`.repeat(n)}</w:tr>`
  const doc = await parseDocx(
    await buildDocx({ bodyXml: `<w:tbl><w:tblPr/><w:tblGrid/>${row(3)}${row(1)}</w:tbl><w:p/>` }),
  )
  expect(doc.blocks[0]!.table!.rows[1]).toEqual([
    expect.objectContaining({ paras: ['c'] }),
    { paras: [], gridGap: true, colSpan: 2 },
  ])
})

it('numId 0 takes a paragraph out of its list, and the list indent with it', async () => {
  const list =
    '<w:pPr><w:pStyle w:val="L"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr></w:pPr>'
  const doc = await parseDocx(
    await buildDocx({
      bodyXml: `<w:p>${list}<w:r><w:t>out</w:t></w:r></w:p>`,
      stylesXml:
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:style w:type="paragraph" w:styleId="L"><w:name w:val="L"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:style></w:styles>',
    }),
  )
  const { indentLeft, indentFirstLine } = doc.blocks[0]!.format!
  expect([indentLeft, indentFirstLine]).toEqual([0, 0])
})

it('the name of a corporate author ends with a stop in an APA bibliography line', () => {
  const [line] = bibliographyEntries(
    [{ tag: 'L', type: 'Book', author: 'Lee', title: 'Notes', year: '2026' }],
    'apa',
  )
  expect(line!.map((part) => part.text).join('')).toBe('Lee. (2026). Notes.')
})

it('a bibliography by author takes the order it is given, and a numbered one keeps its numbers', () => {
  const sources = ['Zetterlund', 'Ångström', '王芳', 'Öberg', '安琪'].map((author) => ({
    tag: author,
    type: 'Book' as const,
    author,
    title: 'T',
    year: '2026',
  }))
  const names = (...args: [Parameters<typeof bibliographyEntries>[1], string[]?, string?]) => {
    const [style, cited, lang] = args
    const compare = lang ? new Intl.Collator(lang).compare : undefined
    return bibliographyEntries(sources, style, cited, compare).map(
      ([first]) => /^(?:\[\d\] )?[^.,]+/.exec(first!.text)![0],
    )
  }
  expect(names('apa')).toEqual(['Ångström', 'Öberg', 'Zetterlund', '安琪', '王芳'])
  expect(names('apa', [], 'sv').slice(0, 3)).toEqual(['Zetterlund', 'Ångström', 'Öberg'])
  expect(names('mla', [], 'zh').slice(0, 2)).toEqual(['安琪', '王芳'])
  const numbered = ['[1] 王芳', '[2] Öberg', '[3] Zetterlund', '[4] Ångström', '[5] 安琪']
  expect(names('ieee', ['王芳', 'Öberg'], 'sv')).toEqual(numbered)
})

it.each(['SET DCN "x"', 'ASK b "q"', 'FILLIN "q"', 'NEXT', '=1+1', 'DOCVARIABLE v'])(
  'an edit beside a field without a result writes it once: %s',
  async (code) => {
    const doc = await parseDocx(
      await buildDocx({ bodyXml: `<w:p><w:r><w:t>ab</w:t></w:r>${field(code)}</w:p>` }),
    )
    const runs = (doc.blocks[0]!.runs ?? []).map((r, i) => (i ? r : { ...r, text: 'new' }))
    if (!runs.length) return // protected: written as it is
    const saved = await JSZip.loadAsync(
      await saveDocx(doc, [
        { kind: 'generated', docxIndex: 0, block: { type: 'paragraph', runs } },
      ]),
    )
    const xml = await saved.file('word/document.xml')!.async('string')
    expect(xml).toContain('new')
    expect(xml.match(/<w:instrText/g)).toHaveLength(1)
  },
)

it('typing in a run with a gradient fill keeps the gradient', async () => {
  const fill =
    '<w14:textFill><w14:gradFill><w14:gsLst><w14:gs w14:pos="0"><w14:srgbClr w14:val="FF0000"/></w14:gs>' +
    '<w14:gs w14:pos="100000"><w14:srgbClr w14:val="0000FF"/></w14:gs></w14:gsLst><w14:lin w14:ang="0" w14:scaled="0"/></w14:gradFill></w14:textFill>'
  const doc = await parseDocx(
    await buildDocx({ bodyXml: `<w:p><w:r><w:rPr><w:b/>${fill}</w:rPr><w:t>ab</w:t></w:r></w:p>` }),
  )
  const [run] = doc.blocks[0]!.runs!
  const write = async (now: object) => {
    const block = { type: 'paragraph' as const, runs: [{ ...run!, text: 'new', ...now }] }
    const saved = await saveDocx(doc, [{ kind: 'generated', docxIndex: 0, block }])
    return (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  }
  expect(await write({})).toContain(`<w:rPr><w:b/>${fill}</w:rPr><w:t xml:space="preserve">new`)
  // a colour picked over it takes its place, as in Word
  expect(await write({ color: '00FF00' })).not.toContain('gradFill')
})

it('the mark of a cell paragraph moved here says so, an inserted one does not', async () => {
  const by = 'w:id="7" w:author="Ann" w:date="2026-01-01T00:00:00Z"'
  const cell = (tag: string) =>
    `<w:tc><w:p><w:pPr><w:rPr><w:${tag} ${by}/></w:rPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p></w:tc>`
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: `<w:tbl><w:tr>${cell('moveTo')}${cell('ins')}</w:tr></w:tbl>` }),
  )
  const ann = { author: 'Ann', date: '2026-01-01T00:00:00Z', id: '7' }
  const marks = parsed.blocks[0]!.table!.rows[0]!.map((c) => c.richParas![0]!.paraMarkIns)
  expect(marks).toEqual([{ ...ann, move: '' }, ann])
})

it('rejecting a property change keeps the old properties in front of a marker that stays', () => {
  const by = 'w:id="1" w:author="A"'
  const shade = '<w:shd w:val="clear" w:fill="FF0000"/>'
  for (const now of ['', shade]) {
    const change = `<w:tcPrChange ${by}><w:tcPr><w:noWrap/></w:tcPr></w:tcPrChange>`
    const cell = `<w:tcPr>${now}<w:cellIns ${by}/>${change}</w:tcPr>`
    expect(resolvePropChangeXml(cell, 'w:tcPrChange', 'reject')).toBe(
      `<w:tcPr><w:noWrap/><w:cellIns ${by}/></w:tcPr>`,
    )
  }
  // Word repeats the pending marker in the old properties, and the schema allows one
  const merge = (id: number) => `<w:cellMerge w:id="${id}" w:author="A" w:vMerge="rest"/>`
  const old = `<w:tcPrChange ${by}><w:tcPr><w:noWrap/>${merge(4)}</w:tcPr></w:tcPrChange>`
  for (const marker of ['', merge(2)])
    expect(
      resolvePropChangeXml(`<w:tcPr>${shade}${marker}${old}</w:tcPr>`, 'w:tcPrChange', 'reject'),
    ).toBe(`<w:tcPr><w:noWrap/>${marker}</w:tcPr>`)
  // both settled at once: the old properties do not go with the marker
  const change = `<w:trPrChange ${by}><w:trPr><w:tblHeader/></w:trPr></w:trPrChange>`
  for (const now of ['', '<w:cantSplit/>']) {
    const row = `<w:tbl><w:tr><w:trPr>${now}<w:del ${by}/>${change}</w:trPr><w:tc/></w:tr></w:tbl>`
    expect(applyTrackedChangesXml(row, 'reject').xml).toContain('<w:trPr><w:tblHeader/></w:trPr>')
  }
})
