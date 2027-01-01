// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out: one walk over the document
// chooses the words of every export
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { buildBlankDocx, parseDocx, readSections } from '@gladoffice/docx-engine'
import { insertNoteRef } from '@gladoffice/docs-core/ai/note-ops'
import { blocksToPmDoc, pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { latexParserReady } from '@gladoffice/docs-core/editor/equation'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { everyExport, exported, lettersOf, opened, type Notes } from './export-harness'

const FIXTURES = join(__dirname, '../../../fixtures/docs')

beforeAll(async () => {
  setModuleLang('en')
  await latexParserReady
})

/** a box drawn before the line it stands beside, as Word reads it after: compared without order */
const REORDERED = [
  '08-textboxes-shapes.docx',
  '23-chinese-vertical.docx',
  '31-newsletter-layout.docx',
]

it.each(readdirSync(FIXTURES).filter((name) => name.endsWith('.docx')))(
  'every export of %s has the words of the walk',
  async (name) => {
    const parsed = await parseDocx(new Uint8Array(readFileSync(join(FIXTURES, name))))
    const content = blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))
    const { exports } = await everyExport(
      await opened(content, parsed as Notes, parsed),
      parsed.blocks,
    )
    const order = (all: string) => (REORDERED.includes(name) ? [...all].sort().join('') : all)
    for (const [format, [written, expected]] of Object.entries(exports)) {
      expect(expected).not.toBe('')
      expect(order(written), format).toBe(order(expected))
    }
  },
  60_000,
)

const text = (value: string, ...marks: { type: string; attrs?: object }[]) => ({
  type: 'text',
  text: value,
  marks,
})
const line = (...content: JSONContent[]) => ({ type: 'docParagraph', content })
const picture = (wrap: string) => ({
  type: 'docInlineImage',
  attrs: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', wrap },
})

it('a view that hides text, and a picture in front of or behind it, take nothing from the export', async () => {
  const { editor, ctx } = await opened({
    type: 'doc',
    content: [
      { type: 'docHeading', attrs: { level: 1 }, content: [text('Head')] },
      line(text('Anchors '), picture('front'), text('a picture')),
      line(text('Shown'), text('HIDDEN', { type: 'docTextStyle', attrs: { vanish: true } })),
      {
        type: 'docProtected',
        attrs: { textboxes: [{ paras: [{ runs: [{ text: 'Boxed' }] }] }] },
      },
    ],
  })
  // the classes the layout puts on whole paragraphs, and a view that shows headings only
  const [, anchor, first] = editor.view.dom.children
  anchor!.classList.add('doc-anchor-origin')
  first!.classList.add('page-break-lead')
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = '.ProseMirror > :not(h1) { display: none }'
  const { page, book } = await exported(ctx)
  for (const root of [page, book]) {
    expect(lettersOf(root)).toBe('HeadAnchorsapictureShownBoxed')
    expect(root.querySelectorAll('img')).toHaveLength(1)
  }
})

it('drops text, rows, cells and blocks deleted with Track Changes, index marks and field codes', async () => {
  const del = { type: 'del', attrs: { author: 'Ann' } }
  const gone = { kind: 'del', author: 'Ann' }
  const cell = (value: string, attrs = {}) => ({
    type: 'docTableCell',
    attrs,
    content: [line(text(value))],
  })
  const row = (attrs: object, ...content: JSONContent[]) => ({
    type: 'docTableRow',
    attrs,
    content,
  })
  const { ctx } = await opened({
    type: 'doc',
    content: [
      { type: 'docProtected', attrs: { previewText: 'BLOCK', blockRevision: gone } },
      { ...line(text('MARK', del)), attrs: { paraMarkDel: '{"author":"Ann"}' } },
      line(text('PARAGRAPH', del)),
      line(
        text('Kept'),
        text('GONE', del),
        { type: 'docXeMark', attrs: { term: 'TERM' } },
        text(' a'),
        { type: 'docNoteRef', attrs: { kind: 'footnote', id: '1' }, marks: [del] },
        text('b', { type: 'bold' }),
      ),
      {
        type: 'docTable',
        content: [
          row({ rowRevision: gone }, cell('ROW'), cell('ROW')),
          row({}, cell('cell'), cell('CELL', { cellRevision: gone })),
        ],
      },
    ],
  })
  const { page } = await exported(ctx)
  expect(lettersOf(page)).toBe('Keptabcell')
  expect(page.innerHTML).not.toMatch(/TERM|<sup/)
  expect(page.querySelectorAll('p')).toHaveLength(2)
  expect(page.querySelectorAll('td')).toHaveLength(1)
})

