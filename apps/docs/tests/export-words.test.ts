// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out: one walk over the document
// chooses the words of every export
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { Editor, type JSONContent } from '@tiptap/core'
import { buildBlankDocx, parseDocx, readSections } from '@gladoffice/docx-engine'
import { blocksToHtml } from '@gladoffice/docs-core/ai/protocol'
import { insertNoteRef } from '@gladoffice/docs-core/ai/note-ops'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions, TABLE_TRAILING_SKIP } from '@gladoffice/docs-core/editor/extensions'
import { exportContent } from '@gladoffice/docs-core/export-content'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { exportFile, type FileActionContext } from '../src/renderer/file-actions'
import { encodeDocsAs } from '../src/web/save-as'

const FIXTURES = join(__dirname, '../../../fixtures/docs')

const editors: Editor[] = []
beforeAll(() => setModuleLang('en'))
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
  document.head.querySelectorAll('style').forEach((style) => style.remove())
})

interface Notes {
  footnotes: { id: string; text: string }[]
  endnotes: { id: string; text: string }[]
}

async function opened(content: JSONContent, notes?: Notes, parsed?: object) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  editors.push(editor)
  editor.chain().setMeta(TABLE_TRAILING_SKIP, true).setContent(content).run()
  const { footnotes = [], endnotes = [] } = notes ?? {}
  const ctx = {
    editor,
    doc: {
      parsed: parsed ?? (await parseDocx(await buildBlankDocx())),
      filePath: null,
      fileName: 'a.docx',
      hash: '',
    },
    footnotes,
    endnotes,
    host: { exportFile: vi.fn(async () => true) },
    setStatus: vi.fn(),
  } as unknown as FileActionContext
  return { editor, ctx, notes: { footnote: footnotes, endnote: endnotes } }
}

const bodyOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body

/** File > Export > HTML, and its body as an EPUB's chapters. */
async function exported(ctx: FileActionContext) {
  const page = bodyOf(new TextDecoder().decode((await exportFile(ctx, 'html'))!.bytes))
  const zip = unzipSync((await exportFile(ctx, 'epub'))!.bytes)
  const chapters = Object.keys(zip).filter((name) => /chapter-\d+\.xhtml$/.test(name))
  chapters.sort((a, b) => parseInt(a.split('-')[1]!) - parseInt(b.split('-')[1]!))
  const book = document.createElement('div')
  for (const name of chapters) book.append(...bodyOf(strFromU8(zip[name]!)).childNodes)
  return { page, book }
}

/** an equation is LaTeX, MathML or its parts, as the format has it */
const withoutEquations = (node: JSONContent): JSONContent => ({
  ...node,
  ...(node.content && {
    content: node.content
      .filter((each) => each.type !== 'docInlineMath' && !each.attrs?.formulaDisplay)
      .map(withoutEquations),
  }),
})

/** a box drawn before the line it stands beside, as Word reads it after: compared without order */
const REORDERED = ['08-textboxes-shapes.docx', '23-chinese-vertical.docx']

const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '')

/** the words of an exported page: a drawing's and a phonetic guide's are the look's */
function lettersOf(root: Element): string {
  root.querySelectorAll('svg, rt, script, style').forEach((el) => el.remove())
  return letters(root.textContent!)
}

const walkWords = (node: JSONContent): string =>
  String(node.text ?? (node.type === 'docNoteRef' ? node.attrs!.label : node.attrs?.base) ?? '') +
  (node.content ?? []).map(walkWords).join('')

it.each(readdirSync(FIXTURES).filter((name) => name.endsWith('.docx')))(
  'every export of %s has the words of the walk',
  async (name) => {
    const parsed = await parseDocx(new Uint8Array(readFileSync(join(FIXTURES, name))))
    const content = blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))
    const { editor, ctx, notes } = await opened(withoutEquations(content), parsed as Notes, parsed)
    const source = editor.getJSON()
    const walk = exportContent(source, notes, parsed.blocks)
    const words = letters(
      walkWords(walk.document) + walk.notes.map((note) => note.label + note.text).join(''),
    )
    expect(words).not.toBe('')

    const { page, book } = await exported(ctx)
    const order = (all: string) => (REORDERED.includes(name) ? [...all].sort().join('') : all)
    expect(order(lettersOf(page)), 'File > Export > HTML').toBe(order(words))
    expect(order(lettersOf(book)), 'File > Export > EPUB').toBe(order(words))
    const saved = async (target: 'txt' | 'html') => {
      const input = { title: 'T', document: () => source, notes: () => notes }
      return new TextDecoder().decode((await encodeDocsAs(target, input as never)).bytes)
    }
    expect(letters(await saved('txt')), 'Plain text').toBe(words)
    expect(lettersOf(bodyOf(await saved('html'))), 'Web Page').toBe(words)
    const none = { inlineImage: () => '', block: () => '' }
    const body = bodyOf(blocksToHtml(walk.document.content as PmNode[], none))
    body
      .querySelectorAll<HTMLElement>('sup[data-note]')
      .forEach((mark) => mark.append(mark.dataset.note!))
    expect(lettersOf(body), 'CLI').toBe(letters(walkWords(walk.document)))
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
      { ...line(text('BLOCK')), attrs: { blockRevision: gone } },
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
