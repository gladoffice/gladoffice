// SPDX-License-Identifier: Apache-2.0
/// The rows and columns of a print area that go on paper: the hidden ones, and the rows a
/// filter hides, stay out as in Excel (docs/spec/editors/spreadsheet.md, Hidden rows and
/// columns on paper), so merges, pictures and manual page breaks close up over them.

import { FontCache } from '@univerjs/engine-render'
import { cellModelValues } from '@gladoffice/sheets-core/json-table'
import type { PrintWorksheet } from './print-html'
import type { PrintCellPicture } from './print-cell-pictures'
import type { PrintVisual } from './print-visuals'

export interface PrintArea {
  readonly startRow: number
  readonly startColumn: number
  readonly endRow: number
  readonly endColumn: number
}

/**
 * Univer dimension boundary: a corrupt workbook can report NaN/negative
 * widths/heights, which previously flowed into colgroup styles, left/top
 * accumulators, and scale math as NaNpt. Clamp to a finite positive value.
 */
export function finitePt(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 0) return fallback
  return Math.min(value, 100000)
}

type Shown = (index: number) => boolean

export interface ShownLines {
  readonly row: Shown
  readonly column: Shown
}

export function shownLines(worksheet: PrintWorksheet): ShownLines {
  const sheet = worksheet.getSheet?.()
  return {
    row: (row) => sheet?.getRowVisible(row) ?? true,
    column: (column) => sheet?.getColVisible(column) ?? true,
  }
}

export function linesBetween(start: number, end: number, shown: Shown): number[] {
  const lines: number[] = []
  for (let index = start; index <= end; index += 1) if (shown(index)) lines.push(index)
  return lines
}

/// The cells of `area` that print: what the layout's limit counts.
export function printedCells(area: PrintArea, shown: ShownLines, extraColumns = 0): number {
  return (
    linesBetween(area.startRow, area.endRow, shown.row).length *
    (linesBetween(area.startColumn, area.endColumn, shown.column).length + extraColumns)
  )
}

/// The texts and values of `area`, a row at a time as they are asked for: a hidden row, often
/// one of very many under a filter, is not read.
export function rowReader(worksheet: PrintWorksheet, area: PrintArea) {
  const rows = new Map<number, { display: string[]; raw: unknown[] }>()
  return (row: number) => {
    let read = rows.get(row)
    if (!read) {
      const columns = area.endColumn - area.startColumn + 1
      const range = worksheet.getRange(row, area.startColumn, 1, columns)
      const display = range.getDisplayValues()[0] ?? []
      const cells = range.getCellDatas()
      // the model's, as a formatted number reads as text; a formula shown in its cell is text too
      const raw = (cellModelValues(cells)[0] ?? []).map((value, at) =>
        cells[0]?.[at]?.f && display[at]?.startsWith('=') ? null : value,
      )
      read = { display, raw }
      rows.set(row, read)
    }
    return read
  }
}

/// The printed lines that start a page: for each manual break (the line after it), the first
/// printed line from there on. A break before the first line or after the last adds no page.
export function pageBreakLines(lines: readonly number[], breaks: readonly number[] = []) {
  const starts = new Set<number>()
  for (const at of breaks) {
    const index = lines.findIndex((line) => line >= at)
    if (index > 0) starts.add(lines[index]!)
  }
  return starts
}

/// Excel's default print range covers the cells, those with a picture alone included, and the
/// drawings over them.
export function usedArea(
  worksheet: PrintWorksheet,
  visuals: readonly PrintVisual[],
  shown: ShownLines,
  pictures: readonly PrintCellPicture[] = [],
): PrintArea {
  const merges = pictures.length ? worksheet.getMergedRanges() : []
  const cells = pictures.map(({ row, column }) => {
    const merge = merges.find((m) => m.getRow() === row && m.getColumn() === column)
    return {
      endRow: row + (merge?.getHeight() ?? 1) - 1,
      endColumn: column + (merge?.getWidth() ?? 1) - 1,
    }
  })
  return {
    startRow: 0,
    startColumn: 0,
    endRow: Math.max(
      worksheet.getLastRow(),
      0,
      ...visuals.map((visual) => visual.toRow),
      ...cells.map((cell) => cell.endRow),
    ),
    endColumn: Math.max(
      worksheet.getLastColumn(),
      0,
      ...cells.map((cell) => cell.endColumn),
      ...visuals.map((visual) => visualEndColumn(worksheet, visual, shown)),
    ),
  }
}

