// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Page Break Preview overlay (View tab): page boundaries drawn as float DOM
 * layers anchored to cell ranges, so they scroll and zoom with the grid.
 * Manual breaks are solid blue, automatic ones dashed; each page carries a
 * centered watermark label. Boundaries are computed from the page setup Print uses
 * (docs/spec/editors/spreadsheet-screen.md) against current row heights and column
 * widths — the same pt math the PDF export uses.
 */
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { t } from './i18n/locale'
import { fitToPageScale, MAX_PRINT_SCALE, MIN_PRINT_SCALE } from './print-scale'
import type { EffectivePageSetup } from './print-settings'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from './univer-state'
import { fileToScreen } from './view-transform'

interface Disposable {
  dispose(): void
}

/// A page boundary: the break sits before this row/column index.
interface PageBoundary {
  readonly index: number
  readonly manual: boolean
}

const PAPER_INCHES: Record<number, { width: number; height: number }> = {
  1: { width: 8.5, height: 11 },
  3: { width: 11, height: 17 },
  5: { width: 8.5, height: 14 },
  7: { width: 7.25, height: 10.5 },
  8: { width: 11.69, height: 16.54 },
  9: { width: 8.27, height: 11.69 },
  11: { width: 5.83, height: 8.27 },
}

/// The part of the page inside its margins, in points.
export function printablePagePt(setup: EffectivePageSetup): { width: number; height: number } {
  const paper = PAPER_INCHES[setup.paperSize] ?? PAPER_INCHES[9]!
  const { margins } = setup
  const landscape = setup.orientation === 'landscape'
  const width = (landscape ? paper.height : paper.width) - margins.left - margins.right
  const height = (landscape ? paper.width : paper.height) - margins.top - margins.bottom
  return { width: Math.max(width, 1) * 72, height: Math.max(height, 1) * 72 }
}

/// Walks one axis accumulating scaled pt sizes; a boundary lands where the
/// next row/column would overflow the printable size, or at a manual break.
export function computePageBoundaries(
  sizeOf: (index: number) => number,
  count: number,
  printableSizePt: number,
  scale: number,
  manual: readonly number[],
): PageBoundary[] {
  const manualSet = new Set(manual.filter((index) => index > 0 && index < count))
  const boundaries: PageBoundary[] = []
  let used = 0
  for (let index = 0; index < count; index += 1) {
    if (manualSet.has(index)) {
      boundaries.push({ index, manual: true })
      used = 0
    }
    const size = sizeOf(index) * 0.75 * scale
    // a fitted sheet fills its pages exactly: rounding must not start another
    if (used > 0 && used + size > printableSizePt + 0.01) {
      if (!manualSet.has(index)) boundaries.push({ index, manual: false })
      used = 0
    }
    used += size
  }
  return boundaries
}

/// The sheet's manual break set in screen coordinates: the journal's
/// replacement set when present, else the file's breaks shifted through this
/// session's structural ops. null until the sheet finishes indexing (the
/// file set is unknown before that).
export function effectivePageBreaks(
  state: LazyWorkbookState,
  sheetId: string,
): { rowBreaks: number[]; colBreaks: number[] } | null {
  const journal = state.editJournal.pageSetup.get(sheetId)
  const file = state.sheetPageBreaks.get(sheetId)
  const isAdded = state.editJournal.sheets.added.has(sheetId)
  if (journal?.rowBreaks === undefined && journal?.colBreaks === undefined && !file && !isAdded) {
    return null
  }
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const mapped = (axis: 'row' | 'column', ids: readonly number[]): number[] =>
    ids.map((id) => fileToScreen(ops, axis, id)).filter((id): id is number => id !== null && id > 0)
  return {
    rowBreaks: journal?.rowBreaks ?? mapped('row', file?.rowBreaks ?? []),
    colBreaks: journal?.colBreaks ?? mapped('column', file?.colBreaks ?? []),
  }
}

const MAX_PAGE_LABELS = 60
/// Float-DOM layers are not free: cap the walked extent and the number of
/// boundary lines so a million-row sheet cannot freeze the grid — the
/// preview truncates instead (Excel grays that region out too).
const MAX_EXTENT_ROWS = 20_000
const MAX_EXTENT_COLUMNS = 2_000
const MAX_BOUNDARY_LINES = 200

