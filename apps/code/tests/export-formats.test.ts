// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md 10.7: Export to Word and Export to EPUB without a dialog
import { afterEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { writeEpub } from '@gladoffice/ebook/epub-write'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { codeExportFormats } from '../src/export-formats'
import { mountEditor } from '../src/index'

// the book the EPUB writer is handed, to read its title and contents without unzipping
type Book = Parameters<typeof writeEpub>[0]
const books: Book[] = []
vi.mock('@gladoffice/ebook/epub-write', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gladoffice/ebook/epub-write')>()
  return {
    ...actual,
    writeEpub: (book: Book, now?: Date) => {
      books.push(structuredClone(book))
      return actual.writeEpub(book, now)
    },
  }
})

function context(file: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}
const file = (name: string, text: string): OfficeFile => ({
  id: 'f1',
  name,
  bytes: new TextEncoder().encode(text),
  mimeType: 'text/plain',
  lastModified: 1,
})

afterEach(() => document.body.replaceChildren())

describe('Code & Text export formats', () => {
  it('lists Word for Markdown and HTML and EPUB for Markdown only', () => {
    const ids = (name: string) => codeExportFormats(name).map((format) => format.id)
    expect(ids('a.md')).toEqual(['docx', 'epub'])
    expect(ids('a.MARKDOWN')).toEqual(['docx', 'epub'])
    expect(ids('a.html')).toEqual(['docx'])
    expect(ids('a.htm')).toEqual(['docx'])
    expect(ids('a.txt')).toEqual([])
    expect(ids('Untitled')).toEqual([])
  })

  it('Code & Text exports Word and EPUB without a dialog', async () => {
    const ctx = context(
      file('notes.md', 'Intro line.\n\n# The river\n\nText.\n\n## Banks\n\nMore.\n'),
    )
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    expect(handle.exportFormats!().map((format) => format.id)).toEqual(['docx', 'epub'])

    const word = await handle.exportAs!('docx')
    expect(word).toMatchObject({
      name: 'notes.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    })
    expect([...word.bytes.slice(0, 2)]).toEqual([0x50, 0x4b])
    // the Word file holds the text: the headings as heading styles, the paragraphs as text
    const documentXml = strFromU8(unzipSync(word.bytes)['word/document.xml']!)
    for (const text of ['Intro line.', 'The river', 'Text.', 'Banks', 'More.'])
      expect(documentXml).toContain(`>${text}<`)
    expect(documentXml).toMatch(/<w:pStyle w:val="Heading1"\/>[\s\S]*?The river/)
    expect(documentXml).toMatch(/<w:pStyle w:val="Heading2"\/>[\s\S]*?Banks/)

    books.length = 0
    const epub = await handle.exportAs!('epub')
    expect(epub).toMatchObject({ name: 'notes.epub', mimeType: 'application/epub+zip' })
    // the first heading is the title; the contents list Heading 1 and 2 by default
    expect(books[0]!.metadata.title).toBe('The river')
    expect(books[0]!.toc.map((entry) => entry.label)).toEqual(['The river'])
    expect(books[0]!.toc[0]!.children?.map((entry) => entry.label)).toEqual(['Banks'])
    // the book's own files carry the text of every chapter
    const parts = unzipSync(epub.bytes)
    const chapters = Object.keys(parts)
      .filter((path) => /chapter-\d+\.xhtml$/.test(path))
      .map((path) => strFromU8(parts[path]!))
      .join('\n')
    for (const text of ['Intro line.', 'The river', 'Text.', 'Banks', 'More.'])
      expect(chapters).toContain(text)
    // the option group's table of contents off
    await handle.exportAs!('epub', { settings: { toc: false } })
    expect(books[1]!.toc).toEqual([])
    // handed back, never written
    expect(ctx.exportFile).not.toHaveBeenCalled()
    await expect(handle.exportAs!('pdf')).rejects.toMatchObject({ code: 'unsupported' })
    handle.dispose()

    // HTML writes Word only
    const page = await mountEditor(
      document.body.appendChild(document.createElement('div')),
      context(file('page.html', '<h1>Page</h1><p>Body.</p>')),
    )
    expect(page.exportFormats!().map((format) => format.id)).toEqual(['docx'])
    await expect(page.exportAs!('epub')).rejects.toMatchObject({ code: 'unsupported' })
    page.dispose()
  }, 30_000)
})
