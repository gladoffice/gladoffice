// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { fallbackFaces, packPages, pdfPlaces, tocHeadings } from '../src/convert/pdf'
import { sampleBook } from './fixtures'

describe('pdf pages', () => {
  it('chapter starts and repeated ids keep their first place within each chapter', async () => {
    const pdf = await PDFDocument.create()
    const first = pdf.addPage()
    const middle = pdf.addPage()
    const repeated = pdf.addPage()
    const last = pdf.addPage()
    const places = pdfPlaces([
      { out: first, chapter: 'one.xhtml', ids: [] },
      { out: middle, chapter: 'one.xhtml', ids: [{ id: 'part', top: 100 }] },
      { out: repeated, chapter: 'one.xhtml', ids: [{ id: 'part', top: 25 }] },
      { out: last, chapter: 'two.xhtml', ids: [{ id: 'part', top: 90 }] },
    ])
    expect(places.get('one.xhtml')).toEqual({ page: first, top: 0 })
    expect(places.get('one.xhtml#part')).toEqual({ page: middle, top: 100 })
    expect(places.get('two.xhtml#part')).toEqual({ page: last, top: 90 })
    expect(places.has('one.xhtml#missing')).toBe(false)
  })

  it('contents use the chapter for a missing fragment and promote children of a missing chapter', async () => {
    const pdf = await PDFDocument.create()
    const start = { page: pdf.addPage(), top: 0 }
    const section = { page: pdf.addPage(), top: 150 }
    const book = sampleBook()
    book.toc = [
      {
        label: 'Missing',
        href: 'absent.xhtml',
        children: [
          {
            label: 'Start',
            href: 'one.xhtml#gone',
            children: [{ label: 'Section', href: 'one.xhtml#part' }],
          },
        ],
      },
    ]
    const places = new Map([
      ['one.xhtml', start],
      ['one.xhtml#part', section],
    ])
    expect(tocHeadings(book, places)).toEqual([
      { title: 'Start', level: 1, ...start },
      { title: 'Section', level: 2, ...section },
    ])
  })

  it('only a reflowable book with several chapters gets bookmarks without contents', async () => {
    const book = sampleBook()
    const pdf = await PDFDocument.create()
    const places = new Map(book.chapters.map(({ href }) => [href, { page: pdf.addPage(), top: 0 }]))
    book.fixedLayout = true
    expect(tocHeadings(book, places).map((h) => h.title)).toEqual([
      'Chapter One',
      'Part B',
      'Chapter Two',
    ])
    book.toc = []
    expect(tocHeadings(book, places)).toEqual([])
    book.fixedLayout = false
    expect(tocHeadings(book, places).map((h) => h.title)).toEqual(['Chapter One', 'Chapter Two'])
    book.chapters.pop()
    expect(tocHeadings(book, places)).toEqual([])
  })

  it('a joiner goes to every face that draws the text, so Marathi keeps its eyelash ra', async () => {
    const asked = new Map<string, string>()
    const fonts = {
      fallbackText: (text: string) => new Map([['Noto Sans Devanagari', new Set(text)]]),
      sfntBytes: async (family: string, _weight: number, text: string) => {
        asked.set(family, text)
        return { ok: false, reason: 'unavailable' }
      },
    } as unknown as Parameters<typeof fallbackFaces>[2]
    await fallbackFaces('दर्\u200dया', null, fonts, new Map())
    expect(asked.get('Noto Sans Devanagari')).toBe('दर्या\u200d')
  })

  it('chapters start a page and blocks are not split unless taller than a page', () => {
    const pages = packPages(
      [
        { height: 300, chapterStart: true },
        { height: 300, chapterStart: false },
        { height: 300, chapterStart: false },
        { height: 50, chapterStart: true },
        { height: 1500, chapterStart: false },
      ],
      700,
    )
    expect(pages).toEqual([
      [
        { block: 0, offset: 0 },
        { block: 1, offset: 0 },
      ],
      [{ block: 2, offset: 0 }],
      [{ block: 3, offset: 0 }],
      [{ block: 4, offset: 0 }],
      [{ block: 4, offset: 700 }],
      [{ block: 4, offset: 1400 }],
    ])
  })
})
