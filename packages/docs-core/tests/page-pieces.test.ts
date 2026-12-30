// SPDX-License-Identifier: Apache-2.0
// Footnotes and floating tables as pieces of a page (docs/spec/docs-page-pieces.md)
import { describe, expect, it } from 'vitest'
import { FOOTNOTE_SEPARATOR_H } from '../src/line-metrics'
import {
  computeSectionedSlicesF2,
  isResumePage,
  pageAt,
  type BlockBox,
  type PageSlice,
  type RowCellBox,
  type SliceOutputs,
} from '../src/pagination'

const LINE = 20
const PAGE = 500
const GEOMS = [{ contentHeight: PAGE, forceBreak: false }]
const NOTE_LINE = 15

const sum = (heights: number[]) => heights.reduce((all, height) => all + height, 0)
const ends = (height: number) =>
  Array.from({ length: Math.ceil(height / NOTE_LINE) - 1 }, (_, i) => (i + 1) * NOTE_LINE)
type Mark = { offset: number; height: number; at?: { row: number; cell: number } }
const noted = (marks: Mark[]): Partial<BlockBox> =>
  marks.length
    ? {
        footnoteExtraPx: sum(marks.map(({ height }) => height)),
        noteBands: marks.map((mark) => ({ ...mark, lineEndsPx: ends(mark.height) })),
      }
    : {}
const withNotes = (block: BlockBox, marks: Mark[]): BlockBox => ({
  ...block,
  ...noted(marks),
  height: block.height + sum(marks.map(({ height }) => height)),
})
/** A paragraph; `notes` holds for a line the heights of its footnotes. */
const lines = (count: number, notes: Record<number, number[]> = {}, more = {}): BlockBox =>
  withNotes(
    {
      top: 0,
      height: count * LINE,
      lineBoxes: Array.from({ length: count }, (_, i) => ({
        offsetInBlock: i * LINE,
        height: LINE,
      })),
      ...more,
    },
    Object.entries(notes).flatMap(([line, heights]) =>
      heights.map((height) => ({ offset: Number(line) * LINE + 2, height })),
    ),
  )
/** A table, `notes[i]` the height of the footnote marked in row `i`. */
const table = (heights: number[], notes: number[] = [], headers = 0, float = true): BlockBox =>
  withNotes(
    {
      top: 0,
      height: sum(heights),
      ...(float ? { floated: true, floatTable: true } : {}),
      tableRows: heights.map((height, i) => ({
        height,
        ...(i < headers ? { isHeader: true } : {}),
      })),
    },
    notes.flatMap((height, i) =>
      height ? [{ offset: sum(heights.slice(0, i)) + 2, height }] : [],
    ),
  )
const textHeight = (block: BlockBox) => block.height - (block.footnoteExtraPx ?? 0)

/** Slices as the canvas does: the text beside a split table moves down to its last portion. */
function layout(blocks: BlockBox[]): PageSlice[] {
  const carried = new Map<BlockBox, number>()
  for (let round = 0; round < 20; round++) {
    let top = 0
    let total = 0
    for (const block of blocks) {
      block.top = top
      total = Math.max(total, top + textHeight(block))
      top += block.floated ? (carried.get(block) ?? 0) : textHeight(block)
    }
    const out: SliceOutputs = { floatSplits: [] }
    const slices = computeSectionedSlicesF2(blocks, GEOMS, Math.max(total, top), out)
    let settled = true
    for (const block of blocks.filter((b) => b.floated)) {
      const carry = out.floatSplits!.find((s) => s.blockTop === block.top)?.carryPx ?? 0
      if (Math.abs(carry - (carried.get(block) ?? 0)) > 0.5) settled = false
      carried.set(block, carry)
    }
    if (settled) return slices
  }
  throw new Error('the layout does not settle')
}

const notesOn = ({ notes = [] }: PageSlice) => sum(notes.map((n) => n.toPx - n.fromPx))