it('joins a paragraph whose mark is deleted with the next one', async () => {
  const del = { type: 'del', attrs: { author: 'Ann' } }
  const joins = (content: JSONContent, bookmarks: string[] | null = null) => ({
    ...content,
    attrs: { paraMarkDel: '{"author":"Ann"}', bookmarks },
  })
  const cell = (...content: JSONContent[]) => ({
    type: 'docTable',
    content: [{ type: 'docTableRow', content: [{ type: 'docTableCell', content }] }],
  })
  const made = await opened({
    type: 'doc',
    content: [
      line(text('To two', { type: 'link', attrs: { href: '#two' } })),
      joins(line(text('gone', del))),
      joins(line(text('One '))),
      joins(line(text('two '), text('gone', del)), ['two']),
      line(text('three')),
      joins(line(text('Last'))),
      cell(joins(line(text('in '))), line(text('cell'))),
      joins(line(text('gone', del))),
      line(text('gone', del)),
      line(text('End')),
    ],
  })
  const { page, exports, markdown } = await everyExport(made)
  const lines = (selector: string) =>
    [...page.querySelectorAll(selector)].map((each) => each.textContent)
  expect(lines('.doc > p')).toEqual(['To two', 'One two three', 'Last', 'End'])
  expect(lines('td p')).toEqual(['in cell'])
  expect(page.querySelector('#two')!.parentElement!.textContent).toBe('One two three')
  expect(markdown).toContain('One two three\n\nLast\n\n')
  for (const [format, [written, expected]] of Object.entries(exports))
    expect(written, format).toBe(expected)
})

it('a kept block is written without the labels the editor draws on it, and with words it does not draw', async () => {
  const kept = (attrs: object) => ({ type: 'docProtected', attrs })
  const { ctx } = await opened({
    type: 'doc',
    content: [
      line(text('Body')),
      kept({ label: 'Field (DOCPROPERTY)', blockType: 'passthrough' }),
      kept({ label: 'Field (DOCPROPERTY)', blockType: 'passthrough', previewText: 'Field 7' }),
      kept({ previewText: 'Words\nbeside', fieldDisplay: { kind: 'pageBreak' } }),
      kept({ blockType: 'image', brokenImage: true, previewText: 'A photo' }),
    ],
  })
  const { page } = await exported(ctx)
  expect(page.innerHTML).toContain('<p>Words</p><p>beside</p>')
  expect(lettersOf(page)).toBe('BodyField7Wordsbeside')
})

it('of a word deleted and typed again in a text box, the one that stays is written', async () => {
  const run = (value: string, more = {}) => ({ text: value, ...more })
  const del = { del: { author: 'Ann' } }
  const runs = [run('the', del), run('the'), run(' cat', del), run(' cat sat')]
  const { ctx } = await opened({
    type: 'doc',
    content: [{ type: 'docProtected', attrs: { textboxes: [{ paras: [{ runs }] }] } }],
  })
  expect(lettersOf((await exported(ctx)).page)).toBe('thecatsat')
})

it("a caption's note keeps a number of its own after a note is inserted", async () => {
  const mark = (id: string, num: number) => ({
    type: 'docNoteRef',
    attrs: { kind: 'footnote', id, num },
  })
  const caption = {
    type: 'docProtected',
    attrs: {
      blockType: 'passthrough',
      previewText: 'Figure 1',
      fieldDisplay: { kind: 'text', left: 'Figure 1' },
      leftOut: [
        { text: '', before: 'Figure 1', hidden: false, note: { kind: 'footnote', id: '2' } },
      ],
    },
  }
  const parsed = {
    ...(await parseDocx(await buildBlankDocx())),
    noteNumbers: { 'footnote:1': 5, 'footnote:2': 6, 'footnote:3': 7 },
  }
  const footnotes = ['1', '2', '3', '4'].map((id) => ({ id, text: `Note ${id}` }))
  const content = [line(text('One'), mark('1', 5)), caption, line(text('End'), mark('3', 7))]
  const { editor, ctx } = await opened(
    { type: 'doc', content },
    { footnotes, endnotes: [] },
    parsed,
  )
  const marks = async () => {
    const { page } = await exported(ctx)
    return [...page.querySelectorAll('sup')].map((sup) => sup.textContent)
  }
  // as Word shows them: this document starts at 5
  expect(await marks()).toEqual(['5', '6', '7'])
  insertNoteRef(editor, 'footnote', '4', editor.state.doc.content.size - 1)
  expect(await marks()).toEqual(['1', '2', '3', '4'])
})
