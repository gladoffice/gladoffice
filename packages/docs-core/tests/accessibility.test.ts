// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part A: what the checker finds, and that every fix and
// setAltText is an undoable edit the saved file holds.
import { beforeAll, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, type ParsedDocFull } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import {
  altOfNode,
  checkAccessibility,
  meetsPdfUa,
  type AccessibilityInput,
} from '../src/accessibility'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { executeOps, type Op } from '../src/ai/ops'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'
import { applySectPrRewrites } from '../src/editor/section-save'

beforeAll(() => loadMoreOps())

const r = (text: string, rPr = '') =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
const p = (runs: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}</w:p>`
const heading = (level: number, text: string) =>
  p(text && r(text), `<w:pStyle w:val="Heading${level}"/>`)
const body = p(r('The quarter closed with steady revenue and lower costs in every region.'))
const picture = (docPr: string) =>
  '<w:r><w:drawing><wp:inline><wp:extent cx="762000" cy="508000"/>' +
  `${docPr}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic></a:graphicData>' +
  '</a:graphic></wp:inline></w:drawing></w:r>'
const PLAIN = '<wp:docPr id="1" name="Photo"/>'
const LINKED =
  '<wp:docPr id="1" name="Photo"><a:hlinkClick xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" r:id="rId11"/></wp:docPr>'
const row = (cells: string[], trPr = '') =>
  `<w:tr>${trPr}${cells.map((c) => `<w:tc><w:p>${r(c)}</w:p></w:tc>`).join('')}</w:tr>`
const table = (trPr = '') => `<w:tbl>${row(['Item', 'Price'], trPr)}${row(['Tea', '3'])}</w:tbl>`

async function open(bodyXml: string, more: { extraStylesXml?: string } = {}) {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml, withImage: true, withNumbering: true, ...more }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks),
  })
  return { parsed, editor }
}
type Opened = { parsed: ParsedDocFull; editor: Editor }

const check = ({ parsed, editor }: Opened, more: Partial<AccessibilityInput> = {}) =>
  checkAccessibility({
    doc: editor.state.doc,
    styles: parsed.styles,
    docDefaults: parsed.docDefaults,
    title: 'Report',
    languages: ['en'],
    ...more,
  })
const run = (editor: Editor, ...ops: Op[]) => {
  const done = executeOps(editor, ops)
  expect(done.ok, JSON.stringify(done)).toBe(true)
}
async function saved({ parsed, editor }: Opened) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const bytes = await saveDocx(parsed, plan.saveBlocks, {})
  const zip = await JSZip.loadAsync(bytes)
  return { bytes, xml: await zip.file('word/document.xml')!.async('string') }
}

it('a document may be marked as PDF/UA with nothing found but link texts and low contrast', async () => {
  const faint = p(
    '<w:r><w:rPr><w:color w:val="CCCCCC"/></w:rPr><w:t>see https://example.org</w:t></w:r>',
  )
  const doc = await open(faint)
  const found = check(doc)
  expect(found.map((f) => f.rule)).toEqual(['low_contrast'])
  expect(meetsPdfUa(found)).toBe(true)
  expect(meetsPdfUa(check(doc, { title: '' }))).toBe(false)
  expect(meetsPdfUa(check(await open(faint + p(picture(PLAIN)))))).toBe(false)
})

