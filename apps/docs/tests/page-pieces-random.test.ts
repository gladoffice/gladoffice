// SPDX-License-Identifier: Apache-2.0
// The property of docs/spec/docs-page-pieces.md: over random documents, and over the smallest ones
// that once broke it. A longer run: GLADOFFICE_RANDOM_PAGES=100000 bunx vitest run page-pieces-random
import { describe, expect, it } from 'vitest'
import {
  pageFaults,
  randomDoc,
  smallest,
  type Doc,
  type Flags,
  type Mark,
  type Part,
  type Row,
} from './helpers/random-pages'

const PAGE = { contentHeight: 500, forceBreak: false }
const text = (count: number, marks: Mark[] = [], flags: Flags = {}): Part => ({
  lines: Array<number>(count).fill(20),
  marks,
  flags,
  section: 0,
})
const table = (rows: Row[], marks: Mark[] = [], float = true): Part => ({
  rows,
  float,
  marks,
  flags: {},
  section: 0,
})
const doc = (parts: Part[], geom = {}, endnotes: number[] = []): Doc => ({
  parts,
  geoms: [{ ...PAGE, ...geom }],
  endnotes,
})
const note = (height: number, line = 0): Mark => ({ line, height })
/** a row of one cell with lines of 20 px */
const cellRow = (count: number, more: Partial<Row> = {}): Row => ({
  height: count * 20,
  cells: [
    {
      lines: Array.from({ length: count }, (_, i): [number, number] => [i * 20, (i + 1) * 20]),
      childOf: Array<number>(count).fill(0),
      paraOf: Array<number>(count).fill(0),
      alignDy: 0,
      alignFrac: 0,
    },
  ],
  ...more,
})

describe('every line, row and note on one page, whole and in its room', () => {
  const cases: [string, Doc][] = [
    [
      'two footnotes that both wait for the next page',
      doc([table([{ height: 475 }], [note(45)]), text(2, [note(30)])]),
    ],
    [
      'a second page lower than the first',
      doc([text(24), text(22, [note(30)])], { contentHeight: 400, firstContentHeight: 500 }),
    ],
    ['an endnote longer than what is left of the page', doc([text(22)], {}, [180])],
    [
      'footnotes below columns, the longer one without the mark',
      doc([text(42, [note(90)])], { cols: 2 }),
    ],
    [
      'a page break beside the last part of a floating table',
      doc([table([{ height: 490 }, { height: 100 }]), text(2), text(3, [], { breakBefore: true })]),
    ],
    [
      'kept rows whose footnote has no room beside what precedes them',
      doc([
        text(10),
        table(
          [cellRow(9, { keepNext: true }), cellRow(3)],
          [{ ...note(180), cell: 0, cellLine: 0 }],
          false,
        ),
      ]),
    ],
    [
      'a footnote marked in the last line of a row cut over two pages',
      doc([table([cellRow(40)], [{ ...note(90), cell: 0, cellLine: 39 }], false)]),
    ],
    [
      'a footnote of a cut row that nearly fills the next page',
      doc([text(15), table([cellRow(10)], [{ ...note(555), cell: 0, cellLine: 4 }], false)]),
    ],
    [
      'a table in columns over hundreds of pages, a footnote at every twelfth row',
      doc(
        [
          table(
            Array.from({ length: 3600 }, () => ({ height: 100, cantSplit: true })),
            Array.from({ length: 300 }, (_, i) => note(15, i * 12 + 5)),
            false,
          ),
        ],
        { cols: 2 },
      ),
    ],
    ['a row cut over two columns', doc([table([cellRow(30)], [], false)], { cols: 2 })],
    [
      'two floating tables behind each other at one paragraph, both cut',
      doc([
        table(Array.from({ length: 6 }, () => ({ height: 100 }))),
        table(Array.from({ length: 6 }, () => ({ height: 100 }))),
        text(3),
      ]),
    ],
    [
      'two floating tables beside each other, both cut',
      doc([
        text(5),
        table(Array.from({ length: 6 }, () => ({ height: 100 }))),
        { ...table(Array.from({ length: 6 }, () => ({ height: 100 }))), beside: true },
        text(3),
      ]),
    ],
    [
      'a short floating table beside one that is cut',
      doc([
        text(5),
        table(Array.from({ length: 6 }, () => ({ height: 100 }))),
        { ...table([{ height: 100 }]), beside: true },
        text(3),
      ]),
    ],
    [
      'an edit that makes room for a kept run on the page before',
      doc([
        text(25),
        text(2),
        ...[8, 9, 10].map((count) => text(count, [], { keepNext: true })),
        text(11),
      ]),
    ],
    [
      'two cells that mark footnotes in lines beside each other',
      doc([
        text(18),
        table(
          [{ height: 120, cells: [...cellRow(6).cells!, ...cellRow(6).cells!] }],
          [
            { ...note(105), cell: 0, cellLine: 2 },
            { ...note(15), cell: 1, cellLine: 2 },
          ],
          false,
        ),
      ]),
    ],
    [
      'an unbreakable row higher than the first page alone',
      doc([table([{ height: 400, cantSplit: true }], [], false), text(3)], {
        firstContentHeight: 300,
      }),
    ],
  ]
  it.each(cases)('%s', (_, own) => {
    expect(pageFaults(own)).toEqual([])
  })

  const count = Number(process.env.GLADOFFICE_RANDOM_PAGES ?? 3000)
  it(
    `${count} random documents`,
    () => {
      for (let seed = 0; seed < count; seed++) {
        if (!pageFaults(randomDoc(seed)).length) continue
        const least = smallest(randomDoc(seed), (own) => pageFaults(own).length > 0)
        expect.fail(`seed ${seed}: ${pageFaults(least).join('\n')}\n${JSON.stringify(least)}`)
      }
    },
    60_000 + count * 20,
  )
})
