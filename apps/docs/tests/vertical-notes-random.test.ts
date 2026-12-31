// SPDX-License-Identifier: Apache-2.0
// Footnotes of vertical text in random layouts (docs/spec/docs-vertical-text.md, Footnotes)
import { expect, it } from 'vitest'
import { FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import {
  cellCutYs,
  cellLinesOf,
  computeSectionedSlicesF2,
  pageAt,
  type BlockBox,
  type SectionGeom,
} from '@gladoffice/docs-core/pagination'

const LINE = 30
const NOTE_LINE = 20
/** the space below a page's last paragraph may stand past its end */
const AFTER = 10
const GEOMS: SectionGeom[] = [
  { contentHeight: 600, forceBreak: false, vertical: 'tbRl', contentWidth: 900 },
  { contentHeight: 450, forceBreak: true, vertical: 'btLr', contentWidth: 900 },
  { contentHeight: 600, forceBreak: true },
]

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
const lineEnds = (height: number) =>
  Array.from({ length: height / NOTE_LINE - 1 }, (_, n) => (n + 1) * NOTE_LINE)
const sum = (heights: number[]) => heights.reduce((all, height) => all + height, 0)

/** The faults of one layout of up to eight blocks: lines, one whole box, or rows of a table. */
function faultsOf(seed: number, geoms = GEOMS): string[] {
  const rnd = random(seed)
  const count = 1 + rnd(8)
  const [second, third] = [rnd(count + 1), rnd(count + 1)].sort((a, b) => a - b)
  const notes: { y: number; height: number; block: number; mark: number }[] = []
  let top = 0
  const blocks = Array.from({ length: count }, (_, i): BlockBox => {
    const section = i < second ? 0 : i < third ? 1 : 2
    const kind = ['lines', 'lines', 'lines', 'box', 'rows'][rnd(5)]
    const units = kind === 'box' ? 1 + rnd(12) : 1 + rnd(rnd(4) ? 6 : 40)
    // a box without lines has no words to hang a note from
    const own = Array.from({ length: section === 2 || kind === 'box' ? 0 : rnd(3) }, () => ({
      offset: rnd(units) * LINE,
      height: NOTE_LINE * (1 + rnd(rnd(3) ? 6 : 90)),
    }))
      .sort((a, b) => a.offset - b.offset)
      .map((note) => ({ ...note, lineEndsPx: lineEnds(note.height) }))
    own.forEach(({ offset, height }, mark) =>
      notes.push({ y: top + offset, height, block: i, mark }),
    )
    const extra = sum(own.map(({ height }) => height))
    const after = rnd(3) ? 0 : AFTER
    const units0 = Array.from({ length: units }, (_, unit) => unit)
    const block: BlockBox = {
      top,
      height: units * LINE + extra + after,
      section,
      ...(kind === 'lines'
        ? { lineBoxes: units0.map((n) => ({ offsetInBlock: n * LINE, height: LINE })) }
        : {}),
      ...(after ? { spaceAfterPx: after } : {}),
      ...(rnd(6) ? {} : { breakBefore: true }),
      ...(rnd(6) || units > 6 ? {} : { keepNext: true }),
      ...(rnd(6) ? {} : { keepLines: true }),
      ...(rnd(4) ? {} : { widowControl: false }),
      ...(extra ? { footnoteExtraPx: extra, noteBands: own } : {}),
    }
    if (kind === 'rows') {
      const cutYs = units0.slice(1).map((n) => n * LINE)
      block.tableRows =
        section !== 2 && units > 6 && seed % 2
          ? [{ height: units * LINE, cutYs }]
          : units0.map(() => ({ height: LINE }))
    }
    top += units * LINE + after
    return block
  })

  const slices = computeSectionedSlicesF2(blocks, geoms, top)
  const faults: string[] = []
  const shown = notes.map(() => 0)
  // each column of a page has its own notes at its own end
  const bands = slices.flatMap(({ start, end, section, regions, notes: all = [] }) =>
    (regions?.[0].columns ?? [{ start, end }]).map((column, c) => ({
      start: column.start,
      end: column.end,
      section,
      items: all.filter(({ band = 0 }) => band === c),
    })),
  )
  bands.forEach(({ start, end, section, items }, i) => {
    for (const { block, mark, fromPx, toPx, onward } of items) {
      const no = notes.findIndex((note) => note.block === block && note.mark === mark)
      if (fromPx !== shown[no]) faults.push(`note ${no} goes on at ${fromPx}, not at ${shown[no]}`)
      if (!onward && pageAt(bands, notes[no].y + 0.5) - 1 !== i)
        faults.push(`page ${i}: note ${no} is not on the page of its mark`)
      shown[no] = toPx
    }
    if (section === 2 && items.length)
      faults.push(`page ${i}: a note of vertical text on a horizontal page`)
    const notesPx = sum(items.map(({ fromPx, toPx }) => toPx - fromPx))
    const used = end - start + (notesPx ? notesPx + FOOTNOTE_SEPARATOR_H : 0)
    const over = used - geoms[section].contentHeight
    if (over > AFTER + 1) faults.push(`page ${i}: ${Math.round(over)} px too full`)
  })
  notes.forEach(({ height }, no) => {
    if (shown[no] !== height) faults.push(`note ${no}: ${shown[no]} of ${height} px shown`)
  })
  const words = blocks.map(
    ({ section, height, lineBoxes, tableRows, noteBands = [], ...flags }) =>
      `${section}:${lineBoxes ? `${lineBoxes.length} lines` : tableRows ? `${tableRows.length} rows` : `box ${height}`}` +
      noteBands.map((band) => ` note ${band.height} at ${band.offset}`).join('') +
      ['breakBefore', 'keepNext', 'keepLines', 'widowControl']
        .filter((flag) => flag in flags)
        .map((f) => ` ${f}`),
  )
  return faults.map((fault) => `layout ${seed}, ${fault} [${words.join('; ')}]`)
}

it('random vertical text and its footnotes stand once, each page within its room', () => {
  // the last three begin a paragraph on a page that the rest of a note already fills
  const faults = [...Array(3000).keys(), 3476, 16242, 20822]
    .flatMap((seed) => faultsOf(seed))
    .sort((a, b) => a.length - b.length)
  expect({ count: faults.length, first: faults.slice(0, 12) }).toEqual({ count: 0, first: [] })
})

it('random vertical text in columns: each band has its notes at its own end, within its room', () => {
  const inColumns = GEOMS.map((geom, i) => (geom.vertical ? { ...geom, cols: 2 + i } : geom))
  const faults = [...Array(3000).keys()]
    .flatMap((seed) => faultsOf(seed, inColumns))
    .sort((a, b) => a.length - b.length)
  expect({ count: faults.length, first: faults.slice(0, 12) }).toEqual({ count: 0, first: [] })
})

const cells = [
  [52, 20],
  [30, 30],
].map(([length, pitch]) => ({
  ...cellLinesOf(
    Array.from({ length }, (_, i) => ({
      band: [i * pitch, (i + 1) * pitch],
      child: 0,
      para: 0,
    })),
  ),
  alignDy: 0,
  alignFrac: 0,
}))
const height = 1040
const cutYs = cellCutYs(
  cells.map((c) => c.lines),
  height,
)

function checkRow(
  vertical: SectionGeom['vertical'],
  notes: { cell: number; offset: number; height: number }[],
) {
  const extra = sum(notes.map((n) => n.height))
  const block: BlockBox = {
    top: 0,
    height: height + extra,
    footnoteExtraPx: extra,
    noteBands: notes.map(({ cell, ...note }) => ({
      ...note,
      lineEndsPx: lineEnds(note.height),
      at: { row: 0, cell },
    })),
    tableRows: [{ height, cells, cutYs }],
  }
  const geom = { ...GEOMS[0], vertical }
  const out = { rowSplits: [] }
  const pages = computeSectionedSlicesF2([block], [geom], height, out)
  const used = pages.map(({ start, end, notes: items }) => {
    const notesPx = sum((items ?? []).map(({ fromPx, toPx }) => toPx - fromPx))
    return end - start + (items ? notesPx + FOOTNOTE_SEPARATOR_H : 0)
  })
  notes.forEach(({ cell, offset }, mark) => {
    const page = pages.findIndex((p) => p.notes?.some((n) => n.mark === mark))
    const [top, bottom] = cells[cell].lines.find(([, end]) => end > offset)!
    expect(pages.findIndex(({ start, end }) => start <= top && bottom <= end)).toBe(page)
  })
  expect(Math.max(...used)).toBeLessThanOrEqual(geom.contentHeight)
  expect(out.rowSplits).toEqual([])
  return pages.length
}

it('a long vertical row leaves room for a footnote on its last line', () => {
  for (const vertical of ['tbRl', 'btLr'] as const)
    expect(checkRow(vertical, [{ cell: 0, offset: 1025, height: 120 }])).toBe(2)
})

it("vertical cells with different line heights keep each footnote on its mark's page", () => {
  const rnd = random(1)
  for (const vertical of ['tbRl', 'btLr'] as const) {
    checkRow(vertical, [{ cell: 1, offset: 545, height: 20 }])
    for (let i = 0; i < 500; i++)
      checkRow(
        vertical,
        cells.map(({ lines }, cell) => ({
          cell,
          offset: lines[rnd(lines.length)][0] + 5,
          height: NOTE_LINE * (1 + rnd(6)),
        })),
      )
  }
})

function staggeredRow(offset: number, note: number): BlockBox {
  const staggered = [0, LINE / 2].map((lead) => ({
    ...cellLinesOf(
      Array.from({ length: 42 }, (_, i) => ({
        band: [lead + i * LINE, lead + (i + 1) * LINE],
        child: 0,
        para: 0,
      })),
    ),
    alignDy: 0,
    alignFrac: 0,
  }))
  const height = 42.5 * LINE
  const cutYs = cellCutYs(
    staggered.map((c) => c.lines),
    height,
  )
  return {
    top: 0,
    height: height + note,
    footnoteExtraPx: note,
    noteBands: [{ offset, height: note, lineEndsPx: lineEnds(note), at: { row: 0, cell: 0 } }],
    tableRows: [{ height, cells: staggered, cutYs }],
  }
}

it('a long vertical row whose cells share no line edge still goes on over the pages', () => {
  const block = staggeredRow(5, NOTE_LINE)
  const height = block.tableRows![0].height
  const pages = computeSectionedSlicesF2([block], [GEOMS[0]], height, { rowSplits: [] })
  expect(pages.length).toBe(3)
  expect(Math.max(...pages.map(({ start, end }) => end - start))).toBeLessThanOrEqual(600)
})

it('a footnote longer than a page starts beside its mark in a row without common line edges', () => {
  for (const offset of [5, 605]) {
    const note = 800
    const block = staggeredRow(offset, note)
    const slices = computeSectionedSlicesF2([block], [GEOMS[0]], block.tableRows![0].height, {
      rowSplits: [],
    })
    const marked = pageAt(slices, offset) - 1
    const shown = slices.map(({ notes = [] }) => sum(notes.map((n) => n.toPx - n.fromPx)))
    expect(shown[marked]).toBeGreaterThanOrEqual(NOTE_LINE)
    expect(sum(shown)).toBe(note)
    for (const [i, { start, end }] of slices.entries()) {
      const used = end - start + (shown[i] ? shown[i] + FOOTNOTE_SEPARATOR_H : 0)
      expect(used).toBeLessThanOrEqual(GEOMS[0].contentHeight)
    }
  }
})