/// The last column a visual covers. An anchor that ends where a column starts names that
/// column, which holds nothing of it: counted, it could print as a blank page across.
function visualEndColumn(
  worksheet: PrintWorksheet,
  visual: PrintVisual,
  shown: ShownLines,
): number {
  let reach = finitePt(visual.offsetXPx, 0) + finitePt(visual.widthPx, 1)
  let column = visual.fromColumn
  while (column < visual.toColumn) {
    const width = shown.column(column) ? finitePt(worksheet.getColumnWidth(column), 64) : 0
    if (reach <= width + 0.5) break
    reach -= width
    column += 1
  }
  return column
}

/// A merge as printed, on the first of its cells that prints; `row` and `column` hold its text and style.
interface PrintedMerge {
  readonly row: number
  readonly column: number
  readonly endRow: number
  readonly endColumn: number
  readonly rowSpan: number
  readonly columnSpan: number
  /// the rest of a merge whose text stands in the rows printed above
  readonly isRest: boolean
}

/// `parts` are the runs of rows that print one after another: title rows above, and the area's
/// own. A merge has a cell in each it reaches, as a table row cannot span out of its section.
export function mergeMaps(
  worksheet: PrintWorksheet,
  area: PrintArea,
  shown: ShownLines,
  parts: readonly { readonly start: number; readonly end: number }[] = [
    { start: area.startRow, end: area.endRow },
  ],
) {
  const anchors = new Map<string, PrintedMerge>()
  const covered = new Set<string>()
  for (const merge of worksheet.getMergedRanges()) {
    const row = merge.getRow()
    const column = merge.getColumn()
    const endRow = row + merge.getHeight() - 1
    const endColumn = column + merge.getWidth() - 1
    if (column > area.endColumn || endColumn < area.startColumn) continue
    const from = Math.max(column, area.startColumn)
    const columns = linesBetween(from, Math.min(endColumn, area.endColumn), shown.column)
    let isRest = false
    for (const { start, end } of parts) {
      const rows = linesBetween(Math.max(row, start), Math.min(endRow, end), shown.row)
      if (rows.length === 0 || columns.length === 0) continue
      for (const r of rows) for (const c of columns) covered.add(`${r}:${c}`)
      const key = `${rows[0]}:${columns[0]}`
      covered.delete(key)
      const spans = { rowSpan: rows.length, columnSpan: columns.length }
      anchors.set(key, { row, column, endRow, endColumn, ...spans, isRest })
      isRest = true
    }
  }
  return { anchors, covered }
}

/// How much of a run of `size` px, from `offset` px inside line `from`, lies on shown lines.
/// A frame counts a line as at least 1px (workbook-visuals/install.tsx).
function shownPx(
  run: { from: number; to: number; offset: number; size: number },
  linePx: (index: number) => number,
  shown: Shown,
): number {
  if (linesBetween(run.from, run.to, shown).length > run.to - run.from) return run.size
  let { offset, size: left } = run
  let hidden = 0
  let any = false
  for (let index = run.from; index <= run.to && left > 0.5; index += 1) {
    const here = Math.min(left, Math.max(0, Math.max(linePx(index), 1) - offset))
    if (!shown(index)) hidden += here
    else if (here > 0) any = true
    left -= here
    offset = 0
  }
  return any ? run.size - hidden : 0
}

/// A chart or picture as printed: smaller by the hidden lines under it, as Excel's move and
/// size with the cells; null with nothing but hidden lines under it.
export function shownVisual(
  visual: PrintVisual,
  worksheet: PrintWorksheet,
  shown: ShownLines,
): PrintVisual | null {
  if (visual.framed) return visual
  const { fromRow, toRow, fromColumn, toColumn } = visual
  const widthPx = shownPx(
    { from: fromColumn, to: toColumn, offset: visual.offsetXPx, size: visual.widthPx },
    (column) => worksheet.getColumnWidth(column),
    shown.column,
  )
  const heightPx = shownPx(
    { from: fromRow, to: toRow, offset: visual.offsetYPx, size: visual.heightPx },
    (row) => worksheet.getRowHeight(row),
    shown.row,
  )
  if (widthPx === visual.widthPx && heightPx === visual.heightPx) return visual
  if (widthPx <= 0 || heightPx <= 0) return null
  return {
    ...visual,
    offsetXPx: shown.column(fromColumn) ? visual.offsetXPx : 0,
    offsetYPx: shown.row(fromRow) ? visual.offsetYPx : 0,
    widthPx,
    heightPx,
    drawn: { widthPx: visual.widthPx, heightPx: visual.heightPx },
  }
}

/// FontCache measures on a canvas; without a document (Node) there is nothing to measure.
export function measureText(text: string, font: string): number {
  try {
    return FontCache.getMeasureText(text, font).width
  } catch {
    return 0
  }
}