describe('alternative text', () => {
  it('a picture without alternative text is found, one with a text or marked decorative is not', async () => {
    const doc = await open(p(picture(PLAIN)) + body + p(r('In a line ') + picture(PLAIN)))
    expect(check(doc).map((f) => [f.rule, f.block, f.picture])).toEqual([
      ['missing_alt_text', 0, undefined],
      ['missing_alt_text', 2, 0],
    ])
    run(
      doc.editor,
      { op: 'setAltText', target: { blockIndexes: [0] }, text: 'A lake & a "hut"' },
      { op: 'setAltText', target: { blockIndexes: [2] }, pictureIndex: 0, decorative: true },
    )
    expect(check(doc)).toEqual([])
    const { bytes, xml } = await saved(doc)
    expect(xml).toContain('name="Photo" descr="A lake &amp; a &quot;hut&quot;"/>')
    expect(xml).toMatch(/<adec:decorative [^>]*val="1"\/>/)
    const again = await parseDocx(bytes)
    const first = (blocksToPmDoc(again.blocks) as PmNode).content![0]!
    expect(first.attrs!.alt).toEqual({ text: 'A lake & a "hut"' })
  })

  it('setAltText keeps what else the drawing says, and taking the mark away leaves no empty list', async () => {
    const doc = await open(p(picture(LINKED)))
    const target = { blockIndexes: [0] }
    run(doc.editor, { op: 'setAltText', target, decorative: true })
    expect((await saved(doc)).xml).toMatch(/<a:hlinkClick [^>]*\/><a:extLst .*decorative/)
    const again = await open(/<w:body>(.*?)<w:sectPr/s.exec((await saved(doc)).xml)![1]!)
    expect(check(again)).toEqual([])
    run(again.editor, { op: 'setAltText', target, text: 'A lake' })
    const { xml } = await saved(again)
    expect(xml).toMatch(/descr="A lake"><a:hlinkClick [^>]*\/><\/wp:docPr>/)
    expect(xml).not.toContain('extLst')
  })

  it('an untouched alternative text saves the file as it was, and one undo takes a change back', async () => {
    const doc = await open(p(picture('<wp:docPr id="1" name="P" descr="Old"/>')) + body)
    const before = (await saved(doc)).xml
    run(doc.editor, { op: 'setAltText', target: { blockIndexes: [0] }, text: 'New' })
    expect((await saved(doc)).xml).toContain('descr="New"')
    doc.editor.commands.undo()
    expect(altOfNode(doc.editor.state.doc.child(0))).toEqual({ text: 'Old' })
    expect((await saved(doc)).xml).toBe(before)
  })

  it('a hidden drawing before the picture keeps its own text', async () => {
    const hidden = '<wp:docPr id="2" name="Stamp" descr="Stamp" hidden="1"/>'
    const doc = await open(p(picture(hidden) + picture(PLAIN)) + body)
    expect(check(doc).map((f) => f.rule)).toEqual(['missing_alt_text'])
    run(doc.editor, { op: 'setAltText', target: { blockIndexes: [0] }, text: 'A lake' })
    const { xml } = await saved(doc)
    expect(xml).toContain(hidden)
    expect(xml).toContain('name="Photo" descr="A lake"')
  })

  it('a new text stays when the margins of the section the picture ends are changed too', () => {
    const drawingAlt = { text: 'A lake' }
    const rewrite = { originalXml: '<w:p><old/></w:p>', from: '<old/>', to: '<new/>' }
    expect(
      applySectPrRewrites(
        [{ kind: 'original', docxIndex: 0, drawingAlt }],
        new Map([[0, 0]]),
        new Map([[0, rewrite]]),
      ),
    ).toEqual([{ kind: 'xml', docxIndex: 0, xml: '<w:p><new/></w:p>', drawingAlt }])
  })

  it('setAltText refuses text and decorative together, and a target without a drawing', async () => {
    const { editor } = await open(body)
    const target = { blockIndexes: [0] }
    for (const fields of [{}, { text: 'a', decorative: true }, { text: 'a' }])
      expect(executeOps(editor, [{ op: 'setAltText', target, ...fields }]).ok).toBe(false)
  })
})

describe('headings', () => {
  it('a skipped level, an empty heading and a paragraph dressed as one each have a fix that settles them', async () => {
    const doc = await open(
      heading(1, 'Report') +
        body +
        heading(3, 'Costs') +
        body +
        heading(2, '') +
        p(r('Outlook', '<w:b/>')) +
        body,
    )
    const found = check(doc)
    expect(found.map((f) => [f.rule, f.block])).toEqual([
      ['heading_skip', 2],
      ['empty_heading', 4],
      ['fake_heading', 5],
    ])
    run(doc.editor, ...found.map((f) => f.fix!))
    expect(check(doc)).toEqual([])
  })
})

