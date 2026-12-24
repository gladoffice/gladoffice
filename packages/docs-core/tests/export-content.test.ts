// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out
import { expect, it } from 'vitest'
import { hasHiddenText, notesHtml, readerContent } from '../src/export-content'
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
      { ...line(text('Block')), attrs: { blockRevision: { kind: 'del' } } },
    ],
  }
  expect(readerContent(doc)).toEqual({
    type: 'doc',
    content: [line(text('Kept '), text('end')), { type: 'docTable', content: [row('Row A')] }],
  })
  expect(documentPlainText(doc).text).toBe('Kept end\nRow A\n')
  expect(hasHiddenText(doc)).toBe(true)
  expect(hasHiddenText({ type: 'doc', content: [line(text('Kept'), text('GONE', del))] })).toBe(
    false,
  )
  // text the run itself shows again under a hidden style
  const shown = { type: 'docTextStyle', attrs: { vanish: false } }
  expect(hasHiddenText(line(text('Shown', shown)))).toBe(false)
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
