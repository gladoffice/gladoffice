// SPDX-License-Identifier: Apache-2.0
// Print (docs/spec/editors.md, Print).
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, createText } from '../model'
import {
  defaultPaper,
  handoutGrid,
  exportPages,
  outlineOf,
  parseRange,
  printedPages,
  PRINT_DEFAULTS,
  sheetSize,
  sheetsOf,
  shownPages,
} from './print'

const deck = (n: number) => {
  const doc = {
    ...createDocument({ width: 1920, height: 1080, name: 'Deck' }),
    kind: 'deck' as const,
  }
  while (doc.pages.length < n) doc.pages.push(createPage())
  return doc
}

describe('a page range parses and clamps', () => {
  it("an export's page range is indexes into the whole document, and refuses what is not one", () => {
    const doc = deck(4)
    expect(exportPages(doc, '2, 4', false)).toEqual([1, 3])
    expect(exportPages(doc, '2-3', true)).toEqual([1, 2])
    expect(exportPages(doc, '5', false)).toMatch(/not a page range of this document \(1-4\)/)
    expect(exportPages(doc, '', false)).toMatch(/not a page range/)
    // a Video document's sound and captions run on the whole video's clock
    expect(exportPages({ ...doc, kind: 'video' }, '2', true)).toMatch(/always all its scenes/)
    expect(exportPages({ ...doc, kind: 'video' }, '2', false)).toEqual([1])
  })

  it('reads numbers and ranges, in order and without repeats', () => {
    expect(parseRange('1-3, 5', 9)).toEqual([0, 1, 2, 4])
    expect(parseRange('5,1-2,2', 9)).toEqual([0, 1, 4])
    expect(parseRange(' 7 - 99 ', 9)).toEqual([6, 7, 8])
    expect(parseRange('3-1', 9)).toEqual([0, 1, 2])
  })
  it('refuses what is not a range', () => {
    for (const bad of ['', 'a', '1-', '0', '10', '1,,2', '-2'])
      expect(parseRange(bad, 9)).toBeNull()
  })
  it('skips hidden slides unless asked', () => {
    const doc = deck(4)
    doc.pages[1]!.hidden = true
    const o = { ...PRINT_DEFAULTS }
    expect(printedPages(doc, o, 0)).toEqual([0, 2, 3])
    expect(printedPages(doc, { ...o, hidden: true }, 0)).toEqual([0, 1, 2, 3])
    expect(printedPages(doc, { ...o, range: 'current' }, 1)).toEqual([1])
    expect(printedPages(doc, { ...o, range: 'custom', custom: '2-4' }, 0)).toEqual([2, 3])
    expect(printedPages(doc, { ...o, range: 'custom', custom: 'x' }, 0)).toEqual([])
  })
})

describe('hidden slides stay out of an export', () => {
  const hiddenDeck = () => {
    const doc = deck(4)
    doc.pages[1]!.hidden = true
    return doc
  }
  it('the whole document is its shown pages; all of them when every one is hidden', () => {
    const doc = hiddenDeck()
    expect(shownPages(doc)).toEqual([0, 2, 3])
    for (const page of doc.pages) page.hidden = true
    expect(shownPages(doc)).toEqual([0, 1, 2, 3])
  })
  it('a range runs past a hidden slide, a slide named by its number goes out', () => {
    const doc = hiddenDeck()
    expect(exportPages(doc, '1-3', false)).toEqual([0, 2])
    expect(exportPages(doc, '1-3, 2', false)).toEqual([0, 1, 2])
    expect(exportPages(doc, '2', false)).toEqual([1])
    doc.pages[2]!.hidden = true
    expect(exportPages(doc, '2-3', false)).toMatch(/hidden: name one by its number/)
  })
})

