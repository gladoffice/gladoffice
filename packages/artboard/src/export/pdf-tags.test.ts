// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/document-accessibility.md, Part F: what each element of a page is in a tagged PDF.
import { listItem, pictureBox, type PdfTag } from '@gladoffice/pdf-text'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { createChart } from '../chart/data'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import type { CanvasElement, Page } from '../types'
import { createDocument, createGroup, createImage, createShape, createText } from '../utils/factory'
import { createTable } from '../utils/table'
import { DesignTags, splitLines } from './pdf-tags'

const PNG = 'data:image/png;base64,AA=='
const BOX = new DOMRect(10, 10, 100, 20)
afterEach(() => vi.restoreAllMocks())

/** the pages' structure: each element with its words or its description, indented */
function outlined(pages: CanvasElement[][], turned = ''): string[][] {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(BOX)
  Range.prototype.getClientRects = () => [BOX] as unknown as DOMRectList
  const design = new DesignTags({ listItem, pictureBox }, () => true)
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
      !!t.data.trim() && (!!t.parentElement!.closest('svg') || t.data === turned)
    const read = all.filter((t) => t.data.trim() && !inPicture(t))
    const { runs, runOf } = design.page(page, root, read, new Set(all.filter(inPicture)))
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
      createImage({ src: PNG, alt: 'A lake' }),
      createImage({ src: PNG }),
      createImage({ src: PNG, alt: '' }),
      createImage({ src: PNG, equation: 'x^2' }),
      { ...createChart(), alt: 'Sales rise' } as CanvasElement,
      { ...createGroup({ children: [createText({ text: 'Bow' })] }), alt: 'Two boats' },
      { ...createGroup({ children: [createText({ text: 'Shop' })] }), link },
      createText({ text: '4', role: 'page-number' }),
      // a link is never lost, also on a decoration
      createShape({ deco: 'card', link }),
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
    'Turned',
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