describe('a fix does not disturb what stands around it', () => {
  it('the headings beside one that skips a level move with it', async () => {
    const doc = await open(
      heading(1, 'Results') +
        ['North', 'South'].map((name) => heading(3, name) + body).join('') +
        heading(4, 'Ports') +
        heading(3, 'West') +
        heading(1, 'Outlook') +
        heading(3, 'Risks'),
    )
    const skips = () => check(doc).filter((f) => f.rule === 'heading_skip')
    expect(skips().map((f) => f.fix)).toEqual([
      { op: 'setHeadingLevel', target: { blockIndexes: [1, 3, 6] }, level: 2 },
      { op: 'setHeadingLevel', target: { blockIndexes: [8] }, level: 2 },
    ])
    while (skips().length) run(doc.editor, skips()[0]!.fix!)
    const levels = doc.editor.state.doc.children.flatMap((n) => n.attrs.level ?? [])
    expect(levels).toEqual([1, 2, 2, 3, 2, 1, 2])
  })

  it('a heading beside it that has a number of its own keeps it', async () => {
    const number = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'
    const doc = await open(
      heading(1, 'Report') +
        heading(3, 'North') +
        p(r('South'), `<w:pStyle w:val="Heading3"/>${number}`) +
        body,
      {
        extraStylesXml:
          '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/>' +
          '<w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style>',
      },
    )
    doc.editor.storage.listNumbering.styles = doc.parsed.styles
    const [skip] = check(doc)
    expect(skip!.fix!.target).toEqual({ blockIndexes: [1, 2] })
    run(doc.editor, skip!.fix!)
    expect(check(doc)).toEqual([])
    expect((await saved(doc)).xml).toContain(`<w:pStyle w:val="Heading2"/>${number}`)
  })

  it('a bold line becomes a heading under the headings there are, not one beside the first level', async () => {
    const line = (text: string) => p(r(text, '<w:b/>')) + body
    const doc = await open(heading(1, 'Report') + body + line('Costs') + line('Staff'))
    const fakes = () => check(doc).filter((f) => f.rule === 'fake_heading')
    expect(fakes().map((f) => f.fix)).toMatchObject([{ level: 2 }, { level: 2 }])
    run(doc.editor, fakes()[0]!.fix!)
    expect(fakes().map((f) => f.fix)).toMatchObject([{ level: 2 }])
  })

  it('a form of labels and values has no header row, a table that stands out or counts has', async () => {
    const bold = (cells: string[]) =>
      `<w:tr>${cells.map((c) => `<w:tc>${p(r(c, '<w:b/>'))}</w:tc>`).join('')}</w:tr>`
    const form = row(['Client', 'Aurora Foods']) + row(['Address', '12 Mill Lane'])
    const named = bold(['Site', 'Manager']) + row(['Leeds', 'Anna Berg'])
    const counted = row(['Site', 'Output']) + row(['Leeds', '412']) + row(['York', '38.5 %'])
    const doc = await open([form, named, counted].map((t) => `<w:tbl>${t}</w:tbl>${body}`).join(''))
    expect(check(doc).map((f) => [f.rule, f.block])).toEqual([
      ['table_header', 2],
      ['table_header', 4],
    ])
  })

  it("the document's title is offered before its first section's", async () => {
    const doc = await open(
      p(r('Annual review'), '<w:pStyle w:val="Title"/>') + heading(1, 'Results') + body,
    )
    doc.parsed.styles.set('Title', { styleId: 'Title', name: 'Title', type: 'paragraph' })
    expect(check(doc, { title: '' }).map((f) => f.fix)).toEqual([
      { op: 'setDocumentInfo', title: 'Annual review' },
    ])
  })
})

it('a file name is no alternative text', async () => {
  const named = (descr: string) => p(picture(`<wp:docPr id="1" name="P" descr="${descr}"/>`))
  const doc = await open(named('IMG_2041.jpg') + named('The logo of example.org') + body)
  expect(check(doc).map((f) => [f.rule, f.block])).toEqual([['missing_alt_text', 0]])
})

describe('tables', () => {
  it('a table without a header row is found, and the fix repeats its first row', async () => {
    const doc = await open(table() + body + table('<w:trPr><w:tblHeader/></w:trPr>'))
    const found = check(doc)
    expect(found.map((f) => [f.rule, f.block, f.text])).toEqual([['table_header', 0, 'Item Price']])
    run(doc.editor, found[0]!.fix!)
    expect(check(doc)).toEqual([])
    expect((await saved(doc)).xml.match(/<w:tblHeader/g)).toHaveLength(2)
  })

  it('portraits beside their names are no header row', async () => {
    const person = (name: string) =>
      `<w:tr><w:tc>${p(picture(PLAIN))}</w:tc><w:tc>${p(r(name))}</w:tc></w:tr>`
    const doc = await open(`<w:tbl>${person('Anna Berg')}${person('Ben Holt')}</w:tbl>` + body)
    expect(check(doc).filter((f) => f.rule === 'table_header')).toEqual([])
  })

  it('a table that only lays out text has no header row to ask for', async () => {
    const cell = (text: string) => `<w:tc>${p(r(text))}</w:tc>`
    const long = 'Site manager since 2019, who led the recovery after the March stoppage.'
    const layout = `<w:tbl>${`<w:tr>${cell('Anna')}${cell(long)}</w:tr>`.repeat(2)}</w:tbl>`
    expect(check(await open(layout + body))).toEqual([])
  })
})

