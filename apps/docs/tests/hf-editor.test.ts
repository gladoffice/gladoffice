// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import {
  buildBlankDocx,
  PAGE_MARK,
  parseDocx,
  saveDocx,
  TOTAL_PAGES_MARK,
  type HeaderFooter,
  type HfImage,
  type ParsedDocFull,
  type SaveBlock,
} from '@gladoffice/docx-engine'
import {
  hfDocJson,
  hfValueFromDoc,
  insertHfField,
  insertHfInstrField,
  insertHfPicture,
  mountHfEditor,
  type HfEditorHandle,
} from '@gladoffice/docs-core/editor/hf-editor'
import {
  hfTabSegments,
  hfWithoutPageMarks,
  hfWithPageNumber,
  makeGapHfEl,
} from '@gladoffice/docs-core/editor/hf-dom'
import { applyHfText, hfEditText } from '@gladoffice/docs-core/editor/hf-text'
import { hfFromPart } from '@gladoffice/docs-core/editor/hf-sections'
import JSZip from 'jszip'
import { buildDocx, TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { withPicture } from '@gladoffice/docs-core/ai/hf-access'
import type { PmNode } from '@gladoffice/docs-core/editor/convert'
import { box, p, run as r, table } from './helpers/cell-file'
import { pictureField, pictureFieldDocx } from './helpers/sub-editor-pictures'

const handles: HfEditorHandle[] = []
afterEach(() => {
  for (const h of handles.splice(0)) {
    if (!h.editor.isDestroyed) h.exit()
  }
})

function mount(value: HeaderFooter, onCommit: (next: HeaderFooter) => void = () => {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const handle = mountHfEditor(host, {
    value,
    pageNo: '3',
    pageTotal: '9',
    spellcheck: false,
    onCommit,
    onExit: () => host.remove(),
  })
  handles.push(handle)
  return { host, handle, editor: handle.editor as Editor }
}

describe('a header that holds tracked changes', () => {
  const by = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
  const r = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
  const line = (n: number) =>
    `<w:p><w:pPr><w:jc w:val="center"/><w:rPr><w:ins ${by}/></w:rPr><w:pPrChange ${by}><w:pPr/></w:pPrChange></w:pPr>${r(`Kept${n} `)}` +
    `<w:ins ${by}>${r(`new${n}`)}</w:ins><w:del ${by}><w:r><w:delText>old${n}</w:delText></w:r></w:del>` +
    `<w:r><w:rPr><w:b/><w:rPrChange ${by}><w:rPr/></w:rPrChange></w:rPr><w:t>bold${n}</w:t></w:r></w:p>`
  const CHANGES = ['<w:ins', '<w:del ', 'old1', 'old2', '<w:rPrChange', '<w:pPrChange']

  async function save(change: (value: HeaderFooter) => HeaderFooter) {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: `<w:p>${r('Body')}</w:p>`, headerXml: line(1) + line(2) }),
    )
    const header = change({ text: '', pageNumber: false, paras: parsed.headerParas! })
    const blocks = parsed.blocks.map(
      (b) => ({ kind: 'original', docxIndex: b.docxIndex }) as SaveBlock,
    )
    const zip = await JSZip.loadAsync(await saveDocx(parsed, blocks, { header }))
    return zip.file('word/header1.xml')!.async('string')
  }
  const count = (xml: string) =>
    CHANGES.map((change) => [change, xml.split(change).length - 1] as const)

  it('keeps them when a word is typed beside them', async () => {
    const was = count(await save((value) => value))
    const xml = await save((value) => {
      let next = value
      const { editor, handle } = mount(value, (v) => (next = v))
      editor.view.dispatch(editor.state.tr.insertText('Typed ', 1))
      handle.exit()
      return next
    })
    expect(xml).toContain('Typed ')
    expect(count(xml)).toEqual(was)
  })

  it('keeps those of the lines whose text an agent leaves as it was', async () => {
    const was = await save((value) => value)
    const xml = await save((value) => applyHfText(value, hfEditText(value) + '\nMore'))
    expect(xml).toContain('More')
    expect(count(xml)).toEqual(count(was))
  })
})

