// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const BY = 'w:author="Alice" w:date="2024-01-01T00:00:00Z"'
const PICTURE_RUN =
  '<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>' +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
/** a two-paragraph content control; the first paragraph is a tracked insertion holding a picture */
const BODY =
  '<w:sdt><w:sdtPr><w:alias w:val="Box"/></w:sdtPr><w:sdtContent>' +
  `<w:p><w:pPr><w:rPr><w:ins w:id="7" ${BY}/></w:rPr></w:pPr><w:ins w:id="8" ${BY}>${PICTURE_RUN}</w:ins></w:p>` +
  '<w:p><w:r><w:t>Second</w:t></w:r></w:p>' +
  '</w:sdtContent></w:sdt>'

/** fails on a close tag that does not match its open, or an element left open */
function assertBalanced(xml: string): void {
  const stack: string[] = []
  for (const m of xml.matchAll(/<(\/?)([A-Za-z][\w:.-]*)[^>]*?(\/?)>/g)) {
    if (m[3] === '/') continue
    if (m[1] === '/') {
      const open = stack.pop()
      if (open !== m[2]) throw new Error(`</${m[2]}> closes <${open}>`)
    } else stack.push(m[2]!)
  }
  expect(stack).toEqual([])
}

/** the same control with the picture in its last paragraph and a newline before </w:sdt> */
const BODY_LAST =
  '<w:sdt><w:sdtPr><w:alias w:val="Box"/></w:sdtPr><w:sdtContent>' +
  '<w:p><w:r><w:t>First</w:t></w:r></w:p>' +
  `<w:p>${PICTURE_RUN}</w:p>` +
  '</w:sdtContent>\n</w:sdt>'

function editorOf(blocks: Parameters<typeof blocksToPmDoc>[0]): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(blocks) as never,
  })
}

function pictureAt(editor: Editor): number {
  let at = -1
  editor.state.doc.forEach((node, offset) => {
    if (at < 0 && node.type.name === 'docProtected') at = offset
  })
  expect(at).toBeGreaterThanOrEqual(0)
  return at
}

/** the part parses as well-formed XML (jsdom's strict XML parser) */
function assertWellFormed(xml: string): void {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  expect(doc.getElementsByTagName('parsererror').length).toBe(0)
}

