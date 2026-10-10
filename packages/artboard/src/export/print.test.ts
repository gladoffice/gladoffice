// SPDX-License-Identifier: Apache-2.0
// Print (docs/spec/editors.md, Print).
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, createText } from '../model'
import {
  defaultPaper,
  handoutGrid,
  outlineOf,
  parseRange,
  printedPages,
  PRINT_DEFAULTS,
  sheetSize,
  sheetsOf,
} from './print'

const deck = (n: number) => {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Deck' })
  while (doc.pages.length < n) doc.pages.push(createPage())
  return doc
}

describe('a page range parses and clamps', () => {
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
  it('skips hidden slides unless asked, except when the range names only them', () => {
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

describe('handouts chunk slides by sheet', () => {
  it('six a sheet makes two sheets of seven slides; full pages are one each', () => {
    const pages = [0, 1, 2, 3, 4, 5, 6]
    expect(sheetsOf(pages, { ...PRINT_DEFAULTS, layout: 'handouts', perSheet: 6 })).toEqual([
      [0, 1, 2, 3, 4, 5],
      [6],
    ])
    expect(sheetsOf(pages, PRINT_DEFAULTS)).toHaveLength(7)
    expect(sheetsOf(pages, { ...PRINT_DEFAULTS, layout: 'notes' })).toHaveLength(7)
    expect(sheetsOf(pages, { ...PRINT_DEFAULTS, layout: 'outline' })).toEqual([pages])
  })
  it('grids follow the orientation', () => {
    expect(handoutGrid(6, 'portrait')).toEqual({ cols: 2, rows: 3 })
    expect(handoutGrid(6, 'landscape')).toEqual({ cols: 3, rows: 2 })
    expect(handoutGrid(3, 'portrait')).toEqual({ cols: 1, rows: 3 })
    expect(handoutGrid(2, 'landscape')).toEqual({ cols: 2, rows: 1 })
    expect(handoutGrid(9, 'portrait')).toEqual({ cols: 3, rows: 3 })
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