/** What of the blocks is lost, shown twice, or without room. */
function faultsOf(blocks: BlockBox[], slices: PageSlice[]): string[] {
  const faults: string[] = []
  slices.forEach((slice, i) => {
    const notesPx = notesOn(slice)
    const limit = PAGE - (notesPx ? notesPx + FOOTNOTE_SEPARATOR_H : 0)
    const used = slice.end - slice.start + (slice.repeatHeader?.height ?? 0)
    if (used > limit + 1) faults.push(`page ${i}: ${Math.round(used - limit)} px too full`)
    for (const { y, from, to } of slice.tables ?? [])
      if (y + to - from > limit + 1) faults.push(`page ${i}: its table reaches past its room`)
    if (used < 1 && !slice.notes && !slice.tables) faults.push(`page ${i}: blank`)
  })
  const shownOn = (block: number, top: number, bottom: number) =>
    slices.flatMap((slice, i) => {
      const inText = top >= slice.start - 0.5 && bottom <= slice.end + 0.5
      const apart = slice.tables?.some(
        (t) => t.block === block && top >= t.from - 0.5 && bottom <= t.to + 0.5,
      )
      return apart || (inText && !slice.hides?.includes(block)) ? [i] : []
    })
  blocks.forEach((block, bi) => {
    const { top, lineBoxes, tableRows, noteBands = [] } = block
    let y = top
    for (const { height } of lineBoxes ?? tableRows ?? []) {
      const on = shownOn(bi, y, y + height)
      if (on.length !== 1) faults.push(`block ${bi} at ${y - top}: on pages [${on}]`)
      y += height
    }
    noteBands.forEach(({ offset, height }, mark) => {
      let shown = 0
      let first = -1
      slices.forEach(({ notes = [] }, i) => {
        for (const piece of notes) {
          if (piece.block !== bi || piece.mark !== mark) continue
          if (first < 0) first = i
          if (piece.fromPx !== shown) faults.push(`note ${bi}/${mark} at ${piece.fromPx}`)
          shown = piece.toPx
        }
      })
      if (shown !== height) faults.push(`note ${bi}/${mark}: ${shown} of ${height} px`)
      const unit = (lineBoxes ?? tableRows)!.reduce(
        (at, { height: h }) => (at.end > offset ? at : { start: at.end, end: at.end + h }),
        { start: 0, end: 0 },
      )
      const [page] = shownOn(bi, top + unit.start, top + unit.end)
      const onward = slices[first]?.notes?.some(
        (p) => p.block === bi && p.mark === mark && p.onward,
      )
      if (first !== page && !(onward && first > page))
        faults.push(`note ${bi}/${mark} begins on page ${first}, its mark is on ${page}`)
    })
  })
  return faults
}
const starts = (slices: PageSlice[]) => slices.map(({ start }) => start)

describe('floating tables', () => {
  it('text beside the last part of a floating table begins at the top of the page, the rows below the header', () => {
    // 480 px of rows on page 1; two rows of 60 stand below the repeated header on page 2
    const blocks = [table([30, ...Array(9).fill(50), 60, 60], [], 1), lines(30)]
    const slices = layout(blocks)
    expect(slices[1]).toMatchObject({
      start: 480,
      tables: [{ block: 0, from: 480, to: 600, y: 30 }],
    })
    expect(slices[1].tables![0].repeatHeader).toEqual({ top: 0, height: 30 })
    expect(slices[1].repeatHeader).toBeUndefined()
    // the text has the whole page, not the page less the header
    expect(slices[1].end).toBe(480 + PAGE)
    expect(faultsOf(blocks, slices)).toEqual([])
  })

  it('a floating table that ends inside a line of the text beside it is shown whole', () => {
    // 5 lines above, then rows down to 495 beside lines that end at 460
    const blocks = [lines(5), table([200, 195]), lines(18), lines(3, {}, { keepLines: true })]
    const slices = layout(blocks)
    expect(slices[1].start).toBe(460)
    expect(slices[0].tables).toEqual([{ block: 1, from: 100, to: 495, y: 100 }])
    expect(slices.map(({ hides }) => hides)).toEqual([[1], [1]])
    expect(faultsOf(blocks, slices)).toEqual([])
  })

  it('text beside a floating table leaves the room of its footnotes', () => {
    const blocks = [table([100], [60]), lines(40)]
    const slices = layout(blocks)
    // 500 - 60 - 16 = 424: 21 lines
    expect(slices[1].start).toBe(420)
    expect(faultsOf(blocks, slices)).toEqual([])
  })
})

