// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out
import { expect, it } from 'vitest'
import type { Block, Run } from '@gladoffice/docx-engine'
import { blocksToHtml } from '../src/ai/protocol'
import { inlineToRuns, runsToInline, type PmNode } from '../src/editor/convert'
import { exportContent, notesHtml, notesInHtml } from '../src/export-content'
import { documentPlainText } from '../src/plain-text'

const text = (value: string, ...marks: object[]) => ({ type: 'text', text: value, marks })
const hidden = { type: 'docTextStyle', attrs: { vanish: true } }
const del = { type: 'del', attrs: { author: 'Ann' } }
const line = (...content: object[]) => ({ type: 'docParagraph', content })
const row = (value: string, attrs = {}) => ({
  type: 'docTableRow',
  attrs,
  content: [{ type: 'docTableCell', content: [line(text(value))] }],
})
const docOf = (...content: object[]) => ({ type: 'doc', content })
const hasHiddenText = (...content: object[]) => exportContent(docOf(...content)).hidden
const keptLines = (attrs: object) =>
  documentPlainText(docOf({ type: 'docProtected', attrs }))
    .text.split('\n')
    .filter(Boolean)
const rowDel = { rowRevision: { kind: 'del' } }

it('Word exports all repeating header cells', () => {
  const table = {
    type: 'docTable',
    content: [
      row('Area', { repeatHeader: true }),
      row('City', { repeatHeader: true }),
      row('Oslo'),
    ],
  }
  const content = exportContent(docOf(table))
  const html = blocksToHtml(content.document.content as PmNode[], {
    inlineImage: () => '',
    block: () => '',
  })
  expect(html).toContain('<tr><th>Area</th></tr><tr><th>City</th></tr><tr><td>Oslo</td></tr>')
})

it('an export leaves out hidden text and what Track Changes deleted, rows and tables too', () => {
  const doc = {
    type: 'doc',
    content: [
      line(text('Kept '), text('SECRET', hidden), text('GONE', del), text('end')),
      { type: 'docTable', content: [row('Row A'), row('Row B', rowDel)] },
      { type: 'docTable', content: [row('Row C', rowDel)] },
      { ...line(text('Block')), attrs: { blockRevision: { kind: 'del' } } },
      line(text('GONE', del)),
      { ...line(text('Gone', del)), attrs: { paraMarkDel: '{}' } },
      { ...line(text('Joined ')), attrs: { paraMarkDel: '{}' } },
      { type: 'docTable', content: [row('Row D', rowDel)] },
      { ...line(text('to ')), attrs: { paraMarkDel: '{}' } },
      line(text('text')),
      { ...line(text('Before ')), attrs: { paraMarkDel: '{}' } },
      { type: 'docTable', content: [row('Row E')] },
      { ...line(text('Alone')), attrs: { paraMarkDel: '{}' } },
      line(text('GONE', del)),
      line(text('Last')),
    ],
  }
  expect(exportContent(doc).document).toEqual({
    type: 'doc',
    content: [
      line(text('Kept '), text('end')),
      { type: 'docTable', content: [row('Row A')] },
      line(text('Joined '), text('to '), text('text')),
      { ...line(text('Before ')), attrs: { paraMarkDel: '{}' } },
      { type: 'docTable', content: [row('Row E')] },
      line(text('Alone')),
      line(text('Last')),
    ],
  })
  expect(documentPlainText(doc).text).toBe(
    'Kept end\nRow A\nJoined to text\nBefore \nRow E\nAlone\nLast\n',
  )
  expect(hasHiddenText(doc)).toBe(true)
  expect(hasHiddenText(line(text('Kept'), text('GONE', del)))).toBe(false)
  // text the run itself shows again under a hidden style
  const shown = { type: 'docTextStyle', attrs: { vanish: false } }
  expect(hasHiddenText(line(text('Shown', shown)))).toBe(false)
})

const run = (value: string, more: Partial<Run> = {}): Run => ({ text: value, ...more })
const runs = [
  run('Kept '),
  run('GONE', { del: { author: 'Ann' } }),
  run('SECRET', { vanish: true, vanishOwn: true }),
  run('end'),
]

it('what an export writes of text boxes, captions, nested tables and boxes in cells', () => {
  const attrs = { previewText: 'typed before', strayRuns: runs }
  const boxes = [{ paras: [{ runs }, { runs: [], cells: [{ paras: [runs] }, { paras: [runs] }] }] }]
  // a box's lines come from its model: the preview is the text the file had
  expect(keptLines({ ...attrs, textboxes: boxes })).toEqual([
    'Kept end',
    'Kept end',
    'Kept end Kept end',
  ])
  expect(keptLines({ previewText: 'Figure 1 \n\n site' })).toEqual(['Figure 1', 'site'])
  expect(keptLines({ blockType: 'image', previewText: 'A photo' })).toEqual([])
  // a caption's or contents line's come from what the editor shows, edited or inserted
  const typed = { kind: 'tocLine', num: '2', left: 'New title', right: '7' }
  expect(keptLines({ previewText: 'Old title3', fieldDisplay: typed })).toEqual(['2 New title 7'])
  expect(keptLines({ fieldDisplay: { ...typed, deleted: true } })).toEqual([])

  const cellOf = (value: Run[]) => ({ paras: [], richParas: [{ runs: value }] })
  const nested = (hiddenRuns: Run[]) => ({
    type: 'docNestedTable',
    attrs: {
      model: {
        rows: [[cellOf(hiddenRuns), cellOf([run('B')])], [cellOf([run('Row')])]],
        rowRevisions: [null, { kind: 'del', author: 'Ann' }],
      },
    },
  })
  const table = (...content: object[]) => ({
    type: 'doc',
    content: [
      {
        type: 'docTable',
        content: [{ type: 'docTableRow', content: [{ type: 'docTableCell', content }] }],
      },
    ],
  })
  const doc = table(nested(runs), line(text('After')), { type: 'docCellBoxes', attrs: { boxes } })
  expect(documentPlainText(doc).text).toBe('Kept end B After Kept end Kept end Kept end\n')
  expect(hasHiddenText(doc)).toBe(true)
  expect(hasHiddenText(table(nested([run('A')])))).toBe(false)
})

