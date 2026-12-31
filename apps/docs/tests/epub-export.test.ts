// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md, 9. Docs and Markdown → EPUB
import { afterEach, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import { setPageGaps } from '@gladoffice/docs-core/editor/pagination-gaps'
import { COVER_PRESETS, insertCoverPage } from '@gladoffice/docs-core/editor/cover-pages'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import type { DocsHost } from '../src/web/host'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { exportEpub, exportFile, type FileActionContext } from '../src/renderer/file-actions'

const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='

// inserting a cover scrolls to it, which jsdom cannot
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

const text = (value: string) => [{ type: 'text', text: value }]

function story(): Editor {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: text('Ein Vorwort, das vor jeder Überschrift steht.') },
        { type: 'docHeading', attrs: { level: 1 }, content: text('Das Haus am Fluss') },
        { type: 'docParagraph', content: text('Es war einmal ein kleines Haus am Fluss.') },
        { type: 'docHeading', attrs: { level: 2 }, content: text('Am Ufer') },
        { type: 'docParagraph', content: text('Und dann kam der Winter über das Land.') },
      ],
    },
  })
  editors.push(editor)
  return editor
}

it('Docs exports EPUB without its dialog, with a table of contents and the first heading as title', async () => {
  setModuleLang('en')
  const editor = story()
  const host = { exportFile: vi.fn<DocsHost['exportFile']>(async () => true) }
  const ctx = {
    editor,
    doc: {
      parsed: await parseDocx(await buildBlankDocx()),
      filePath: null,
      fileName: 'Geschichte.docx',
      hash: '',
    },
    host,
    setStatus: vi.fn(),
  } as unknown as FileActionContext
  // the workspace control's export: handed back, not written, no dialog
  const file = (await exportFile(ctx, 'epub'))!
  expect(host.exportFile).not.toHaveBeenCalled()
  expect(file).toMatchObject({ name: 'Geschichte.epub', mimeType: 'application/epub+zip' })
  let zip = unzipSync(file.bytes)
  expect(strFromU8(zip['OEBPS/content.opf']!)).toContain('<dc:title>Das Haus am Fluss</dc:title>')
  // the table of contents is on by default: Heading 1 and 2
  let nav = strFromU8(zip['OEBPS/nav.xhtml']!)
  expect(nav).toContain('Am Ufer')
  // off: the navigation lists the chapters only
  const plain = (await exportFile(ctx, 'epub', undefined, { toc: false }))!
  zip = unzipSync(plain.bytes)
  nav = strFromU8(zip['OEBPS/nav.xhtml']!)
  expect(nav).not.toContain('Am Ufer')
  expect(nav).toContain('Das Haus am Fluss')
})