it('a forced break after the last part of a table turns the page where the text ends', () => {
  const rows = [30, ...Array(18).fill(50), 100]
  const blocks = [table(rows, [], 1), lines(6), lines(3, {}, { breakBefore: true })]
  expect(faultsOf(blocks, layout(blocks))).toEqual([])
})

it('a floating table that ends at the foot of the page sends its footnote on', () => {
  const blocks = [
    table([302]),
    { ...table([180], [60]), top: 310 },
    lines(30, {}, { widowControl: false }),
  ]
  const slices = computeSectionedSlicesF2(blocks, GEOMS, 600)
  expect(slices[0].notes).toBeUndefined()
  expect(slices[1].notes).toMatchObject([{ block: 1, fromPx: 0, toPx: 60 }])
})

it('the repeated header is read where a table moved down the page has it', () => {
  const block: BlockBox = {
    ...table([30, 350, 200], [], 1),
    pageRelVyPx: 100,
    pageRelVAnchor: 'margin',
  }
  const slices = computeSectionedSlicesF2([block, lines(3)], GEOMS, 580)
  expect(slices[1].tables![0].repeatHeader).toEqual({ top: 100, height: 30 })
})

describe('footnotes', () => {
  it('a row longer than a page whose footnotes fill one ends', () => {
    const height = 600
    const block = withNotes({ top: 0, height, tableRows: [{ height, contentBottom: height }] }, [
      { offset: 10, height: 240 },
      { offset: 30, height: 240 },
      { offset: 50, height: 30 },
    ])
    const slices = computeSectionedSlicesF2([block], GEOMS, height)
    expect(sum(slices.map(notesOn))).toBe(510)
    expect(slices.at(-1)!.end).toBe(height)
  })

  it('the space after a paragraph takes no room from its footnote', () => {
    const last = lines(1, { 0: [60] })
    const blocks = [
      lines(20),
      { ...last, top: 400, height: last.height + 12, spaceAfterPx: 12 },
      { ...lines(1), top: 432, section: 1 },
    ]
    const geoms = [...GEOMS, { contentHeight: PAGE, forceBreak: true }]
    expect(starts(computeSectionedSlicesF2(blocks, geoms, 452))).toEqual([0, 432])
  })

  it('a footnote without room goes on on the next page after its last line that fits', () => {
    // the mark's line ends at 440: 44 px of the note's 90 have room, two lines of 15
    const blocks = [lines(22, { 21: [90] }), lines(10)]
    const slices = layout(blocks)
    expect(slices[0]).toMatchObject({ start: 0, end: 440 })
    expect(slices[0].notes).toEqual([{ block: 0, mark: 0, fromPx: 0, toPx: 30 }])
    expect(slices[1].notes).toEqual([{ block: 0, mark: 0, fromPx: 30, toPx: 90, onward: true }])
    expect(faultsOf(blocks, slices)).toEqual([])
  })

  it('a footnote longer than a page takes pages of its own', () => {
    const blocks = [lines(5, { 4: [1200] }), lines(5)]
    const slices = layout(blocks)
    expect(slices.map((s) => s.end - s.start)).toEqual([100, 0, 100])
    expect(faultsOf(blocks, slices)).toEqual([])
  })

  it('a line whose two footnotes are longer than a page is placed all the same', () => {
    const blocks = [lines(3, { 0: [480, 30] }), lines(3)]
    const slices = layout(blocks)
    expect(slices[0].end).toBe(20)
    expect(faultsOf(blocks, slices)).toEqual([])
  })

  it('only the pages with a mark keep room for the separator', () => {
    const rows = Array(40).fill(50)
    const blocks = [table(rows, [30], 0, false)]
    const slices = layout(blocks)
    // 500 - 30 - 16 = 454 on the first page, then ten rows of 50
    expect(starts(slices).slice(0, 3)).toEqual([0, 450, 950])
    expect(faultsOf(blocks, slices)).toEqual([])
  })

  it('a pass does not resume on a page that begins with the rest of a footnote', () => {
    const slices = layout([lines(22, { 21: [90] }), ...Array.from({ length: 20 }, () => lines(3))])
    expect(isResumePage(slices, 1)).toBe(false)
    expect(isResumePage(slices, 2)).toBe(true)
  })
})

