// SPDX-License-Identifier: Apache-2.0
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { toModel } from '../src/convert/model'
import { writeEpub } from '../src/epub-write'
import { makeBook } from '../src/foliate'
import { PNG2, sampleBook, sampleCbz } from './fixtures'

describe('convert', () => {
  it('a CBZ becomes an EPUB with a page per picture', async () => {
    const bytes = sampleCbz()
    const book = await makeBook(new File([bytes.slice()], 'comic.cbz'))
    const model = await toModel(book, 'comic.cbz', bytes)
    expect(model.fixedLayout).toBe(true)
    // a comic names itself after its file: the title has no extension
    expect(model.metadata.title).toBe('comic')
    expect(model.chapters).toHaveLength(2)
    const files = unzipSync(writeEpub(model))
    const pages = Object.keys(files).filter((n) => /chapter-\d+\.xhtml$/.test(n))
    expect(pages).toHaveLength(2)
    for (const page of pages) {
      const doc = new DOMParser().parseFromString(strFromU8(files[page]!), 'application/xhtml+xml')
      const imgs = doc.querySelectorAll('img')
      expect(imgs).toHaveLength(1)
      expect(files[`OEBPS/${imgs[0]!.getAttribute('src')}`]).toBeDefined()
    }
    expect(strFromU8(files['OEBPS/content.opf']!)).toContain('pre-paginated')
  })

  it('a book read back from our EPUB keeps its chapters, contents and links', async () => {
    const bytes = writeEpub(sampleBook())
    const book = await makeBook(new File([bytes.slice()], 'book.epub'))
    const model = await toModel(book, 'book.epub', bytes)
    expect(model.metadata.title).toBe('A Test Book')
    expect(model.chapters.map((c) => c.title)).toEqual(['Chapter One', 'Chapter Two'])
    expect(model.toc[0]!.children![0]!.href).toBe('chapter-1.xhtml#part-b')
    expect(model.chapters[0]!.xhtml).toContain('href="chapter-2.xhtml#end"')
    expect(model.cover?.mediaType).toBe('image/png')
    expect(model.files.some((f) => f.mediaType === 'text/css')).toBe(true)
  })

  it('EPUB keeps page progression and chapter text direction', async () => {
    const files = unzipSync(writeEpub(sampleBook()))
    const opf = 'OEBPS/content.opf'
    const chapter = 'OEBPS/chapter-1.xhtml'
    files[opf] = strToU8(
      strFromU8(files[opf]!).replace('<spine ', '<spine page-progression-direction="rtl" '),
    )
    files[chapter] = strToU8(strFromU8(files[chapter]!).replace('<html ', '<html dir="rtl" '))
    const bytes = zipSync(files)
    const book = await makeBook(new File([bytes.slice()], 'book.epub'))
    const saved = writeEpub(await toModel(book, 'book.epub', bytes))
    const reopened = await makeBook(new File([saved.slice()], 'saved.epub'))
    expect(reopened.dir).toBe('rtl')
    expect(strFromU8(unzipSync(saved)[chapter]!)).toContain('dir="rtl"')
  })

  it('a book becomes a DOCX with its chapters as headings', async () => {
    const { toDocx } = await import('../src/convert/docx')
    const files = unzipSync(await toDocx(sampleBook()))
    const xml = strFromU8(files['word/document.xml']!)
    const headings = [...xml.matchAll(/<w:p\b.*?<\/w:p>/gs)]
      .map((m) => m[0])
      .filter((p) => /w:pStyle w:val="Heading1"/.test(p))
      .map((p) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(''))
    expect(headings).toEqual(['Chapter One', 'Chapter Two'])
    expect(xml).toContain('It begins &amp; goes on.')
  })

  it('a book becomes a DOCX whose chapters keep their pictures', async () => {
    // the browser decodes a picture for its size; jsdom has no decoder
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 3, close() {} }))
    try {
      const { toDocx } = await import('../src/convert/docx')
      const files = unzipSync(await toDocx(sampleBook()))
      const media = Object.keys(files).filter((name) => /^word\/media\/./.test(name))
      expect(media).toHaveLength(1)
      expect(files[media[0]!]).toEqual(PNG2)
      const target = media[0]!.slice('word/'.length)
      const rels = strFromU8(files['word/_rels/document.xml.rels']!)
      const id = new RegExp(`Id="([^"]+)"[^>]*Target="${target}"`).exec(rels)?.[1]
      expect(id).toBeDefined()
      const xml = strFromU8(files['word/document.xml']!)
      expect(xml).toMatch(new RegExp(`<w:drawing>[\\s\\S]*r:embed="${id}"`))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a picture named by a legacy background attribute is never fetched for Save As PDF', async () => {
    const book = sampleBook()
    book.chapters[1]!.xhtml = book.chapters[1]!.xhtml.replace(
      '<h1>Chapter Two</h1>',
      '<h1>Chapter Two</h1><table background="https://tracker.example/t.png"><tr>' +
        '<td background="https://tracker.example/d.png">Cell</td></tr></table>',
    )
    const bytes = writeEpub(book)
    const opened = await makeBook(new File([bytes.slice()], 'book.epub'))
    const xhtml = (await toModel(opened, 'book.epub', bytes)).chapters[1]!.xhtml
    expect(xhtml).toContain('Cell')
    expect(xhtml).not.toContain('tracker.example')
  })
})
