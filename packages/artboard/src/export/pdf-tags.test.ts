// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/document-accessibility.md, Part F: what each element of a page is in a tagged PDF.
import * as pdfText from '@gladoffice/pdf-text'
import type { PdfTag } from '@gladoffice/pdf-text'
import { flushSync, mount, unmount } from 'svelte'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { createChart } from '../chart/data'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { createDocument, createGroup, createImage, createShape, createText } from '../utils/factory'
import { createTable } from '../utils/table'
import { DesignTags, splitLines } from './pdf-tags'

const PNG = 'data:image/png;base64,AA=='
const JPEG = 'data:image/jpeg;base64,/9j/4AAQ'
afterEach(() => vi.restoreAllMocks())
// a drawn chart loads this by itself, which must not outlast the file
afterAll(() => import('@gladoffice/pptx-artboard/chart'))

/** the pages' structure: each element with its words or its description, indented */
function outlined(pages: CanvasElement[][], turned?: RegExp): string[][] {
  // jsdom has no layout: an element's box is its own style box, a character is 8 px wide
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const style = this.closest<HTMLElement>('[data-el-id]')?.style
    if (!style) return new DOMRect(0, 0, 400, 300)
    const [x, y, w, h] = [style.left, style.top, style.width, style.height].map(parseFloat)
    return new DOMRect(x, y, w, h)
  })
  Range.prototype.getClientRects = function () {
    const { left, top } = this.startContainer.parentElement!.getBoundingClientRect()
    const width = (this.endOffset - this.startOffset) * 8
    return [new DOMRect(left + this.startOffset * 8, top, width, 16)] as unknown as DOMRectList
  }
  const design = new DesignTags(pdfText, () => true)
  return pages.map((elements, i) => {
    const page = {
      ...createDocument({ width: 400, height: 300 }).pages[0]!,
      id: `p${i}`,
      elements,
    } as Page
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, { target, props: { page, width: 400, height: 300 } })
    flushSync()
    const root = target.firstElementChild as HTMLElement
    splitLines(root)
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const all: Text[] = []
    while (walker.nextNode()) all.push(walker.currentNode as Text)
    const inPicture = (t: Text) =>
      !!t.parentElement!.closest('svg, [data-sheen-copy]') || !!turned?.test(t.data)
    const read = all.filter((t) => t.data.trim() && !inPicture(t))
    const pictured = new Set<Text>()
    pdfText.pictureTexts(root, new Set(read), (t) => pictured.add(t))
    const { runs, runOf } = design.page(page, root, read, pictured)
    const words = runs.map((_, run) => read.filter((_t, n) => runOf[n] === run).map((t) => t.data))
    void unmount(app)
    target.remove()
    const out: string[] = []
    const seen = new Map<PdfTag, number>()
    const place = (tag: PdfTag): number => {
      if (!seen.has(tag)) {
        const depth = tag.parent ? place(tag.parent) + 1 : 0
        seen.set(tag, depth)
        const said = tag.alt ?? tag.actualText
        out.push(`${' '.repeat(depth)}${tag.role}${said ? ` "${said}"` : ''}`)
      }
      return seen.get(tag)!
    }
    runs.forEach(({ tag, empty, picture }, run) => {
      place(tag)
      // words there would be outside the structure
      if (empty || picture) expect(words[run]).toEqual([])
      if (words[run]!.length) out[out.length - 1] += `: ${words[run]!.join('')}`
    })
    return out
  })
}

const link = { url: 'https://example.org/shop' }

it('a slide is a section of headings, paragraphs, lists, figures and links; decoration is left out', () => {
  const [first, second] = outlined([
    [
      createText({ text: 'Company', master: true }),
      createText({ text: 'Plan', role: 'title' }),
      createText({ text: 'Costs', role: 'heading' }),
      createText({ text: 'One line\nAnother\n\nThe last' }),
      createText({ text: 'Tea\nCoffee', listStyle: 'number' }),
      createShape({}),
      createImage({ src: PNG, alt: 'A lake', width: 20 }),
      createImage({ src: PNG, width: 10 }),
      createImage({ src: PNG, alt: '', width: 5 }),
      createImage({ src: PNG, equation: 'x^2', x: 120 }),
      { ...createChart(), alt: 'Sales rise' } as CanvasElement,
      { ...createGroup({ children: [createText({ text: 'Bow' })] }), alt: 'Two boats' },
      { ...createGroup({ children: [createText({ text: 'Shop' })] }), link },
      createText({ text: '4', role: 'page-number' }),
      // a link is never lost, also on a decoration
      createShape({ deco: 'card', link, width: 5 }),
      createText({ text: '1 January', field: 'date' }),
      { ...createGroup({ children: [createText({ text: 'Home', link })] }), master: true },
    ],
    [createText({ text: 'Later', role: 'title' })],
  ])
  expect(first).toEqual([
    'Sect',
    ' H1: Plan',
    ' H2: Costs',
    ' P: One line',
    ' P: Another',
    ' P: The last',
    ' L',
    '  LI',
    '   Lbl: 1.',
    '   LBody: Tea',
    '  LI',
    '   Lbl: 2.',
    '   LBody: Coffee',
    ' Figure "A lake"',
    ' Figure',
    ' Formula "x^2"',
    ' Figure "Sales rise"',
    ' Figure "Two boats": Bow',
    ' Link',
    '  P: Shop',
    ' Link',
    ' Link',
    '  P: Home',
  ])
  expect(second).toEqual(['Sect', ' H2: Later'])
})