describe('handouts chunk slides by sheet', () => {
  it('six a sheet makes two sheets of seven slides; full pages are one each', () => {
    const doc = deck(7)
    const pages = [0, 1, 2, 3, 4, 5, 6]
    expect(sheetsOf(doc, pages, { ...PRINT_DEFAULTS, layout: 'handouts', perSheet: 6 })).toEqual([
      [0, 1, 2, 3, 4, 5],
      [6],
    ])
    expect(sheetsOf(doc, pages, PRINT_DEFAULTS)).toHaveLength(7)
    expect(sheetsOf(doc, pages, { ...PRINT_DEFAULTS, layout: 'notes' })).toHaveLength(7)
    // a short outline fits on one sheet
    expect(sheetsOf(doc, pages, { ...PRINT_DEFAULTS, layout: 'outline' })).toEqual([pages])
  })
  it('grids follow the orientation', () => {
    expect(handoutGrid(6, 'portrait')).toEqual({ cols: 2, rows: 3 })
    expect(handoutGrid(6, 'landscape')).toEqual({ cols: 3, rows: 2 })
    expect(handoutGrid(3, 'portrait')).toEqual({ cols: 1, rows: 3 })
    expect(handoutGrid(2, 'landscape')).toEqual({ cols: 2, rows: 1 })
    expect(handoutGrid(9, 'portrait')).toEqual({ cols: 3, rows: 3 })
    // portrait slides stand side by side on either sheet
    expect(handoutGrid(2, 'portrait', true)).toEqual({ cols: 2, rows: 1 })
    expect(handoutGrid(6, 'portrait', true)).toEqual({ cols: 3, rows: 2 })
    expect(handoutGrid(3, 'portrait', true)).toEqual({ cols: 1, rows: 3 })
  })
})

describe('sheet sizes and paper', () => {
  it('a full page is the slide; handouts use the paper and its orientation', () => {
    const doc = deck(1)
    expect(sheetSize(doc, PRINT_DEFAULTS)).toEqual({ width: 13.333, height: 7.5 })
    const handouts = { ...PRINT_DEFAULTS, layout: 'handouts' as const, paper: 'a4' as const }
    expect(sheetSize(doc, handouts)).toEqual({ width: 8.268, height: 11.693 })
    expect(sheetSize(doc, { ...handouts, orientation: 'landscape', paper: 'letter' })).toEqual({
      width: 11,
      height: 8.5,
    })
  })
  it("a design's full-page print sheet is its paper size", () => {
    // a design is CSS px, 96 to the inch (editors/design.md, PDF and print page size)
    const a4 = { ...createDocument({ width: 794, height: 1123 }), kind: 'design' as const }
    expect(sheetSize(a4, PRINT_DEFAULTS)).toEqual({ width: 8.271, height: 11.698 })
    const letter = createDocument({ width: 816, height: 1056 })
    expect(sheetSize(letter, PRINT_DEFAULTS)).toEqual({ width: 8.5, height: 11 })
  })
  it('Letter in the Americas, A4 elsewhere', () => {
    expect(defaultPaper('en-US')).toBe('letter')
    expect(defaultPaper('es-MX')).toBe('letter')
    expect(defaultPaper('en-GB')).toBe('a4')
    expect(defaultPaper('zh-CN')).toBe('a4')
  })
})

describe('the outline', () => {
  it('lists each slide title first, then its text top to bottom', () => {
    const doc = deck(1)
    const body = createText({ text: 'Point one\nPoint two', x: 100, y: 400 })
    const title = createText({ text: 'Agenda', x: 100, y: 100 })
    title.placeholder = 'title'
    doc.pages[0]!.elements.push(body, title)
    expect(outlineOf(doc.pages[0]!)).toEqual({ title: 'Agenda', lines: ['Point one', 'Point two'] })
  })
})

describe('the outline flows onto as many sheets as its text needs', () => {
  const wordy = (n: number, lines: number, line = 'A point that fills about half a line') => {
    const doc = deck(n)
    for (const page of doc.pages)
      page.elements.push(createText({ text: Array(lines).fill(line).join('\n') }))
    return doc
  }
  const outline = { ...PRINT_DEFAULTS, layout: 'outline' as const }

  it('starts a new sheet when the next slide no longer fits, keeping the order', () => {
    const doc = wordy(30, 6)
    const pages = doc.pages.map((_, i) => i)
    const sheets = sheetsOf(doc, pages, outline)
    // 30 slides of 7 lines, about 45 lines on a portrait A4 sheet: five sheets
    expect(sheets).toHaveLength(5)
    expect(sheets.flat()).toEqual(pages)
    // landscape holds fewer lines a sheet
    expect(sheetsOf(doc, pages, { ...outline, orientation: 'landscape' }).length).toBeGreaterThan(
      sheets.length,
    )
  })

  it('counts the lines long Latin and CJK text wraps onto', () => {
    const latin = wordy(10, 4, 'word '.repeat(60))
    const cjk = wordy(10, 4, '文字'.repeat(60))
    const pages = latin.pages.map((_, i) => i)
    const short = sheetsOf(wordy(10, 4), pages, outline).length
    expect(sheetsOf(latin, pages, outline).length).toBeGreaterThan(short)
    expect(sheetsOf(cjk, pages, outline).length).toBeGreaterThan(short)
  })
})
