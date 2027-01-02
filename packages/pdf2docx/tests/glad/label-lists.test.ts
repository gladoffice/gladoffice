// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { stitchCrossPageParagraphs } from '../../src/pipeline'
import { analyzePage, type AnalyzeOptions } from '../../src/analyze'
import type { ExtractedPage } from '../../src/extract'
import type { PdfChar } from '../../src/ir'
import { mkText } from '../helpers/chars'

type Row = [y: number, ...pieces: [text: string, x: number][]]

const pageOf = (rows: Row[], options?: AnalyzeOptions) =>
  analyzed(
    rows.flatMap(([y, ...pieces]) => pieces.flatMap(([text, x]) => mkText(text, x, { y }).chars)),
    options,
  )

const analyzed = (chars: PdfChar[], options?: AnalyzeOptions) =>
  analyzePage(
    {
      index: 0,
      widthPt: 612,
      heightPt: 792,
      rotation: 0,
      chars,
      images: [],
      paths: [],
      vectorRegions: [],
      degraded: false,
      scanned: false,
      hasStructTree: false,
      badUnicodeRatio: 0,
    } satisfies ExtractedPage,
    options,
  )

const blocksOf = (rows: Row[], options?: AnalyzeOptions) =>
  pageOf(rows, options).blocks.map((block) =>
    block.kind === 'text'
      ? {
          list: block.list && `${block.list.kind} ${block.list.level}`,
          text: block.lines.map((line) => line.spans.map((s) => s.text).join('')).join('\n'),
        }
      : block.kind,
  )

// 10 pt text every 14 pt, the text of an item 30 pt right of its label's left edge
const list = (labels: string[], x = 90): Row[] =>
  labels.map((label, i) => [700 - 14 * i, [label, x], [`item ${'word '.repeat(i + 1)}end`, x + 30]])

it('bullets with their texts are list items, not a table of two columns', () => {
  const blocks = blocksOf(list(['•', '•', '•', '•']))
  expect(blocks).toHaveLength(4)
  expect(blocks[0]).toEqual({ list: 'bullet 0', text: 'item word end' })
})

it('a bullet between items of the level below stays a list item', () => {
  const rows = list(['o', 'o', '•', 'o', 'o']).map(([y, [label, x], text]): Row => [
    y,
    [label!, label === '•' ? x - 15 : x],
    text!,
  ])
  expect(blocksOf(rows).map((b) => typeof b === 'object' && b.list?.split(' ')[0])).toEqual(
    Array(5).fill('bullet'),
  )
})

it('the letter o is a bullet in a list only', () => {
  expect(blocksOf(list(['o', 'o', 'o']))).toMatchObject(Array(3).fill({ list: 'bullet 0' }))
})

it('labels that are no Word list yet stay one paragraph each', () => {
  expect(blocksOf(list(['(i)', '(ii)', '(iii)', '(iv)']))).toMatchObject([
    { text: '(i) item word end' },
    { text: '(ii) item word word end' },
    { text: '(iii) item word word word end' },
    { text: '(iv) item word word word word end' },
  ])
})

const ordinals: Row[] = ['One.', 'Two.', 'Six.'].map((label, i) => [
  686 - 14 * i,
  [label, 90],
  ['Numbered example', 130],
])

it('a label of any kind makes a list when the next line has one with its text close by', () => {
  const texts = blocksOf([[700, ['Seventh. Numbered example', 90]], ...ordinals])
  expect(texts).toMatchObject([
    { text: 'Seventh. Numbered example' },
    { text: 'One. Numbered example' },
    { text: 'Two. Numbered example' },
    { text: 'Six. Numbered example' },
  ])
  expect(blocksOf(ordinals)).toEqual(['table'])
})

it('numbers, values and rows of more than two pieces stay a table', () => {
  const table = (rows: [string, ...string[]][]) =>
    blocksOf(
      rows.map((cells, i) => [
        700 - 14 * i,
        ...cells.map((c, n): [string, number] => [c, 90 + 80 * n]),
      ]),
    )
  expect(
    table([
      ['10', 'Ontario'],
      ['11', 'Quebec'],
      ['12', 'Yukon'],
    ]),
  ).toEqual(['table'])
  expect(
    table([
      ['1.5', 'Bolt'],
      ['2.5', 'Hinge'],
      ['3.5', 'Screw'],
    ]),
  ).toEqual(['table'])
  expect(
    table([
      ['1.', '20'],
      ['2.', '35'],
      ['3.', '18'],
    ]),
  ).toEqual(['table'])
  expect(
    table([
      ['1.', 'Ann', '4'],
      ['2.', 'Bob', '7'],
      ['3.', 'Eve', '2'],
    ]),
  ).toEqual(['table'])
})

it('a list on a slide stays when a table of labels beside it is taken apart', () => {
  const cities: Row[] = ['Rome', 'Oslo', 'Bern'].map((city, i) => [
    400 - 14 * i,
    [city, 90],
    [`Land ${i}`, 200],
  ])
  const texts = blocksOf([...list(['•', '•', '•']), ...cities], { absoluteLayout: true })
  const all = JSON.stringify(texts)
  for (const text of ['item word end', 'item word word word end', 'Rome', 'Land 2'])
    expect(all).toContain(text)
})