it('a table has rows, header cells and its empty cells; a text in the picture only keeps its words', () => {
  const table = createTable({ rows: 2, cols: 2 })
  table.rows[0]!.cells[0]!.text = 'Item'
  table.rows[1]!.cells[0]!.text = 'Tea'
  table.rows[1]!.cells[1]!.text = '3\n4'
  const [page] = outlined(
    [[{ ...table, firstRow: true }, createText({ text: 'Turned' })]],
    /Turned/,
  )
  expect(page).toEqual([
    'Sect',
    ' Table',
    '  TR',
    '  TR',
    '   TH: Item',
    '   TH',
    '   TD: Tea',
    '   TD',
    '    P: 3',
    '    P: 4',
    ' P',
    '  Span "Turned"',
  ])
})

const at = { x: 10, y: 10, height: 30 }
const sheen: ElementAnimation = {
  ...{ effect: 'sheen', trigger: 'loop', order: 0 },
  ...{ duration: 900, delay: 0 },
}

it('what the page does not show is nowhere: covered, cut off, transparent or a copy', () => {
  const cover = (x: number, fill = '#000000') => createShape({ ...at, x, width: 200, fill })
  const salary = createText({ ...at, text: 'Salary $85,000' })
  const figure = createImage({ ...at, width: 50, src: PNG, alt: 'A chart' })
  const pages = outlined(
    [
      [{ ...salary, role: 'title' }, figure, cover(0), createText({ text: 'Seen', role: 'title' })],
      // a letter of the sum shows, so the sum is told; nothing of the word before it
      [cover(0), salary, createShape({ ...at, x: 0, width: 75, fill: '#000000' })],
      [salary, cover(0, '#00000080')],
      [salary, { ...cover(0), rotation: 3 }],
      [salary, createImage({ ...at, x: 0, width: 200, src: JPEG, alt: 'A wall' })],
      [
        createText({ text: 'Outside', role: 'title', x: -500 }),
        createText({ text: 'Inside', role: 'title' }),
        createImage({ src: PNG, alt: 'Faint', opacity: 0 }),
        { ...createGroup({ children: [salary] }), opacity: 0 },
      ],
      [createText({ text: 'Gold', animation: sheen })],
      // cut off in the middle of a word
      [createText({ text: 'Outside', x: -24 })],
    ],
    /Salary|Outside/,
  )
  expect(pages).toEqual([
    ['Sect', ' H1: Seen'],
    ['Sect', ' P', '  Span "$85,000"'],
    ['Sect', ' P', '  Span "Salary $85,000"'],
    ['Sect', ' P', '  Span "Salary $85,000"'],
    ['Sect', ' Figure "A wall"'],
    ['Sect', ' H2: Inside'],
    ['Sect', ' P: Gold'],
    ['Sect', ' P', '  Span "side"'],
  ])
})

it('words in the picture keep their spaces and their links, also on a curve', () => {
  const runs = [
    { text: 'New ' },
    { text: 'York', fontWeight: 700 },
    { text: ' shop', href: link.url },
  ]
  const text = { text: 'New York shop', paragraphs: [{ runs }] }
  const [page] = outlined(
    [[createText(text), createText({ ...text, warp: { preset: 'textArchUp' } })]],
    /./,
  )
  const line = [' P', '  Span "New York"', '  Link', '   Span " shop"']
  expect(page).toEqual(['Sect', ...line, ...line])
})

it('the line after a soft break stays in its list item', () => {
  const place = { text: '', x: 0, indent: 20, width: 20, height: 20 }
  const marker = { ...place, numType: 'arabicPeriod' }
  const paragraphs = [
    { marker, runs: [{ text: 'A' }] },
    { marker: { ...place, soft: true }, runs: [{ text: 'B' }] },
    { marker, runs: [{ text: 'C' }] },
  ]
  const [page] = outlined([[createText({ text: 'A\nB\nC', paragraphs })]])
  expect(page).toEqual([
    ...['Sect', ' L', '  LI', '   Lbl: 1.', '   LBody: AB'],
    ...['  LI', '   Lbl: 2.', '   LBody: C'],
  ])
})
