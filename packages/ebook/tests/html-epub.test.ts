// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { jpegMetadata } from '@gladoffice/ooxml-repair/jpeg'
import { toBase64 } from '@gladoffice/platform/base64'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { htmlToBook, htmlToEpub, markdownToEpub } from '../src/html-epub'
import { PNG } from './fixtures'

afterEach(() => vi.unstubAllGlobals())

const dataUrl = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`

describe('html-epub', () => {
  const options = { title: 'Book', language: 'en' }
  it('EPUB preserves equations alone and beside text as MathML', async () => {
    const { book } = await markdownToEpub('$$x+y$$\n\n# More\n\nText\n\n$$x+y$$', options)
    expect(book.chapters).toHaveLength(2)
    for (const chapter of book.chapters) {
      expect(chapter.xhtml).toContain('<math')
      expect(chapter.xhtml).toContain('x+y')
    }
  })

  it('EPUB shows completed and open tasks before their labels', async () => {
    const { book } = await markdownToEpub('- [x] Paid\n- [ ] Due', options)
    expect(book.chapters[0]!.xhtml.replace(/<[^>]+>/g, '')).toContain('☑ Paid☐ Due')
  })

  it('EPUB links to headings in this chapter and the next', async () => {
    const { book } = await markdownToEpub(
      '# Intro\n\n[Read terms](#terms) [Here](#this-page)\n\n## This page\n\n# Terms',
      options,
    )
    expect(book.chapters[0]!.xhtml).toContain('href="chapter-2.xhtml#terms"')
    expect(book.chapters[1]!.xhtml).toContain('id="terms"')
    expect(book.chapters[0]!.xhtml).toContain('href="#this-page"')
  })

  it('the first picture before any text is the cover; chapters split at Heading 1', async () => {
    const book = await htmlToBook(
      `<p><img src="${dataUrl}" alt="Cover"></p>` +
        `<h1>One</h1><p>First.</p><h2>One A</h2><p>More <img src="${dataUrl}" alt="pic"></p>` +
        `<h1>Two</h1><p>Second <img src="https://example.com/x.png" alt="remote"></p>` +
        `<script>alert(1)</script>`,
      { title: 'My Book', language: 'en' },
    )
    expect(book.cover?.mediaType).toBe('image/png')
    expect(book.chapters.map((c) => c.title)).toEqual(['One', 'Two'])
    expect(book.toc.map((e) => e.label)).toEqual(['One', 'Two'])
    expect(book.toc[0]!.children!.map((e) => e.label)).toEqual(['One A'])
    expect(book.files).toHaveLength(2)
    // nothing named elsewhere is kept, no scripts
    expect(book.chapters[1]!.xhtml).not.toContain('example.com')
    expect(book.chapters[1]!.xhtml).toContain('remote')
    expect(book.chapters.map((c) => c.xhtml).join('')).not.toContain('<script')
  })

  it('a picture after text is not a cover, and text before Heading 1 is a chapter', async () => {
    const book = await htmlToBook(`<p>Intro</p><p><img src="${dataUrl}"></p><h1>One</h1><p>x</p>`, {
      title: 'Doc',
      language: 'fr',
    })
    expect(book.cover).toBeUndefined()
    expect(book.chapters.map((c) => c.title)).toEqual(['Doc', 'One'])
  })

  it('keeps data: pictures where the page may not fetch them (the app CSP has no data: in connect-src)', async () => {
    // the app's connect-src refuses data: URLs, so fetch fails for them
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).startsWith('data:')) throw new TypeError('Failed to fetch')
        return new Response(new Uint8Array(PNG))
      }),
    )
    const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>')}`
    const book = await htmlToBook(
      `<p>Text <img src="${dataUrl}" alt="inline"> more</p>` +
        `<table><tr><td><img src="${dataUrl}" alt="cell"></td></tr></table>` +
        `<p><img src="${svg}" alt="drawing"></p>`,
      { title: 'Pictures', language: 'en' },
    )
    expect(book.files.map((f) => f.mediaType)).toEqual(['image/png', 'image/png', 'image/svg+xml'])
    expect([...book.files[0]!.bytes]).toEqual([...PNG])
    const xhtml = book.chapters.map((c) => c.xhtml).join('')
    expect(xhtml.match(/<img /g)).toHaveLength(3)
    expect(xhtml).not.toContain('data:')
  })

  it('a link reaches its target in another chapter, and one without a target is plain text', async () => {
    const book = await htmlToBook(
      '<h1>One</h1><p id="ref-1">Text <a href="#note-1">1</a> <a href="#gone">dead</a></p>' +
        '<h1>Two</h1><ol><li id="note-1"><a href="#ref-1">1</a>. Note <a href="#note-1">self</a></li></ol>',
      { title: 'T', language: 'en' },
    )
    expect(book.chapters[0]!.xhtml).toContain(
      '<a href="chapter-2.xhtml#note-1" epub:type="noteref">1</a>',
    )
    expect(book.chapters[0]!.xhtml).toContain('<a>dead</a>')
    expect(book.chapters[1]!.xhtml).toContain('<a href="chapter-1.xhtml#ref-1">1</a>')
    expect(book.chapters[1]!.xhtml).toContain('<a href="#note-1" epub:type="noteref">self</a>')
  })

  it("a photo's camera data stays out of the book", async () => {
    const docx = join(import.meta.dirname, '../../ooxml-repair/tests/fixtures/hidden-data.docx')
    const photo = unzipSync(readFileSync(docx))['word/media/photo.jpg']!
    expect(jpegMetadata(photo)?.kinds).toContain('GPS')
    const img = `<img src="data:image/jpeg;base64,${toBase64(photo)}">`
    const book = await htmlToBook(`${img}<p>Text ${img}</p>`, { title: 'T', language: 'en' })
    expect(book.files).toHaveLength(2)
    for (const file of book.files) expect(jpegMetadata(file.bytes)).toBeNull()
  })

  it('writes an EPUB', async () => {
    const files = unzipSync(await htmlToEpub('<h1>A</h1><p>b</p>', { title: 'T', language: 'en' }))
    expect(strFromU8(files.mimetype!)).toBe('application/epub+zip')
    expect(strFromU8(files['OEBPS/chapter-1.xhtml']!)).toContain('<h1 id="h-1">A</h1>')
  })

  it('markdownToEpub titles the book with the first heading, else the file name, and can drop the headings from the navigation', async () => {
    const md = 'Intro line.\n\n# The river\n\nText.\n\n## Banks\n\nMore.\n'
    const { book, bytes } = await markdownToEpub(md, {
      title: 'notes',
      language: 'de',
      headingTitle: true,
    })
    expect(book.metadata).toMatchObject({ title: 'The river', language: 'de' })
    expect(book.toc.map((entry) => entry.label)).toEqual(['The river'])
    expect(book.toc[0]!.children?.map((entry) => entry.label)).toEqual(['Banks'])
    expect(strFromU8(unzipSync(bytes).mimetype!)).toBe('application/epub+zip')
    // the menu's book keeps the file name; no heading falls back to it as well
    expect((await markdownToEpub(md, { title: 'notes', language: 'en' })).book.metadata.title).toBe(
      'notes',
    )
    const plain = await markdownToEpub('No heading.\n', {
      title: 'plain',
      language: 'en',
      headingTitle: true,
    })
    expect(plain.book.metadata.title).toBe('plain')
    const flat = await markdownToEpub(md, { title: 'notes', language: 'en', toc: false })
    expect(flat.book.toc).toEqual([])
  })

  it('styles are classes of one stylesheet, those of a drawing stay', async () => {
    const book = await htmlToBook(
      '<h1>One</h1><p style="color:red">a</p><p style="color:red">b</p>' +
        '<h1>Two</h1><p style="color:red">c <svg style="width:1px"></svg></p>',
      options,
    )
    const css = book.files.find((file) => file.href === 'style.css')!
    expect(strFromU8(css.bytes)).toBe('.s1{color:red}\n')
    expect(book.chapters[0]!.xhtml).toContain('<p class="s1">a</p><p class="s1">b</p>')
    expect(book.chapters[1]!.xhtml).toContain('href="style.css"')
    expect(book.chapters[1]!.xhtml).toContain('style="width:1px"')
  })

  it('notes are marked as a reader shows them in place', async () => {
    const book = await htmlToBook(
      '<p id="ref-1">Text <a href="#note-1">1</a></p><ol><li id="note-1">Note</li></ol>',
      options,
    )
    expect(book.chapters[0]!.xhtml).toContain('epub:type="noteref"')
    expect(book.chapters[0]!.xhtml).toContain('epub:type="footnote"')
  })

  it('a link to a heading that begins like a note is no note', async () => {
    const book = await htmlToBook(
      '<p><a href="#note-taking">Read</a> <a href="#note-gone">gone</a></p><h1 id="note-taking">Note Taking</h1>',
      options,
    )
    expect(book.chapters.map(({ xhtml }) => xhtml).join('')).not.toContain('noteref')
  })

  it('a cover page is a page of its own without the break after it; its picture is the cover', async () => {
    const page = `<p>Report</p><p><img src="${dataUrl}" alt="Logo"></p><p> </p><hr data-cover-end="">`
    const book = await htmlToBook(`${page}<p>Preface</p><h1>One</h1><p>x</p>`, options)
    expect(book.cover?.href).toBe('images/cover.png')
    expect(book.files).toHaveLength(1)
    expect(book.chapters).toHaveLength(3)
    expect(book.chapters[0]!.xhtml).toContain(
      '<body><section epub:type="titlepage"><p>Report</p><p><img src="images/cover.png" alt="Logo" /></p></section></body>',
    )
    expect(book.chapters[1]!.xhtml).toContain('<body><p>Preface</p></body>')
    // a page that is a picture alone is the cover itself
    const picture = `<p><img src="${dataUrl}"></p><hr data-cover-end="">`
    const alone = await htmlToBook(`${picture}<h1>One</h1><p>x</p>`, options)
    expect(alone.cover).toBeDefined()
    expect(alone.chapters.map((chapter) => chapter.title)).toEqual(['One'])
    // two pictures stay on their page, and a title in a heading does not divide it
    const two = `<p><img src="${dataUrl}"></p><h1>Report</h1><p><img src="${dataUrl}"></p><hr data-cover-end="">`
    const rich = await htmlToBook(`${two}<h1>One</h1><p>x</p>`, options)
    expect(rich.chapters).toHaveLength(2)
    expect(rich.chapters[0]!.xhtml.match(/<img /g)).toHaveLength(2)
    const pictures = await htmlToBook(`${two.replace('<h1>Report</h1>', '')}<p>x</p>`, options)
    expect(pictures.chapters[0]!.xhtml.match(/<img /g)).toHaveLength(2)
  })

  it('a vertical or right-to-left book turns its pages from the right', async () => {
    const vertical = await htmlToBook('<p>縦</p>', { ...options, vertical: true })
    expect(vertical.pageProgression).toBe('rtl')
    expect(strFromU8(vertical.files[0]!.bytes)).toContain('writing-mode:vertical-rl')
    expect((await htmlToBook('<p>x</p>', { ...options, rtl: true })).pageProgression).toBe('rtl')
    expect((await htmlToBook('<p>x</p>', options)).pageProgression).toBeUndefined()
    const hebrew = await htmlToBook('<p>שיר</p>', { ...options, language: 'he-IL' })
    expect(hebrew.pageProgression).toBe('rtl')
  })

  it('a picture that cannot be read is told', async () => {
    const onLostPicture = vi.fn()
    await htmlToBook('<p>a <img src="https://example.com/x.png" alt="x"></p>', {
      ...options,
      onLostPicture,
    })
    expect(onLostPicture).toHaveBeenCalledOnce()
  })

  it('markdownToEpub hands the page body to images before the book reads it', async () => {
    const images = vi.fn(async (html: string) => html.replace('beside.png', dataUrl))
    const { book } = await markdownToEpub('# Pics\n\n![A dot](beside.png)\n', {
      title: 'pics',
      language: 'en',
      images,
    })
    expect(images).toHaveBeenCalledOnce()
    expect(book.files.map((f) => f.mediaType)).toEqual(['image/png'])
  })
})