/** mulberry32: the same layouts in every run */
function random(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

/** Paragraphs, tables and one or two floating tables, with footnotes in all of them. */
function randomBlocks(seed: number): BlockBox[] {
  const rnd = random(seed)
  const noteHeight = () => NOTE_LINE * (1 + rnd(rnd(8) ? 6 : 50))
  const text = (count: number) =>
    Array.from({ length: count }, () => {
      const own = 1 + rnd(rnd(6) ? 6 : 40)
      const notes = Object.fromEntries(
        Array.from({ length: rnd(4) ? 0 : 1 + rnd(2) }, () => [
          rnd(own),
          Array.from({ length: 1 + rnd(2) }, noteHeight),
        ]),
      )
      return lines(own, notes, {
        ...(rnd(5) || own > 6 ? {} : { keepNext: true }),
        ...(rnd(5) ? {} : { keepLines: true }),
        ...(rnd(4) ? {} : { widowControl: false }),
      })
    })
  const rows = (float: boolean) => {
    const heights = Array.from({ length: 1 + rnd(rnd(3) ? 6 : 24) }, () => 20 + rnd(50))
    const notes = heights.map(() => (rnd(4) ? 0 : noteHeight()))
    return table(heights, notes, rnd(2) ? rnd(3) : 0, float)
  }
  const first = rows(true)
  return [
    ...text(rnd(8)),
    first,
    ...text(Math.ceil(first.height / LINE)),
    ...(rnd(2) ? [rows(false)] : []),
    ...text(rnd(4)),
    ...(rnd(2) ? [rows(true)] : []),
    ...text(rnd(12)),
  ]
}

it('random layouts: every line, row and note once, each page within its room', () => {
  const faults: string[] = []
  for (let seed = 0; seed < 3000; seed++) {
    const blocks = randomBlocks(seed)
    faults.push(...faultsOf(blocks, layout(blocks)).map((fault) => `layout ${seed}, ${fault}`))
  }
  expect({ count: faults.length, first: faults.slice(0, 12) }).toEqual({ count: 0, first: [] })
})

/** a cell of one paragraph: `count` lines of `pitch` px from `lead` */
const cell = (count: number, pitch: number, lead = 0): RowCellBox => ({
  lines: Array.from({ length: count }, (_, i): [number, number] => [
    lead + i * pitch,
    lead + (i + 1) * pitch,
  ]),
  childOf: Array(count).fill(0),
  paraOf: Array(count).fill(0),
  alignDy: 0,
  alignFrac: 0,
})

interface CellMark {
  row: number
  cell: number
  line: number
  height: number
}

/** The faults of a table after `before` px of text whose rows are cut cell by cell. */
function rowFaults(cells: RowCellBox[][], marks: CellMark[], before: number): string[] {
  const natural = cells.map((own) => Math.max(...own.map((c) => c.lines.at(-1)![1])) + 4)
  const extra = natural.map(() => 0)
  const heights = [...natural]
  for (let round = 0; round < 20; round++) {
    const rowTop = (row: number) => sum(heights.slice(0, row))
    const block = withNotes(
      {
        top: before,
        height: sum(heights),
        modernTableHeaders: true,
        tableRows: cells.map((own, i) => ({
          height: heights[i],
          splitExtra: extra[i],
          cells: own,
        })),
      },
      marks.map(({ row, cell: at, line, height }) => ({
        offset: rowTop(row) + cells[row][at].lines[line][0] + 2,
        height,
        at: { row, cell: at },
      })),
    )
    const blocks = [{ top: 0, height: before }, block].slice(before ? 0 : 1)
    const out: SliceOutputs = { rowFills: [], rowSplits: [] }
    const slices = computeSectionedSlicesF2(blocks, GEOMS, before + sum(heights), out)
    let settled = true
    heights.forEach((height, i) => {
      const fill = out.rowFills!.find((f) => f.row === i)
      heights[i] = Math.max(fill?.targetPx ?? 0, natural[i])
      extra[i] = fill?.extraPx ?? 0
      if (Math.abs(heights[i] - height) > 0.5) settled = false
    })
    if (!settled) continue
    const faults = slices.flatMap((slice, i) => {
      const notesPx = notesOn(slice)
      const used = slice.end - slice.start
      const over = used + (notesPx ? notesPx + FOOTNOTE_SEPARATOR_H : 0) - PAGE
      return over > 1
        ? [`page ${i}: ${Math.round(over)} px too full`]
        : used > 1 && used < 14
          ? [`page ${i} has room for no line`]
          : []
    })
    marks.forEach((mark, i) => {
      // the pages that draw the mark's line, by the rules the preview clips a cell with
      const own = cells[mark.row][mark.cell].lines
      const [top, bottom] = own[mark.line]
      const split = out.rowSplits!.find(({ row }) => row === mark.row)
      const from = split
        ? [...new Set(split.rules.map((rule) => rule.from))].filter((at) =>
            split.rules
              .filter((r) => r.from === at && r.cell === mark.cell && r.child === 0)
              .every(
                ({ hide, clipTop = 0, clipBottom = 0 }) =>
                  !hide &&
                  top >= own[0][0] + clipTop - 1 &&
                  bottom <= own.at(-1)![1] - clipBottom + 1,
              ),
          )
        : [before + rowTop(mark.row) + top]
      const pages = from.map((y) => pageAt(slices, y + 0.5) - 1)
      const pieces = slices.flatMap(({ notes = [] }, page) =>
        notes.filter((n) => n.mark === i).map((n) => ({ ...n, page })),
      )
      if (sum(pieces.map((n) => n.toPx - n.fromPx)) !== mark.height)
        faults.push(`note ${i} is not shown whole`)
      if (pages.length !== 1 || !pieces[0]) faults.push(`note ${i}: its line on [${pages}]`)
      else if (pieces[0].page !== pages[0] && !pieces[0].onward)
        faults.push(`note ${i} on page ${pieces[0].page}, its line on ${pages[0]}`)
    })
    return faults
  }
  return ['the layout does not settle']
}

it("a cut row draws each footnote on the page of its mark's line", () => {
  expect(
    rowFaults([[cell(40, 20), cell(40, 20, 10)]], [{ row: 0, cell: 1, line: 39, height: 90 }], 0),
  ).toEqual([])
  // the end of the note fills the next page but for 4 px
  expect(
    rowFaults([[cell(10, 20), cell(10, 20)]], [{ row: 0, cell: 0, line: 4, height: 555 }], 300),
  ).toEqual([])
  const faults: string[] = []
  for (let seed = 0; seed < 3000; seed++) {
    const rnd = random(seed)
    const cells = Array.from({ length: 1 + rnd(3) }, () =>
      Array.from({ length: 2 }, () => cell(1 + rnd(rnd(2) ? 8 : 60), 15 + rnd(16), rnd(12))),
    )
    const marks = cells
      .flatMap((own, row) =>
        Array.from({ length: rnd(5) }, () => {
          const at = rnd(2)
          const height = NOTE_LINE * (1 + rnd(5))
          return { row, cell: at, line: rnd(own[at].lines.length), height }
        }),
      )
      .sort((a, b) => a.row - b.row || a.cell - b.cell || a.line - b.line)
    const found = rowFaults(cells, marks, rnd(3) ? rnd(400) : 0)
    faults.push(...found.map((fault) => `layout ${seed}, ${fault}`))
  }
  expect({ count: faults.length, first: faults.slice(0, 12) }).toEqual({ count: 0, first: [] })
})