describe('text', () => {
  const contrast = async (xml: string) =>
    check(await open(xml))
      .filter((f) => f.rule === 'low_contrast')
      .map((f) => f.text)

  it('pale text is found on white and on its own shading, large text needs less', async () => {
    const pale = '<w:color w:val="8C8C8C"/>'
    const grey = '<w:color w:val="555555"/>'
    expect(await contrast(p(r('Fine ') + r('pale ', pale) + r('words', pale)))).toEqual([
      'pale words',
    ])
    expect(await contrast(p(r('Large', `${pale}<w:sz w:val="36"/>`)))).toEqual([])
    expect(await contrast(p(r('Grey', grey)))).toEqual([])
    expect(await contrast(p(r('Grey', `${grey}<w:highlight w:val="darkBlue"/>`)))).toEqual(['Grey'])
  })

  it('14 pt text that its table style makes bold counts as large', async () => {
    const cell = `<w:tc>${p(r('Total', '<w:color w:val="888888"/><w:sz w:val="28"/>'))}</w:tc>`
    const doc = await open(`<w:tbl><w:tr>${cell}</w:tr></w:tbl>`)
    expect(check(doc).map((f) => f.rule)).toEqual(['low_contrast'])
    doc.editor.view.dispatch(doc.editor.state.tr.setNodeAttribute(2, 'bold', true))
    expect(check(doc)).toEqual([])
  })

  it('the automatic colour and white text on a dark cell or paragraph are fine', async () => {
    const dark = '<w:shd w:val="clear" w:color="auto" w:fill="1F3864"/>'
    const white = r('Total', '<w:color w:val="FFFFFF"/>')
    expect(await contrast(p(r('Automatic'), dark) + p(white, dark))).toEqual([])
    const cell = `<w:tc><w:tcPr>${dark}</w:tcPr>${p(white)}</w:tc>`
    expect(await contrast(`<w:tbl><w:tr>${cell}</w:tr></w:tbl>`)).toEqual([])
    expect(await contrast(p(white))).toEqual(['Total'])
  })

  it('a link that reads as its address or as "here" is found, one that names its page is not', async () => {
    const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
    const link = (text: string) =>
      `${char('begin')}<w:r><w:instrText> HYPERLINK "https://example.com/a" </w:instrText></w:r>` +
      char('separate') +
      r(text) +
      char('end')
    const doc = await open(
      p(r('See ') + link('here') + r('.')) +
        p(link('https://example.com/a')) +
        p(link('The price list')),
    )
    expect(check(doc).map((f) => [f.rule, f.text])).toEqual([
      ['link_text', 'here'],
      ['link_text', 'https://example.com/a'],
    ])
  })
})

describe('the document', () => {
  it('the title offered leaves out what Track Changes has deleted', async () => {
    const gone =
      '<w:del w:id="9" w:author="A"><w:r><w:delText xml:space="preserve">Confidential </w:delText></w:r></w:del>'
    const doc = await open(p(gone + r('Report'), '<w:pStyle w:val="Heading1"/>') + body)
    expect(check(doc, { title: '' }).map((f) => f.fix)).toEqual([
      { op: 'setDocumentInfo', title: 'Report' },
    ])
  })

  it('hidden text is in no finding and no fix', async () => {
    const secret = r('SECRET', '<w:vanish/>')
    const doc = await open(
      p(r('Report') + secret, '<w:pStyle w:val="Heading1"/>') +
        p(secret) +
        p(picture(PLAIN)) +
        p(secret) +
        p(r('Costs', '<w:b/>') + secret) +
        body +
        table().replaceAll('</w:p>', `${secret}</w:p>`) +
        p(r('Pale', '<w:color w:val="DDDDDD"/>') + secret + r('ink', '<w:color w:val="DDDDDD"/>')),
    )
    const found = check(doc, { title: '' })
    expect(JSON.stringify(found)).not.toContain('SECRET')
    expect(found.map((f) => f.rule)).toEqual([
      'missing_alt_text',
      'fake_heading',
      'table_header',
      'low_contrast',
      'no_title',
    ])
    expect(check(await open(p(secret)), { title: '' })).toEqual([])
  })

  it('a missing language and title are found with their fixes; an empty document has nothing to say', async () => {
    const doc = await open(heading(1, 'Annual report') + body)
    const bare = { title: '', languages: [], docDefaults: undefined, textLanguage: 'en' }
    expect(check(doc, bare).map((f) => [f.rule, f.fix])).toEqual([
      ['no_language', { op: 'setDocumentInfo', language: ['en'] }],
      ['no_title', { op: 'setDocumentInfo', title: 'Annual report' }],
    ])
    expect(check(await open(p('')), bare)).toEqual([])
  })
})