/** the header part of `inner` after `act` in its editor */
async function editedHeader(
  inner: string,
  act: (editor: Editor) => void,
  before = (value: HeaderFooter) => value,
): Promise<string> {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Body</w:t></w:r></w:p>', headerXml: inner }),
  )
  let header = before({ text: '', pageNumber: false, paras: parsed.headerParas! })
  const { editor, handle } = mount(header, (next) => (header = next))
  act(editor)
  handle.exit()
  const blocks = parsed.blocks.map(
    (b) => ({ kind: 'original', docxIndex: b.docxIndex }) as SaveBlock,
  )
  const zip = await JSZip.loadAsync(await saveDocx(parsed, blocks, { header }))
  return zip.file('word/header1.xml')!.async('string')
}

describe('the markup in a header line', () => {
  it('Enter inside a content control of a header writes its id once', async () => {
    const id = '<w:id w:val="77"/>'
    const xml = await editedHeader(
      `<w:p>${r('To')}<w:sdt><w:sdtPr>${id}<w:text/></w:sdtPr><w:sdtContent>${r('Smith')}</w:sdtContent></w:sdt></w:p>`,
      (editor) => editor.chain().setTextSelection(6).splitBlock().run(),
    )
    expect(xml.match(/<w:t[ >][^<]*/g)!.map((t) => t.split('>')[1])).toEqual(['To', 'Smi', 'th'])
    expect(xml.split(id)).toHaveLength(2)
    expect(xml.indexOf(id)).toBeLessThan(xml.indexOf('Smi'))
  })

  const guide = `<w:r><w:ruby><w:rubyPr><w:hps w:val="10"/></w:rubyPr><w:rt>${r('かん')}</w:rt><w:rubyBase>${r('漢')}</w:rubyBase></w:ruby></w:r>`
  it('typing beside a phonetic guide in a header keeps its reading', async () => {
    const xml = await editedHeader(`<w:p>${guide}${r('One')}</w:p>`, (editor) => {
      expect(editor.getHTML()).toContain('<rt>かん</rt>')
      editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' typed')
    })
    expect(xml).toContain(guide)
    expect(xml).toContain('typed')
  })

  it('editing a header text box keeps the reading of a phonetic guide', async () => {
    const header = p(box('One').replace(r('One'), guide + r('One')))
    const xml = await editedHeader(header, (editor) =>
      editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' typed'),
    )
    expect(xml).toContain('typed')
    expect(xml).toContain(guide)
  })

  it('joining header lines keeps a bookmark around both words', async () => {
    const start = '<w:bookmarkStart w:id="4" w:name="Title"/>'
    const end = '<w:bookmarkEnd w:id="4"/>'
    const xml = await editedHeader(p(start + r('A')) + p(r('B') + end), (editor) =>
      editor.commands.deleteRange({ from: 2, to: 4 }),
    )
    expect(xml.slice(xml.indexOf(start), xml.indexOf(end)).replace(/<[^>]+>/g, '')).toBe('AB')
  })

  const tab = '<w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/>'
  it('typing beside a positional tab keeps its dot leader in the header strip and file', async () => {
    const dot = tab.replace('none', 'dot')
    const headerXml = p(`<w:r><w:t>Report</w:t>${dot}<w:t>7</w:t></w:r>`)
    const parsed = await parseDocx(await buildDocx({ bodyXml: p(), headerXml }))
    const { editor, handle } = mount({ text: '', paras: parsed.headerParas! })
    editor.commands.insertContentAt(1, 'New ')
    const header = handle.changed()!
    handle.discard()
    const strip = makeGapHfEl({ kind: 'header', value: header, pageNo: 1, pageTotal: 1 })
    expect(strip.querySelector<HTMLElement>('.doc-tab-leader-dot')!.style.left).toBe('70px')
    const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], { header })
    const xml = await (await JSZip.loadAsync(saved)).file('word/header1.xml')!.async('string')
    expect(xml).toContain('New ')
    expect(xml).toContain(dot)
  })

  it('a right positional tab stays at the margin when its header line joins the previous one', async () => {
    const headerXml = p(r('A')) + p(`<w:r>${tab}</w:r>` + r('B'))
    const parsed = await parseDocx(await buildDocx({ bodyXml: p(), headerXml }))
    const { editor, handle } = mount({ text: '', paras: parsed.headerParas! })
    editor.commands.deleteRange({ from: 2, to: 4 })
    expect(hfTabSegments(handle.changed()!.paras![0])!.segments[0].left).toEqual({ pct: 100 })
  })

  it('a positional tab in a header keeps the right margin after the tab before it is deleted', async () => {
    const headerXml = p(`<w:r><w:tab/><w:t>A</w:t>${tab}<w:t>B</w:t></w:r>`)
    const parsed = await parseDocx(await buildDocx({ bodyXml: p(), headerXml }))
    const { editor, handle } = mount({ text: '', paras: parsed.headerParas! })
    editor.commands.deleteRange({ from: 1, to: 2 })
    const header = handle.changed()!
    handle.discard()
    const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], { header })
    const xml = await (await JSZip.loadAsync(saved)).file('word/header1.xml')!.async('string')
    expect(xml).toContain(tab)
    expect(xml).not.toContain('<w:tab/>')
    expect(hfTabSegments(header.paras![0])!.segments[0].left).toEqual({ pct: 100 })
  })

  it('typing in a table-only header saves the new line below the table', async () => {
    const xml = await editedHeader(table(p(r('Cell'))), (e) => e.commands.insertContent('Below'))
    expect(xml).toMatch(/Cell.*<\/w:tbl>.*Below/s)
  })

  it('splitting a heading above a final table keeps both lines above it', async () => {
    const xml = await editedHeader(p(r('Heading')) + table(p(r('Cell'))), (e) =>
      e.chain().setTextSelection(5).splitBlock().run(),
    )
    expect(xml).toMatch(/Head.*<\/w:p>.*ing.*<w:tbl>.*Cell/s)
  })

  it('a page number added above a table that begins the header is saved above it', async () => {
    const table = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:tcPr/><w:p>${r('Cell')}</w:p></w:tc></w:tr></w:tbl>`
    for (const typed of [false, true]) {
      const xml = await editedHeader(
        `${table}<w:p>${r('Line')}</w:p>`,
        (editor) => void (typed && editor.commands.insertContentAt(2, 'x')),
        (value) => hfWithPageNumber(value, undefined, 'center'),
      )
      expect(xml).toContain(table)
      expect(xml.search(/ PAGE /)).toBeGreaterThan(0)
      expect(xml.search(/ PAGE /)).toBeLessThan(xml.indexOf(table))
      expect(xml.indexOf('Line')).toBeGreaterThan(xml.indexOf(table))
    }
  })

  it('the assistant writes a line that begins with a phonetic guide as text', () => {
    const ruby = { rt: 'かん', xml: '<w:ruby/>' }
    const next = applyHfText({ text: '', paras: [{ runs: [{ text: '漢', ruby }] }] }, 'New')
    expect(next.paras![0]!.runs).toEqual([{ text: 'New' }])
  })
})

const RICH: HeaderFooter = {
  text: '',
  pageNumber: true,
  paras: [
    { runs: [], cells: [{ paras: [[{ text: 'logo row' }]] }] },
    {
      align: 'right',
      tabStops: [{ pos: 4680, val: 'right' }],
      runs: [
        { text: 'Report', bold: true },
        { text: '\tPage ' },
        { text: PAGE_MARK, italic: true },
        { text: ` of ${TOTAL_PAGES_MARK}` },
      ],
    },
    { align: 'center', runs: [{ text: 'second line', color: 'FF0000' }] },
  ],
}

describe('hfDocJson / hfValueFromDoc', () => {
  it('maps text paragraphs to editor nodes with field atoms and keeps rows out', () => {
    const doc = hfDocJson(RICH)
    expect(doc.content).toHaveLength(2)
    const first = doc.content![0]
    expect(first.attrs).toMatchObject({ align: 'right', hfIndex: 1 })
    expect(JSON.parse(String(first.attrs!.tabStops))).toEqual([{ pos: 4680, val: 'right' }])
    const types = (first.content ?? []).map((n) => n.type)
    expect(types).toEqual(['text', 'text', 'hfField', 'text', 'hfField'])
    const fields = (first.content ?? []).filter((n) => n.type === 'hfField')
    expect(fields.map((n) => n.attrs?.kind)).toEqual(['PAGE', 'NUMPAGES'])
    // the sentinel's own formatting stays on the atom
    expect(fields[0].marks).toEqual([{ type: 'italic' }])
  })

  it('round-trips unchanged content and splices the row back at its slot', () => {
    const back = hfValueFromDoc(hfDocJson(RICH), RICH)
    expect(back.paras).toHaveLength(3)
    expect(back.paras![0].cells).toBeTruthy()
    expect(back.paras![1]).toMatchObject({
      align: 'right',
      tabStops: [{ pos: 4680, val: 'right' }],
    })
    expect(back.paras![1].runs.map((r) => r.text).join('')).toBe(
      `Report\tPage ${PAGE_MARK} of ${TOTAL_PAGES_MARK}`,
    )
    expect(back.paras![1].runs[0]).toMatchObject({ text: 'Report', bold: true })
    expect(back.paras![1].runs.find((r) => r.text === PAGE_MARK)).toMatchObject({ italic: true })
    expect(back.paras![2].runs[0]).toMatchObject({ text: 'second line', color: 'FF0000' })
    expect(back.pageNumber).toBe(true)
  })

  it('a new paragraph split from an existing one inherits that paragraph as its template', () => {
    const doc = hfDocJson(RICH)
    const [p1, p2] = doc.content!
    const extra: PmNode = {
      type: 'docParagraph',
      attrs: { ...p1.attrs },
      content: [{ type: 'text', text: 'new' }],
    }
    const back = hfValueFromDoc({ type: 'doc', content: [p1, extra, p2] }, RICH)
    expect(back.paras!.map((p) => p.align)).toEqual([undefined, 'right', 'right', 'center'])
    expect(back.paras![2].runs[0].text).toBe('new')
    expect(back.text).toBe(`Report\tPage ${PAGE_MARK} of ${TOTAL_PAGES_MARK}newsecond line`)
  })

  it('an empty legacy value edits as one paragraph; a typed PAGE field sets pageNumber', () => {
    const doc = hfDocJson({ text: '' })
    expect(doc.content).toHaveLength(1)
    const back = hfValueFromDoc(
      {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { align: 'center' },
            content: [{ type: 'hfField', attrs: { kind: 'PAGE' } }],
          },
        ],
      },
      { text: '' },
    )
    expect(back.paras![0].runs[0].text).toBe(PAGE_MARK)
    expect(back.pageNumber).toBe(true)
  })
})

describe('mountHfEditor', () => {
  it('renders field atoms with the live numbers and commits typed formatting on exit', () => {
    const commits: HeaderFooter[] = []
    const { host, handle, editor } = mount(RICH, (next) => commits.push(next))
    const fields = host.querySelectorAll('.hf-field')
    expect(Array.from(fields, (f) => f.getAttribute('data-hf-num'))).toEqual(['3', '9'])
    editor.commands.focus('end')
    editor.chain().insertContent(' tail').setMark('bold').run()
    editor.commands.insertContent('X')
    expect(
      handle
        .changed()
        ?.paras?.[2].runs.map((r) => r.text)
        .join(''),
    ).toBe('second line tailX')
    handle.exit()
    expect(commits).toHaveLength(1)
    const last = commits[0].paras![2]
    expect(last.runs.at(-1)).toMatchObject({ text: 'X', bold: true })
    expect(editor.isDestroyed).toBe(true)
  })

  it('does not commit when nothing changed', () => {
    let commits = 0
    const { handle } = mount(RICH, () => commits++)
    handle.exit()
    expect(commits).toBe(0)
  })

  it('editing a text box in the strip commits its text to the same box', () => {
    const commits: HeaderFooter[] = []
    const untouched = {
      runs: [{ text: 'Title', rawRPr: '<w:rPr><w:noProof/></w:rPr>' }],
      boxAnchored: true,
      box: { id: 1, anchorPara: 0 },
      txbxIndex: 0,
    }
    const box = { id: 2, anchorPara: 0 }
    const row = RICH.paras![0]
    const { handle, editor } = mount(
      {
        text: '',
        paras: [row, untouched, { runs: [{ text: 'Name' }], boxAnchored: true, box, txbxIndex: 1 }],
      },
      (next) => commits.push(next),
    )
    const name = editor.state.doc.lastChild!
    expect(name.textContent).toBe('Name')
    const end = editor.state.doc.content.size - 1
    editor.commands.insertContentAt({ from: end - name.content.size, to: end }, 'Student name')
    handle.exit()
    expect(commits).toHaveLength(1)
    expect(commits[0].paras).toHaveLength(3)
    expect(commits[0].paras![0]).toBe(row)
    expect(commits[0].paras![1]).toBe(untouched)
    expect(commits[0].paras![2]).toMatchObject({
      boxAnchored: true,
      box,
      txbxIndex: 1,
      runs: [{ text: 'Student name' }],
    })
  })

  it('stays open when its strip is detached under the caret, exits on a real blur', async () => {
    const { host, editor } = mount(RICH)
    const blur = () => editor.view.dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    // Blink blurs the focused element before removing it: the host is still connected
    blur()
    host.remove()
    await Promise.resolve()
    expect(editor.isDestroyed).toBe(false)
    document.body.append(host)
    blur()
    expect(editor.isDestroyed).toBe(false)
    await Promise.resolve()
    expect(editor.isDestroyed).toBe(true)
  })

  it('exits on a real blur after it moved into another strip', async () => {
    const { host, editor } = mount(RICH)
    const strip = document.createElement('div')
    document.body.append(strip)
    strip.append(editor.view.dom)
    host.remove()
    editor.view.dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    await Promise.resolve()
    expect(editor.isDestroyed).toBe(true)
    strip.remove()
  })

  it('inserts PAGE / NUMPAGES atoms and DATE fields through the ribbon helpers', () => {
    const commits: HeaderFooter[] = []
    const { handle, editor } = mount({ text: '' }, (next) => commits.push(next))
    insertHfField(editor, 'PAGE')
    editor.commands.insertContent(' / ')
    insertHfField(editor, 'NUMPAGES')
    insertHfInstrField(editor, 'DATE', '2026-09-23')
    handle.exit()
    const runs = commits[0].paras![0].runs
    expect(runs.map((r) => r.text).join('')).toBe(`${PAGE_MARK} / ${TOTAL_PAGES_MARK}2026-09-23`)
    expect(runs.at(-1)).toMatchObject({ text: '2026-09-23', instrField: 'DATE' })
    expect(commits[0].pageNumber).toBe(true)
  })
})

describe('pictures in the strip (docs-shared-agent.md, Pictures)', () => {
  const PNG = { base64: 'iVBORw0KGgo=', mime: 'image/png' as const, widthPx: 200, heightPx: 100 }
  const pictureAt = (editor: Editor) => {
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docInlineImage') at = pos
    })
    return at
  }

  it("a picture goes in at the strip's caret, capped at 48 pt, and deleting it removes it", () => {
    const { handle, editor } = mount({ text: 'Acme', paras: [{ runs: [{ text: 'Acme' }] }] })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    expect(insertHfPicture(editor, PNG)).toBe(true)
    const runs = handle.changed()!.paras![0]!.runs
    expect(runs[0]).toMatchObject({ text: 'Acme' })
    expect(runs[1]!.image?.newImage).toMatchObject({ widthPx: 128, heightPx: 64 })
    // its own Undo step: undoing the typing after it keeps it
    editor.commands.insertContent(' Ltd')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Acme')
    expect(pictureAt(editor)).toBeGreaterThan(0)
    // a picture line (here the agent's) is selectable and deletable, and Undo brings it back
    const added = mount(withPicture({ text: 'Acme' }, PNG, 'right'))
    added.editor.commands.setNodeSelection(pictureAt(added.editor))
    added.editor.commands.deleteSelection()
    const left = added.handle.changed()!.paras!
    expect(left.some((p) => p.runs.some((r) => r.image))).toBe(false)
    added.editor.commands.undo()
    expect(pictureAt(added.editor)).toBeGreaterThan(0)
  })

  it('the strip preview draws an added picture inline in its own line', () => {
    const value = withPicture({ text: 'Acme', paras: [{ runs: [{ text: 'Acme' }] }] }, PNG, 'right')
    const el = makeGapHfEl({ kind: 'header', value, pageNo: 1, pageTotal: 1 })
    const lines = el.querySelectorAll<HTMLElement>('.page-hf-para')
    expect(lines).toHaveLength(2)
    expect(lines[0]!.textContent).toBe('Acme')
    expect(lines[1]!.querySelector('img')).not.toBeNull()
    expect(lines[1]!.style.textAlign).toBe('right')
    expect(el.querySelector('.page-hf-images')).toBeNull()
  })

  it("a file's own picture line is drawn inline, deletes in the strip and survives a text rewrite", () => {
    // as the parser hands a picture-only paragraph over: its drawing kept, no newImage
    const logo = {
      text: '',
      image: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', xml: '<w:drawing/>', heightPx: 40 },
    }
    const value: HeaderFooter = {
      text: 'Acme',
      paras: [{ align: 'right', runs: [logo] }, { runs: [{ text: 'Acme' }] }],
    }
    const lines = makeGapHfEl({ kind: 'header', value, pageNo: 1, pageTotal: 1 }).querySelectorAll(
      '.page-hf-para',
    )
    expect(lines[0]!.querySelector('img')).not.toBeNull()
    expect(hfEditText(value)).toBe('Acme')
    expect(
      applyHfText(value, 'Acme Ltd').paras!.map((p) => p.runs.map((r) => r.text || !!r.image)),
    ).toEqual([[true], ['Acme Ltd']])
    const { handle, editor } = mount(value)
    editor.commands.setNodeSelection(pictureAt(editor))
    editor.commands.deleteSelection()
    expect(handle.changed()!.paras!.some((p) => p.runs.some((r) => r.image))).toBe(false)
  })
})

describe("a file's picture on a line of text", () => {
  const LOGO = { base64: TINY_PNG_BASE64, mime: 'image/png' as const, widthPx: 80, heightPx: 40 }

  /** the header as a reopened file hands it over, with a picture after `before` */
  async function reopenedWithPicture(before: string, after: string) {
    const parsed = await parseDocx(await buildBlankDocx())
    const [picture] = withPicture({ text: '' }, LOGO, 'left').paras!.at(-1)!.runs
    const runs = [...(before ? [{ text: before }] : []), picture!, { text: after }]
    const again = await saveHeader(parsed, { text: before + after, paras: [{ runs }] })
    const part = Object.values(again.hfParts!)[0]!
    return { again, value: hfFromPart(part)!, images: part.images }
  }
  const saveHeader = async (parsed: ParsedDocFull, header: HeaderFooter) => {
    const blocks: SaveBlock[] = parsed.blocks
      .filter((b) => !b.hidden && b.docxIndex !== null)
      .map((b) => ({ kind: 'original', docxIndex: b.docxIndex! }))
    return parseDocx(await saveDocx(parsed, blocks, { header }))
  }
  const strip = (value: HeaderFooter, images?: HfImage[]) =>
    makeGapHfEl({ kind: 'header', value, images, pageNo: 1, pageTotal: 1 })

  it('an INCLUDEPICTURE header draws once and keeps its field when another line changes', async () => {
    const parsed = await parseDocx(await pictureFieldDocx())
    const part = parsed.hfParts!.rIdH1!
    let header = hfFromPart(part)!
    expect(strip(header, part.images).querySelectorAll('img')).toHaveLength(1)
    const { editor, handle } = mount(header, (next) => (header = next))
    editor.commands.insertContentAt(1, 'New ')
    handle.exit()
    const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], { header })
    const xml = await (await JSZip.loadAsync(saved)).file('word/header1.xml')!.async('string')
    expect(xml).toContain('New Acme')
    expect(xml).toContain(pictureField)
    expect(xml.match(/<w:drawing>/g)).toHaveLength(1)
  })

  it('is drawn once, at its place in the line', async () => {
    const { value, images } = await reopenedWithPicture('Acme ', 'Ltd')
    const el = strip(value, images)
    expect(el.querySelectorAll('img')).toHaveLength(1)
    const line = el.querySelector('.page-hf-para')!
    expect(
      [...line.children].map((c) => (c.tagName === 'IMG' ? 'picture' : c.textContent)),
    ).toEqual(['Acme ', 'picture', 'Ltd'])
  })

  it('is drawn before and after a tab, and the line is as tall as it', async () => {
    const first = await reopenedWithPicture('', '\tTitle')
    expect(strip(first.value, first.images).querySelectorAll('.page-hf-tabbed > img')).toHaveLength(
      1,
    )
    const last = await reopenedWithPicture('Title\t', ' ')
    const line = strip(last.value, last.images).querySelector('.page-hf-tabbed')!
    expect(line.querySelectorAll('.page-hf-tabseg img')).toHaveLength(1)
    expect(line.querySelector<HTMLElement>('.page-hf-tab-strut')!.style.height).toBe('40px')
  })

  it('stays when the text is edited and when the page numbers go', async () => {
    const { again, value } = await reopenedWithPicture('Acme ', PAGE_MARK)
    const pictures = (hf: HeaderFooter) =>
      hf.paras!.flatMap((p) => p.runs).filter((r) => r.image).length
    expect(pictures(hfWithoutPageMarks(value))).toBe(1)
    const saved = await saveHeader(again, applyHfText(value, 'Gladys'))
    const part = Object.values(saved.hfParts!)[0]!
    expect(part.text).toBe('Gladys')
    expect(strip(hfFromPart(part)!, part.images).querySelectorAll('img')).toHaveLength(1)
  })

  it('stays when the page number is all the text beside it', async () => {
    const { value } = await reopenedWithPicture('', PAGE_MARK)
    const left = hfWithoutPageMarks(value)
    expect(strip(left).querySelectorAll('img')).toHaveLength(1)
  })
})

describe('edited header saves with its formatting', () => {
  it('bold run, tab, PAGE and NUMPAGES fields survive save and reparse', async () => {
    const parsed = await parseDocx(await buildBlankDocx())
    const saveBlocks: SaveBlock[] = parsed.blocks
      .filter((b) => !b.hidden && b.docxIndex !== null)
      .map((b) => ({ kind: 'original', docxIndex: b.docxIndex! }))
    let committed: HeaderFooter | null = null
    const { handle, editor } = mount({ text: '' }, (next) => (committed = next))
    editor.commands.focus('end')
    editor.commands.insertContent([
      { type: 'text', text: 'Title', marks: [{ type: 'bold' }] },
      { type: 'text', text: '\tp. ' },
    ])
    insertHfField(editor, 'PAGE')
    handle.exit()
    const saved = await saveDocx(parsed, saveBlocks, { header: committed! })
    const zip = await (await import('jszip')).default.loadAsync(saved)
    const hdr = await zip.file('word/header1.xml')!.async('string')
    expect(hdr).toMatch(/<w:r><w:rPr><w:b\/>.*<\/w:rPr><w:t[^>]*>Title<\/w:t>/)
    expect(hdr).toContain('<w:tab/>')
    expect(hdr).toContain('<w:instrText xml:space="preserve"> PAGE </w:instrText>')
    const reparsed = await parseDocx(saved)
    expect(reparsed.headerParas![0].runs[0]).toMatchObject({ text: 'Title', bold: true })
    expect(reparsed.headerHasPageNumber).toBe(true)
  })
})