it('an EPUB has the accepted text and its notes, without deletions, headers and page notes', async () => {
  setModuleLang('en')
  const deleted = [{ type: 'del', attrs: { author: 'Ann' } }]
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docHeading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'OLDTITLE ', marks: deleted }, ...text('Prices')],
        },
        {
          type: 'docParagraph',
          content: [
            ...text('The price is '),
            { type: 'text', text: 'DELETEDTEXT', marks: deleted },
            { type: 'text', text: '1470', marks: [{ type: 'ins', attrs: { author: 'Ann' } }] },
            { type: 'docNoteRef', attrs: { kind: 'footnote', id: '7', num: 1 } },
          ],
        },
        {
          type: 'docHeading',
          attrs: { level: 1, docxIndex: 3, hiddenBookmarks: ['_Ref9', '_Hlk9'] },
          content: text('Second'),
        },
        {
          type: 'docParagraph',
          content: [
            { ...text('Back')[0]!, marks: [{ type: 'link', attrs: { href: '#_Ref9' } }] },
            ...text(' next page.'),
          ],
        },
        {
          type: 'docProtected',
          attrs: {
            docxIndex: 5,
            blockType: 'passthrough',
            previewText: 'Figure 1',
            fieldDisplay: { kind: 'text', left: 'Figure 1' },
            leftOut: [
              { text: '', before: 'Figure 1', hidden: false, note: { kind: 'footnote', id: '8' } },
            ],
          },
        },
      ],
    },
  })
  editors.push(editor)
  const strip = (className: string, value: string) =>
    Object.assign(document.createElement('div'), { className, textContent: value })
  setPageGaps(editor.view, [
    {
      el: editor.view.dom.children[2] as HTMLElement,
      metrics: { marginTop: 96, marginBottom: 96, marginLeft: 90, marginRight: 90 },
      notes: () => [strip('page-gap-notes', '1 PAGENOTE')],
      hfEls: [() => strip('page-hf page-hf-header page-gap-hf', 'HEADERTEXT')],
    },
  ] as unknown as Parameters<typeof setPageGaps>[1])
  const ctx = {
    editor,
    doc: {
      parsed: await parseDocx(await buildBlankDocx()),
      filePath: null,
      fileName: 'a.docx',
      hash: '',
    },
    footnotes: [
      {
        id: '7',
        text: 'Without tax. SECRETNOTE',
        leftOut: [{ text: ' SECRETNOTE', before: 'out tax.', hidden: true }],
      },
      { id: '8', text: 'Drawn by hand.' },
    ],
    endnotes: [],
    host: { exportFile: vi.fn(async () => true) },
    setStatus: vi.fn(),
  } as unknown as FileActionContext
  const zip = unzipSync((await exportFile(ctx, 'epub'))!.bytes)
  const book = Object.keys(zip)
    .filter((name) => /\.(xhtml|opf|ncx)$/.test(name))
    .map((name) => strFromU8(zip[name]!))
    .join('')
  expect(book).not.toMatch(
    /_Hlk9|SECRETNOTE|DELETEDTEXT|OLDTITLE|HEADERTEXT|PAGENOTE|doc-ins|page-gap/,
  )
  expect(strFromU8(zip['OEBPS/content.opf']!)).toContain('<dc:title>Prices</dc:title>')
  const first = strFromU8(zip['OEBPS/chapter-1.xhtml']!)
  const last = strFromU8(zip['OEBPS/chapter-2.xhtml']!)
  expect(first).toContain('The price is 1470')
  // the notes stand at the end, linked both ways across the chapters
  expect(first).toContain('href="chapter-2.xhtml#note-footnote-7"')
  expect(last).toContain('Without tax.')
  expect(last).toContain('href="chapter-1.xhtml#ref-footnote-7"')
  // a caption's note, and a link to one of Word's own bookmarks
  expect(last).toContain('Drawn by hand.')
  expect(last).toMatch(/Figure 1<span id="ref-footnote-8"[^>]*><a href="#note-footnote-8"/)
  expect(last).toContain('<span id="_Ref9"')
  expect(last).toContain('href="#_Ref9"')
  // the HTML export lists it too
  const page = new TextDecoder().decode((await exportFile(ctx, 'html'))!.bytes)
  expect(page).toContain('Without tax.')
  expect(page).not.toMatch(/DELETEDTEXT|HEADERTEXT|PAGENOTE/)
})

it('an EPUB has the authors and title of Info, the cover page apart, and a notice of what it lacks', async () => {
  setModuleLang('en')
  const toasts: string[] = []
  setToastEmitter((toast) => toasts.push(toast.text))
  toasts.length = 0 // one of an earlier test waited for this
  const editor = story()
  insertCoverPage(editor, COVER_PRESETS[0]!)
  // the empty paragraph after the cover is on the next page
  let next = 0
  editor.state.doc.forEach((node, at) => {
    if (node.attrs.hiddenBookmarks?.includes('_GladOfficeCoverPageEnd')) next = at + 1
  })
  editor.commands.insertContentAt(next, 'Zuerst dies.')
  const parsed = await parseDocx(await buildBlankDocx())
  const ctx = {
    editor,
    doc: { parsed, filePath: null, fileName: 'a.docx', hash: '' },
    docInfo: { title: 'Winter', authors: [{ name: 'Ana Lee' }], language: ['de-AT'] },
    header: { text: 'Kopf' },
    hfVariants: {},
    host: { exportFile: vi.fn(async () => true) },
    setStatus: vi.fn(),
  } as unknown as FileActionContext
  const opfOf = async (context: FileActionContext) => {
    const zip = unzipSync((await exportFile(context, 'epub'))!.bytes)
    return { zip, opf: strFromU8(zip['OEBPS/content.opf']!) }
  }
  const { zip, opf } = await opfOf(ctx)
  expect(opf).toContain('<dc:title>Winter</dc:title><dc:language>de-AT</dc:language>')
  expect(opf).toContain('<dc:creator>Ana Lee</dc:creator>')
  const cover = strFromU8(zip['OEBPS/chapter-1.xhtml']!)
  expect(cover).toContain('Document title')
  expect(cover).not.toMatch(/Zuerst dies|Ein Vorwort/)
  expect(strFromU8(zip['OEBPS/chapter-2.xhtml']!)).toContain('Ein Vorwort')
  expect(toasts).toEqual(['An e-book has no fixed pages: headers and footers are left out.'])
  setToastEmitter(null)
  // what a save would scrub is in no export either
  const scrubbed = { ...ctx, removePersonalInfo: true, removePersonalInfoDirty: true }
  expect((await opfOf(scrubbed)).opf).not.toContain('Ana Lee')
})

