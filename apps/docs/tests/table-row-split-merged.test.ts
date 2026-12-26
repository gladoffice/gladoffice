// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  type SliceOutputs,
  computeSectionedSlicesF2,
  planRowSplit,
  rowSplitCss,
  type BlockBox,
  type TableRowBox,
} from '@gladoffice/docs-core/pagination'

/** n lines of `pitch` px from `top`, one child, `perPara` lines per paragraph */
const linesOf = (n: number, pitch: number, perPara: number, top = 0) => ({
  lines: Array.from({ length: n }, (_, i): [number, number] => [
    top + i * pitch,
    top + (i + 1) * pitch,
  ]),
  childOf: Array.from({ length: n }, () => 0),
  paraOf: Array.from({ length: n }, (_, i) => Math.floor(i / perPara)),
  alignDy: 0,
  alignFrac: 0,
})
const table = (rows: TableRowBox[]): BlockBox => ({
  top: 0,
  height: rows.reduce((s, r) => s + r.height + (r.notesPx ?? 0), 0),
  footnoteExtraPx: rows.reduce((s, r) => s + (r.notesPx ?? 0), 0),
  tableRows: rows,
  modernTableHeaders: true,
})
const float = (rows: TableRowBox[]): BlockBox => ({
  ...table(rows),
  floated: true,
  floatTable: true,
})
const page = [{ contentHeight: 200, forceBreak: false }]

it('text beside a floating table leaves room for its footnote', () => {
  const blocks = [
    float([{ height: 60, notesPx: 60 }]),
    { top: 0, height: 120 },
    { top: 120, height: 60 },
  ]
  const pages = computeSectionedSlicesF2(blocks, page, 180)
  expect(pages.map((p) => p.start)).toEqual([0, 120])
})

it('text beside the last rows of a floating table leaves room only for their notes', () => {
  const blocks = [
    float([
      { height: 120, notesPx: 40 },
      { height: 60, notesPx: 60 },
    ]),
    { top: 120, height: 120 },
    { top: 240, height: 60 },
  ]
  const pages = computeSectionedSlicesF2(blocks, page, 300)
  expect(pages.map((p) => p.start)).toEqual([0, 120, 240])
})

it('a break above a floating table mark takes its footnote along', () => {
  const block = float([{ height: 120, notesPx: 60 }])
  block.noteBands = [{ offset: 100, height: 60 }]
  const text = [
    { top: 0, height: 80 },
    { top: 80, height: 40, keepNext: true },
    { top: 120, height: 60 },
    { top: 180, height: 60 },
  ]
  const pages = computeSectionedSlicesF2([block, ...text], page, 240)
  expect(pages.map((p) => p.start)).toEqual([0, 80, 180])
})

it('a split row reserves a footnote on the page of its mark', () => {
  const cells = [linesOf(5, 60, 1), linesOf(3, 60, 1)]
  const block = table([{ height: 300, cells, cutYs: [60, 120, 180, 240], notesPx: 60 }])
  block.noteBands = [{ offset: 245, height: 60 }]
  const pages = computeSectionedSlicesF2([block], page, 300, { rowSplits: [] })
  expect(pages.map((p) => [p.start, p.end])).toEqual([
    [0, 180],
    [180, 300],
  ])
})

it('Keep with next leaves a later footnote with the rest of the row', () => {
  const block = table([
    { height: 80 },
    { height: 40, keepNext: true },
    { height: 120, cutYs: [60], notesPx: 80 },
  ])
  block.noteBands = [{ offset: 190, height: 80 }]
  const pages = computeSectionedSlicesF2([block], page, 240)
  expect(pages.map((p) => p.start)).toEqual([0, 180])
})

it('a long vertical row continues each cell at its own line edge', () => {
  const block = table([{ height: 300, cells: [linesOf(15, 20, 15), linesOf(9, 30, 9)] }])
  const el = document.createElement('table')
  el.className = 'doc-vert-block'
  el.innerHTML = '<tr><td><p>First</p></td><td><p>Second</p></td></tr>'
  block.el = el
  const out: SliceOutputs = { rowSplits: [] }
  const pages = computeSectionedSlicesF2([block], [{ ...page[0], vertical: 'tbRl' }], 300, out)
  expect(pages.map((s) => s.start)).toEqual([0, 200])
  const css = rowSplitCss(out.rowSplits!, [block], pages)
  expect(css).toContain('clip-path:inset(0 200.0px 0 0.0px)')
  expect(css).toContain('clip-path:inset(0 180.0px 0 0.0px)')
  expect(css).toContain('transform:translateX(-20.0px)')
})

describe('table rows with a vertically merged cell (docs-word-fidelity.md §9)', () => {
  it('a merged cell line below its first row does not lengthen that row', () => {
    // row 0 is 100px: cell 0 holds 5 lines of its own; cell 1 opens a vMerge group
    // whose 8 lines run on through rows 1-2 (lines 5-7 lie below row 0)
    const row: TableRowBox = {
      height: 100,
      contentBottom: 160,
      cells: [linesOf(5, 20, 5), linesOf(8, 20, 8)],
    }
    // 60px of room: the row splits, and its last fragment ends at the row's own
    // bottom, not at the merged cell's last line
    const plan = planRowSplit(row, 60, 200, () => 200)
    expect(plan).toMatchObject({ lastFragment: 40, target: 100 })
  })

  it('a split row opening a vMerge group ends at its own bottom; the group runs on', () => {
    // a 120px row, then a 100px row whose cell 1 opens a merged cell of 9 lines
    // (to 180px: through the 60px row below). 80px of room: the row splits, its
    // continuation is 20px on page 2 and the next row follows it there; no row
    // is stretched to hold the merged cell's later lines (Word: Weekly_Schedule)
    const rows: TableRowBox[] = [
      { height: 120 },
      { height: 100, contentBottom: 180, cells: [linesOf(5, 20, 1), linesOf(9, 20, 1)] },
      { height: 60, contentBottom: 60, cutYs: [20, 40] },
    ]
    const out: SliceOutputs = { rowFills: [], rowSplits: [] }
    const slices = computeSectionedSlicesF2([table(rows)], page, 280, out)
    expect(out.rowFills).toEqual([])
    expect(slices.map((s) => [s.start, s.end])).toEqual([
      [0, 200],
      [200, 280],
    ])
  })
})