it('a legend of different signs stays a table', () => {
  expect(blocksOf(list(['■', '○', '−']))).toEqual(['table'])
  expect(blocksOf(list(['•', '•', '•']))).toHaveLength(3)
})

it('labels on the right of Hebrew or Arabic text make a list', () => {
  // as the pieces come from the PDF: each from left to right, the label at the right edge
  const items = (labels: string[], text: string): Row[] =>
    labels.map((label, i) => [
      700 - 14 * i,
      [text.repeat(i + 1), 300 - 5 * text.length * (i + 1)],
      [label, 320],
    ])
  expect(blocksOf(items(['.1', '.2', '.3'], 'םולש'))).toEqual(
    [1, 2, 3].map((n) => ({ list: 'ordered 0', text: 'שלום'.repeat(n) })),
  )
  expect(blocksOf(items(['.2.1', '.2.2', '.2.3'], 'םולש םולש'))[0]).toEqual({
    list: 'ordered 1',
    text: 'שלום שלום',
  })
  expect(blocksOf(items(['.١', '.٢', '.٣'], 'مالس'))[0]).toMatchObject({ text: '١. سلام' })
  expect(blocksOf(items(['•', '•', '•'], 'مالس'))).toMatchObject(
    Array(3).fill({ list: 'bullet 0' }),
  )
  expect(blocksOf(items(['(א', '(ב', '(ג'], 'םולש'))[0]).toMatchObject({ text: 'א) שלום' })
  expect(blocksOf(items(['30', '10', '20'], 'םולש'))).toEqual(['table'])
})

it('a list with labels on the right keeps the spaces between its words', () => {
  const texts = (keep: (text: string) => object | null) => {
    const chars = [0, 1, 2].flatMap((i) => [
      ...mkText('םלוע םולש', 250, { y: 700 - 14 * i, spaceEms: 0.3 }).chars,
      ...mkText(`.${i + 1}`, 322, { y: 700 - 14 * i }).chars,
    ])
    return analyzed(
      chars.flatMap((ch) => {
        const change = ch.text === ' ' ? keep(ch.text) : {}
        return change ? [{ ...ch, ...change }] : []
      }),
    ).blocks.map(
      (block) => block.kind === 'text' && block.lines[0]!.spans.map((s) => s.text).join(''),
    )
  }
  const expected = Array(3).fill('שלום עולם')
  expect(texts(() => ({}))).toEqual(expected)
  expect(texts(() => ({ isGenerated: true }))).toEqual(expected)
  expect(texts(() => null)).toEqual(expected)
})

it('a value that is missing, or a caption above, does not make a list of a table', () => {
  const values: Row[] = ['Jan.', 'Feb.', 'Mar.'].map((month, i) => [
    686 - 14 * i,
    [month, 90],
    [`$${2 + i},300`, 160],
  ])
  expect(blocksOf([[700, ['Fig. 1 Income', 90]], ...values]).at(-1)).toBe('table')
  const missing = ['20', 'N/A', '18'].map((value, i): Row => [
    700 - 14 * i,
    [`${i + 1}.`, 90],
    [value, 160],
  ])
  expect(blocksOf(missing)).toEqual(['table'])
})

it('lines far above a list are no items of it', () => {
  const prose: Row[] = [
    [780, ['o Sr. Silva e', 90]],
    [766, ['o Sr. Pereira.', 90]],
  ]
  const text = JSON.stringify(blocksOf([...prose, ...list(['10.', '11.', '12.'])]))
  expect(text).toContain('o Sr. Silva e')
  expect(text).toContain('o Sr. Pereira.')
})

it('labels drawn before their texts and a point lower keep their own texts', () => {
  const labels: Row[] = [1, 2, 3].map((n) => [700 - 14 * n, [`${n}.`, 90]])
  const texts: Row[] = ['Apply', 'Review', 'Approve'].map((t, i) => [687 - 14 * i, [t, 120]])
  expect(blocksOf([...labels, ...texts])).toEqual(
    ['Apply', 'Review', 'Approve'].map((text) => ({ list: 'ordered 0', text })),
  )
})

it('an item keeps the reference to its footnote', () => {
  const chars = list(['•', '•', '•']).flatMap(([y, ...pieces]) =>
    pieces.flatMap(([text, x]) => mkText(text, x, { y }).chars),
  )
  // a reference as detectFootnotes leaves it: a sign without text
  chars.push({ ...chars.at(-1)!, text: '', noteRef: '101', isGenerated: true })
  const last = analyzed(chars).blocks.at(-1)!
  expect(last).toMatchObject({ kind: 'text', list: { kind: 'bullet' } })
  const spans = last.kind === 'text' ? last.lines.flatMap((line) => line.spans) : []
  expect(spans.map((span) => span.noteRef)).toContain('101')
})

it('an item at the top of a page does not join the paragraph before it', () => {
  const lines = Array.from({ length: 50 }, (_, i): Row => [
    760 - 14 * i,
    ['The terms apply to all', 90],
  ])
  const pages = [pageOf(lines), pageOf(list(['(a)', '(b)', '(c)']))]
  const before = pages[1]!.blocks.length
  stitchCrossPageParagraphs(pages)
  expect(pages[1]!.blocks).toHaveLength(before)
})