it('the language of an EPUB is not that of its hidden text', async () => {
  const hidden = 'The quick brown fox jumps over the lazy dog and runs away. '.repeat(20)
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            {
              type: 'text',
              text: hidden,
              marks: [{ type: 'docTextStyle', attrs: { vanish: true } }],
            },
            ...text('كان هناك بيت صغير على ضفة النهر، ثم جاء الشتاء على البلاد.'),
          ],
        },
      ],
    },
  })
  editors.push(editor)
  const ctx = {
    editor,
    doc: { parsed: await parseDocx(await buildBlankDocx()), filePath: null, fileName: 'a.docx' },
    host: { exportFile: vi.fn(async () => true) },
    setStatus: vi.fn(),
  } as unknown as FileActionContext
  const opf = strFromU8(unzipSync((await exportFile(ctx, 'epub'))!.bytes)['OEBPS/content.opf']!)
  expect(opf).toContain('<dc:language>ar</dc:language>')
  expect(opf).toContain('page-progression-direction="rtl"')
})

it('a document with headings saves as an EPUB with a table of contents', async () => {
  setModuleLang('en')
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docHeading', attrs: { level: 1 }, content: text('Erster Teil') },
        { type: 'docParagraph', content: text('Es war einmal ein kleines Haus am Fluss.') },
        { type: 'docHeading', attrs: { level: 2 }, content: text('Am Ufer') },
        {
          type: 'docParagraph',
          content: [
            ...text('Das Bild zeigt den Fluss und die Brücke.'),
            { type: 'docInlineImage', attrs: { dataUrl: picture, widthPx: 1, heightPx: 1 } },
          ],
        },
        { type: 'docHeading', attrs: { level: 1 }, content: text('Zweiter Teil') },
        { type: 'docParagraph', content: text('Und dann kam der Winter über das Land.') },
      ],
    },
  })
  editors.push(editor)
  const host = { exportFile: vi.fn<DocsHost['exportFile']>(async () => true) }
  const ok = await exportEpub({
    editor,
    doc: {
      parsed: await parseDocx(await buildBlankDocx()),
      filePath: null,
      fileName: 'Geschichte.docx',
      hash: '',
    },
    host,
    setStatus: vi.fn(),
  })
  expect(ok).toBe(true)
  const file = host.exportFile.mock.calls[0]![0]
  expect(file).toMatchObject({ name: 'Geschichte.epub', mimeType: 'application/epub+zip' })
  const zip = unzipSync(file.bytes)
  // Heading 1 starts a chapter; Heading 1 and 2 make the table of contents
  const nav = strFromU8(zip['OEBPS/nav.xhtml']!)
  expect(nav).toContain('Erster Teil')
  expect(nav).toContain('Am Ufer')
  expect(nav).toContain('Zweiter Teil')
  expect(Object.keys(zip).filter((name) => /chapter-\d+\.xhtml$/.test(name))).toHaveLength(2)
  // the picture is inside the book
  expect(Object.keys(zip).some((name) => /^OEBPS\/images\/.+\.png$/.test(name))).toBe(true)
  // the title from the document, the language from its text
  const opf = strFromU8(zip['OEBPS/content.opf']!)
  expect(opf).toContain('<dc:title>Geschichte</dc:title>')
  expect(opf).toContain('<dc:language>de</dc:language>')
})