export function installPageBreakPreview(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  pageSetup: EffectivePageSetup,
  breaks: { rowBreaks: readonly number[]; colBreaks: readonly number[] },
  /// File-declared sheet extent in screen space: under lazy streaming
  /// getLastRow/getLastColumn only see the rows already loaded into Univer.
  extent: { rows: number; columns: number },
  idPrefix: string,
): Disposable[] {
  const rows = Math.min(Math.max(worksheet.getLastRow() + 1, extent.rows, 1), MAX_EXTENT_ROWS)
  const columns = Math.min(
    Math.max(worksheet.getLastColumn() + 1, extent.columns, 1),
    MAX_EXTENT_COLUMNS,
  )
  const page = printablePagePt(pageSetup)
  // hidden lines, a filter's too, take no room on paper (print-lines.ts)
  const grid = worksheet.getSheet()
  const heightOf = (row: number) => (grid.getRowVisible(row) ? worksheet.getRowHeight(row) : 0)
  const widthOf = (column: number) =>
    grid.getColVisible(column) ? worksheet.getColumnWidth(column) : 0
  const linesPt = (sizeOf: (index: number) => number, start: number, end: number): number[] => {
    const sizes: number[] = []
    for (let index = start; index <= end; index += 1) sizes.push(sizeOf(index) * 0.75)
    return sizes
  }
  const whole = { startRow: 0, startColumn: 0, endRow: rows - 1, endColumn: columns - 1 }
  const printed = pageSetup.printAreas.length > 0 ? pageSetup.printAreas.map(parseRange) : [whole]
  const scale = pageSetup.fitToPage
    ? fitToPageScale({
        printableWidthPt: page.width,
        printableHeightPt: page.height,
        fitToWidth: pageSetup.fitToWidth,
        fitToHeight: pageSetup.fitToHeight,
        contentWidthPt: Math.max(
          ...printed.map((area) =>
            linesPt(widthOf, area.startColumn, Math.min(area.endColumn, whole.endColumn)).reduce(
              (total, width) => total + width,
              0,
            ),
          ),
        ),
        areas: printed.map((area) => ({
          repeatedHeightPt: 0,
          rowHeightsPt: linesPt(heightOf, area.startRow, Math.min(area.endRow, whole.endRow)),
        })),
      })
    : Math.min(Math.max(pageSetup.scale / 100, MIN_PRINT_SCALE), MAX_PRINT_SCALE)
  // Excel ignores manual page breaks while the sheet is fitted to pages
  const { rowBreaks, colBreaks } = pageSetup.fitToPage ? { rowBreaks: [], colBreaks: [] } : breaks
  const rowBoundaries = computePageBoundaries(heightOf, rows, page.height, scale, rowBreaks).slice(
    0,
    MAX_BOUNDARY_LINES,
  )
  const colBoundaries = computePageBoundaries(widthOf, columns, page.width, scale, colBreaks).slice(
    0,
    MAX_BOUNDARY_LINES,
  )

  const disposables: Disposable[] = []
  const layer = (
    key: string,
    startRow: number,
    startColumn: number,
    rowCount: number,
    columnCount: number,
    render: () => React.JSX.Element,
  ): void => {
    disposables.push(runtime.univerAPI.registerComponent(key, render))
    const floating = worksheet.addFloatDomToRange(
      worksheet.getRange(startRow, startColumn, rowCount, columnCount),
      { componentKey: key, allowTransform: false, eventPassThrough: true },
      {},
      key,
    )
    if (floating) disposables.push(floating)
  }

  layer(`${idPrefix}-outline`, 0, 0, rows, columns, () => (
    <div className="page-break-line page-break-outline" />
  ))
  rowBoundaries.forEach((boundary, index) => {
    layer(`${idPrefix}-row-${index}`, boundary.index, 0, 1, columns, () => (
      <div className={`page-break-line page-break-row${boundary.manual ? ' manual' : ''}`} />
    ))
  })
  colBoundaries.forEach((boundary, index) => {
    layer(`${idPrefix}-col-${index}`, 0, boundary.index, rows, 1, () => (
      <div className={`page-break-line page-break-col${boundary.manual ? ' manual' : ''}`} />
    ))
  })

  // Page watermarks, numbered down-then-over like Excel's default page order.
  const rowEdges = [0, ...rowBoundaries.map((boundary) => boundary.index), rows]
  const colEdges = [0, ...colBoundaries.map((boundary) => boundary.index), columns]
  let pageNumber = 0
  for (
    let colPage = 0;
    colPage < colEdges.length - 1 && pageNumber < MAX_PAGE_LABELS;
    colPage += 1
  ) {
    for (
      let rowPage = 0;
      rowPage < rowEdges.length - 1 && pageNumber < MAX_PAGE_LABELS;
      rowPage += 1
    ) {
      pageNumber += 1
      const label = t('appPageWatermark', { page: pageNumber })
      layer(
        `${idPrefix}-page-${pageNumber}`,
        rowEdges[rowPage] ?? 0,
        colEdges[colPage] ?? 0,
        (rowEdges[rowPage + 1] ?? rows) - (rowEdges[rowPage] ?? 0),
        (colEdges[colPage + 1] ?? columns) - (colEdges[colPage] ?? 0),
        () => <div className="page-break-watermark">{label}</div>,
      )
    }
  }
  return disposables
}