const noteMark = (kind: string, id: string, attrs = {}) => ({
  type: 'docNoteRef',
  attrs: { kind, id, num: 1, ...attrs },
})

it('every visible note mark numbers its note, wherever it stands; a note without one is not listed', () => {
  const notes = {
    footnote: ['1', '2', '3', '4', '5'].map((id) => ({ id, text: `Foot ${id}` })),
    endnote: [
      { id: '1', text: 'End SECRET', leftOut: [{ text: ' SECRET', before: 'End', hidden: true }] },
    ],
  }
  const cell = (...content: object[]) => ({ type: 'docTableCell', content })
  const boxRuns = [run('Boxed'), run('9', { noteRef: { kind: 'footnote', id: '3' } })]
  const doc = docOf(
    line(text('One'), noteMark('footnote', '2'), noteMark('footnote', '1', { hidden: true })),
    { type: 'docProtected', attrs: { textboxes: [{ paras: [{ runs: boxRuns }] }] } },
    {
      type: 'docTable',
      content: [
        { type: 'docTableRow', content: [cell(line(text('Cell'), noteMark('endnote', '1')))] },
      ],
    },
    line(text('Again'), noteMark('footnote', '2'), { ...noteMark('footnote', '4'), marks: [del] }),
    line(text('Lost'), noteMark('footnote', '9')),
  )
  const content = exportContent(doc, notes)
  expect(content.hidden).toBe(true)
  expect(content.notes).toEqual([
    { kind: 'footnote', id: '2', label: '1', text: 'Foot 2', num: 1 },
    { kind: 'footnote', id: '3', label: '2', text: 'Foot 3', num: 9 },
    { kind: 'endnote', id: '1', label: 'i', text: 'End', num: 1 },
  ])
  expect(documentPlainText(doc, notes).text).toBe(
    'One[1]\nBoxed[2]\nCell[i]\nAgain[1]\nLost[3]\n\n[1] Foot 2\n[2] Foot 3\n[i] End\n',
  )
  const none = { inlineImage: () => '', block: () => '' }
  const written = blocksToHtml(content.document.content as PmNode[], none)
  const page = new DOMParser().parseFromString(
    notesInHtml(`<html><body>${written}</body></html>`, content.notes),
    'text/html',
  )
  // a note cited twice has one id to come back to
  expect(page.querySelectorAll('[id="ref-1"]')).toHaveLength(1)
  expect(page.querySelectorAll('a[href="#note-1"]')).toHaveLength(2)
  expect(page.body.lastElementChild!.className).toBe('notes')
  // a mark without its note leads nowhere
  expect(page.querySelectorAll('sup')[4]!.innerHTML).toBe('3')
})

it('a hidden note mark stays hidden when the text box around it is edited', () => {
  const marked = [run('Boxed'), run('1', { noteRef: { kind: 'footnote', id: '1', hidden: true } })]
  expect(inlineToRuns(runsToInline(marked))).toEqual(marked)
})

it('the bookmarks that links lead to are targets, those of tables and kept blocks too', () => {
  const link = (name: string) => text(name, { type: 'link', attrs: { href: `#${name}` } })
  const start = (name: string) => `<w:bookmarkStart w:id="1" w:name="${name}"/>`
  const block = (docxIndex: number, name: string) =>
    ({ docxIndex, originalXml: start(name) }) as Block
  const { document } = exportContent(
    docOf(
      line(link('_Toc1'), link('_Ref2'), link('_Ref3'), link('_Ref4'), link('missing')),
      {
        ...line(text('Head')),
        attrs: { docxIndex: 1, bookmarks: ['own'], hiddenBookmarks: ['_Toc1', '_Hlk'] },
      },
      { type: 'docProtected', attrs: { docxIndex: 2, previewText: 'Figure 1' } },
      { type: 'docProtected', attrs: { docxIndex: 3, invisibleMarker: true } },
      { type: 'docTable', attrs: { docxIndex: 4 }, content: [row('A')] },
    ),
    {},
    [block(2, '_Ref2'), block(3, '_Ref3'), block(4, '_Ref4')],
  )
  expect(document.content!.map((node) => node.attrs?.targets)).toEqual([
    undefined,
    ['_Toc1'],
    ['_Ref2'],
    undefined,
    ['_Ref3', '_Ref4'],
  ])
})

it('the notes of an export are a list linked back to their marks', () => {
  expect(notesHtml([])).toBe('')
  const html = notesHtml([
    { label: '1', text: 'One\n<two>' },
    { label: '*', anchor: 'endnote-4', text: 'Star' },
  ])
  expect(html).toContain('<li id="note-1"><a href="#ref-1">1</a>. One<br>&lt;two&gt;</li>')
  expect(html).toContain('<li id="note-endnote-4"><a href="#ref-endnote-4">*</a>. Star</li>')
})