describe('a tracked picture paragraph inside a content control', () => {
  it('resizing a tracked picture inside a content control saves well-formed XML', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, withImage: true }))
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    let at = -1
    editor.state.doc.forEach((node, offset) => {
      if (at < 0 && node.type.name === 'docProtected') at = offset
    })
    expect(at).toBeGreaterThanOrEqual(0)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        imageWidthPx: 50,
        imageHeightPx: 50,
      }),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBeGreaterThan(0)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>') + 9)
    assertBalanced(body)
    expect(body).toContain('cx="476250"')
    // the revision stays on the paragraph inside the control, Word's way
    expect(body).not.toMatch(/<w:ins\b[^>]*>\s*<w:sdt\b/)
    expect(body).toMatch(/<w:sdtContent><w:p\b/)
    const reparsed = await parseDocx(saved)
    expect(reparsed.blocks[0]!.blockRevision).toMatchObject({ kind: 'ins', author: 'Alice' })
    editor.destroy()
  })

  it('a tracked deletion of the last member before a newline and </w:sdt> saves well-formed XML', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY_LAST, withImage: true }))
    const editor = editorOf(parsed.blocks)
    const at = pictureAt(editor)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        blockRevision: { kind: 'del', author: 'Me', date: '2024-02-02T00:00:00Z' },
      }),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    assertWellFormed(xml)
    const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>') + 9)
    assertBalanced(body)
    expect(body).toMatch(/<\/w:del><\/w:p><\/w:sdtContent>\s*<\/w:sdt>/)
    const reparsed = await parseDocx(saved)
    expect(reparsed.blocks.find((b) => b.blockRevision)?.blockRevision).toMatchObject({
      kind: 'del',
      author: 'Me',
    })
    editor.destroy()
  })

  it('a tracked deletion in the first of two controls nested in another saves well-formed XML', async () => {
    const body =
      '<w:sdt><w:sdtPr><w:alias w:val="Outer"/></w:sdtPr><w:sdtContent>' +
      '<w:sdt><w:sdtPr><w:alias w:val="One"/></w:sdtPr><w:sdtContent>' +
      `<w:p>${PICTURE_RUN}</w:p>` +
      '</w:sdtContent></w:sdt>' +
      '<w:sdt><w:sdtPr><w:alias w:val="Two"/></w:sdtPr><w:sdtContent>' +
      '<w:p><w:r><w:t>Second</w:t></w:r></w:p>' +
      '</w:sdtContent></w:sdt>' +
      '</w:sdtContent></w:sdt>'
    const parsed = await parseDocx(await buildDocx({ bodyXml: body, withImage: true }))
    const editor = editorOf(parsed.blocks)
    const at = pictureAt(editor)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        blockRevision: { kind: 'del', author: 'Me' },
      }),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    assertWellFormed(xml)
    const bodyXml = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>') + 9)
    assertBalanced(bodyXml)
    expect(bodyXml).toMatch(/<\/w:del><\/w:p><\/w:sdtContent><\/w:sdt><w:sdt>/)
    editor.destroy()
  })

  it('accepting an indented control’s tracked picture insertion keeps a pending resize', async () => {
    const body = BODY.replace('<w:sdtContent>', '<w:sdtContent>\n  ')
    const parsed = await parseDocx(await buildDocx({ bodyXml: body, withImage: true }))
    const editor = editorOf(parsed.blocks)
    const at = pictureAt(editor)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        imageWidthPx: 50,
        imageHeightPx: 50,
        blockRevision: null,
      }),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    assertWellFormed(xml)
    expect(xml).toContain('cx="476250"')
    expect(xml).not.toMatch(/<w:ins\b/)
    editor.destroy()
  })

  it('accepting a tracked table insertion keeps a cell edit', async () => {
    const body =
      '<w:ins w:id="5" w:author="A > B"><w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Draft</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:ins>'
    const parsed = await parseDocx(await buildDocx({ bodyXml: body }))
    const editor = editorOf(parsed.blocks)
    let table = -1
    let text = -1
    editor.state.doc.descendants((node, pos) => {
      if (table < 0 && node.type.name === 'docTable') table = pos
      if (text < 0 && node.isText && node.text === 'Draft') text = pos
    })
    expect(table).toBeGreaterThanOrEqual(0)
    expect(text).toBeGreaterThanOrEqual(0)
    let tr = editor.state.tr.setNodeMarkup(table, undefined, {
      ...editor.state.doc.nodeAt(table)!.attrs,
      blockRevision: null,
    })
    tr = tr.insertText('Final', text, text + 5)
    editor.view.dispatch(tr)
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    assertWellFormed(xml)
    const bodyXml = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>') + 9)
    expect(bodyXml).toContain('Final')
    expect(bodyXml).not.toContain('Draft')
    expect(bodyXml).not.toMatch(/<w:ins\b/)
    expect(bodyXml).toMatch(/<w:body><w:tbl>/)
    editor.destroy()
  })

  it('a tracked table in a control reopens with its revision and the paragraph after it', async () => {
    const table =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Draft</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const body =
      '<w:sdt><w:sdtPr><w:alias w:val="Report"/></w:sdtPr><w:sdtContent>' +
      table +
      '<w:p><w:r><w:t>Important conclusion</w:t></w:r></w:p>' +
      '</w:sdtContent></w:sdt>'
    // first session: the table's deletion is tracked
    const first = await parseDocx(await buildDocx({ bodyXml: body }))
    const editor1 = editorOf(first.blocks)
    let table1 = -1
    editor1.state.doc.descendants((node, pos) => {
      if (table1 < 0 && node.type.name === 'docTable') table1 = pos
    })
    editor1.view.dispatch(
      editor1.state.tr.setNodeMarkup(table1, undefined, {
        ...editor1.state.doc.nodeAt(table1)!.attrs,
        blockRevision: { kind: 'del', author: 'Me' },
      }),
    )
    const saved1 = await saveDocx(
      first,
      pmDocToSavePlan(editor1.getJSON() as PmNode, first.blocks).saveBlocks,
    )
    editor1.destroy()
    // second session: the revision and the paragraph are both there
    const second = await parseDocx(saved1)
    const tableBlock = second.blocks.find((b) => b.type === 'table')
    expect(tableBlock?.blockRevision).toMatchObject({ kind: 'del', author: 'Me' })
    expect(second.blocks.some((b) => b.runs?.some((r) => r.text.includes('Important')))).toBe(true)
    // a cell edit saves without losing the paragraph
    const editor2 = editorOf(second.blocks)
    let text = -1
    editor2.state.doc.descendants((node, pos) => {
      if (text < 0 && node.isText && node.text === 'Draft') text = pos
    })
    editor2.view.dispatch(editor2.state.tr.insertText('Final', text, text + 5))
    const saved2 = await saveDocx(
      second,
      pmDocToSavePlan(editor2.getJSON() as PmNode, second.blocks).saveBlocks,
    )
    const xml = await (await JSZip.loadAsync(saved2)).file('word/document.xml')!.async('string')
    assertWellFormed(xml)
    expect(xml).toContain('Important conclusion')
    expect(xml).toContain('Final')
    editor2.destroy()
  })

  it('accepting a tracked picture insertion keeps a pending resize', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, withImage: true }))
    const editor = editorOf(parsed.blocks)
    const at = pictureAt(editor)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        imageWidthPx: 50,
        imageHeightPx: 50,
        blockRevision: null,
      }),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    assertWellFormed(xml)
    const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>') + 9)
    assertBalanced(body)
    expect(body).toContain('cx="476250"')
    expect(body).not.toMatch(/<w:ins\b/)
    const reparsed = await parseDocx(saved)
    expect(reparsed.blocks.some((b) => b.blockRevision)).toBe(false)
    editor.destroy()
  })
})
