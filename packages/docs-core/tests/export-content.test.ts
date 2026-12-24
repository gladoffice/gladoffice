// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out
import { expect, it } from 'vitest'
import type { Run } from '@gladoffice/docx-engine'
import { hasHiddenText, keptLines, notesHtml, readerContent } from '../src/export-content'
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
const rowDel = { rowRevision: { kind: 'del' } }

it('an export leaves out hidden text and what Track Changes deleted, rows and tables too', () => {
  const doc = {
    type: 'doc',
    content: [
      line(text('Kept '), text('SECRET', hidden), text('GONE', del), text('end')),
      { type: 'docTable', content: [row('Row A'), row('Row B', rowDel)] },
      { type: 'docTable', content: [row('Row C', rowDel)] },
      { type: 'docProtected', attrs: { blockRevision: { kind: 'del' } } },
      { ...line(text('Gone', del)), attrs: { paraMarkDel: '{}' } },
      { ...line(text('Joined ')), attrs: { paraMarkDel: '{}' } },
      line(text('text')),
    ],
  }
  expect(readerContent(doc)).toEqual({
    type: 'doc',
    content: [
      line(text('Kept '), text('end')),
      { type: 'docTable', content: [row('Row A')] },
      line(text('Joined '), text('text')),
    ],
  })
  expect(documentPlainText(doc).text).toBe('Kept end\nRow A\nJoined text\n')
  expect(hasHiddenText(doc)).toBe(true)
  expect(hasHiddenText({ type: 'doc', content: [line(text('Kept'), text('GONE', del))] })).toBe(
    false,
  )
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
  expect(keptLines({ attrs: { ...attrs, textboxes: boxes } })).toEqual([
    'Kept end',
    'Kept end',
    'Kept end Kept end',
  ])
  expect(keptLines({ attrs: { previewText: 'Figure 1 \n\n site' } })).toEqual(['Figure 1', 'site'])
  expect(keptLines({ attrs: { blockType: 'image', previewText: 'A photo' } })).toEqual([])
  // a caption's or contents line's come from what the editor shows, edited or inserted
  const typed = { kind: 'tocLine', num: '2', left: 'New title', right: '7' }
  expect(keptLines({ attrs: { previewText: 'Old title3', fieldDisplay: typed } })).toEqual([
    '2 New title 7',
  ])
  expect(keptLines({ attrs: { fieldDisplay: { ...typed, deleted: true } } })).toEqual([])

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

it('the notes of an export are a list linked back to their marks', () => {
  expect(notesHtml([])).toBe('')
  const html = notesHtml([
    { label: '1', text: 'One\n<two>' },
    { label: '*', anchor: 'endnote-4', text: 'Star' },
  ])
  expect(html).toContain('<li id="note-1"><a href="#ref-1">1</a>. One<br>&lt;two&gt;</li>')
  expect(html).toContain('<li id="note-endnote-4"><a href="#ref-endnote-4">*</a>. Star</li>')
})
