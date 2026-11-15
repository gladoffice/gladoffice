// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  type IRange,
  BooleanNumber,
  HorizontalAlign,
  VerticalAlign,
  type IStyleData,
  RANGE_TYPE,
} from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import type { WorkbookRangeResult, WorkbookCellStyle } from '../../shared/desktop-api'
import { escapeCssLeadingDigit } from '../edit-journal'
import {
  type LazyWorkbookState,
  lazySheetMeta,
  type UniverRuntime,
  type UniverWorksheet,
  journalSuppression,
  loadAutoHeightSuppression,
} from '../univer-state'
import { noteFormulaStreamChunk } from '../formula-stream-hold'
import { resolveDefaultRowHeightPt } from './load'
import { toUniverStyle } from './style-map'

/// One text line at the sheet's default font — the smallest height an Excel
/// auto-fit can produce; stored heights below it are deliberate spacers.
/// Rounded to px like row heights are, so a row at exactly the default
/// compares equal.
function defaultRowHeightPx(state: LazyWorkbookState, sheetId: string): number {
  const sheet = lazySheetMeta(state, sheetId)
  const points = sheet ? resolveDefaultRowHeightPt(state.file, sheet) : 15
  return Math.round((points * 96) / 72)
}

/// Union of IStyleData keys the sheet's row/column default styles define.
/// Univer composes row/col styles into every cell per-property, but an OOXML
/// cell xf is complete — Excel never lets a row/column default show through a
/// cell that has its own xf — so styled cells override these keys explicitly.
export function sheetRowColStyleKeys(state: LazyWorkbookState, sheetId: string): Set<string> {
  let keys = state.rowColStyleKeys.get(sheetId)
  if (!keys) {
    keys = new Set()
    const sheet = lazySheetMeta(state, sheetId)
    for (const columnWidth of sheet?.columnWidths ?? []) {
      if (columnWidth.styleIndex === undefined) continue
      const style = state.file.styles[columnWidth.styleIndex]
      if (style) for (const key of Object.keys(toUniverStyle(style))) keys.add(key)
    }
    state.rowColStyleKeys.set(sheetId, keys)
  }
  return keys
}

/// Hidden-row knowledge for visible-order consumers: the set alone is not
/// enough — a row absent from it is only proven visible up to coveredThrough.
export interface HiddenRowsInfo {
  readonly rows: ReadonlySet<number>
  readonly coveredThrough: number
}

export function hiddenRowsInfo(
  state: LazyWorkbookState,
  sheetId: string,
): HiddenRowsInfo | undefined {
  const rows = state.hiddenFileRows.get(sheetId)
  if (!rows?.size) return undefined
  return { rows, coveredThrough: state.hiddenRowsCoveredThrough.get(sheetId) ?? -1 }
}

/// Must run before the range patch that covers these rows: filtered-table
/// stripe ranking needs the hidden set at banding time, but applyRowProperties
/// only lands after the patch. `range` is the row span this read covered —
/// coverage extends contiguously from row 0 (a batch with no row properties
/// still proves its rows visible; a gap-jumping read must not).
export function recordHiddenFileRows(
  state: LazyWorkbookState,
  sheetId: string,
  rows: WorkbookRangeResult['rows'],
  range: IRange,
): void {
  let hiddenSet = state.hiddenFileRows.get(sheetId)
  for (const row of rows) {
    if (!row.hidden) continue
    if (!hiddenSet) {
      hiddenSet = new Set()
      state.hiddenFileRows.set(sheetId, hiddenSet)
    }
    hiddenSet.add(row.row)
  }
  const covered = state.hiddenRowsCoveredThrough.get(sheetId) ?? -1
  if (range.startRow <= covered + 1 && range.endRow > covered) {
    state.hiddenRowsCoveredThrough.set(sheetId, range.endRow)
  }
}

/// Must run before the range patch that covers these rows: the patch bakes
/// the overrides into cell styles at apply time.
export function recordRowStyleKeys(
  state: LazyWorkbookState,
  sheetId: string,
  rows: WorkbookRangeResult['rows'],
): void {
  for (const row of rows) {
    if (row.styleIndex === undefined) continue
    const style = state.file.styles[row.styleIndex]
    if (!style) continue
    const keys = sheetRowColStyleKeys(state, sheetId)
    for (const key of Object.keys(toUniverStyle(style))) keys.add(key)
  }
}

/// Concrete "absent property" values per bleed key. Explicit nulls would be
/// the natural block, but Univer's set-range-values merge strips them
/// (Tools.removeNull), so the override must be a real value that renders
/// exactly like the missing property. pd/bd have no such value and their
/// (rare) bleed is left alone. Document data: hardcoded colors stay
/// theme-independent by design.
function bleedOverrideValue(key: string, normal: WorkbookCellStyle | undefined): unknown {
  switch (key) {
    case 'cl':
      return { rgb: '#000000' } // automatic font color
    case 'bg':
      return { rgb: '#FFFFFF' } // fillId 0 on the white page surface
    case 'ul':
    case 'st':
      return { s: BooleanNumber.FALSE }
    case 'ht':
      return HorizontalAlign.UNSPECIFIED
    case 'vt':
      return VerticalAlign.UNSPECIFIED
    case 'tr':
      return { a: 0 }
    case 'n':
      return { pattern: 'General' }
    case 'ff':
      return normal?.fontFamily === undefined ? 'Calibri' : escapeCssLeadingDigit(normal.fontFamily)
    case 'fs':
      return normal?.fontSize ?? 11
    default:
      return undefined
  }
}

/// Explicit stand-ins for every bleed key the cell xf leaves unset — an OOXML
/// cell xf is complete, so a row/column default must never show through it.
export function withRowColOverrides(
  style: IStyleData,
  bleedKeys: ReadonlySet<string> | undefined,
  normal: WorkbookCellStyle | undefined,
): IStyleData {
  if (bleedKeys?.size) {
    const record = style as Record<string, unknown>
    for (const key of bleedKeys) {
      if (record[key] !== undefined) continue
      const override = bleedOverrideValue(key, normal)
      if (override !== undefined) record[key] = override
    }
  }
  return style
}

export function applyRowProperties(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  rows: WorkbookRangeResult['rows'],
): void {
  if (rows.length === 0) return
  noteFormulaStreamChunk()
  recordRowStyleKeys(state, sheetId, rows)
  let applied = state.appliedRowKeys.get(sheetId)
  if (!applied) {
    applied = new Set()
    state.appliedRowKeys.set(sheetId, applied)
  }
  journalSuppression.active = true
  loadAutoHeightSuppression.active = true
  try {
    // Each of these commands runs the full Univer command pipeline. Exports
    // that stamp ht/customHeight on every row (common in ERP/BI files) would
    // otherwise cost one synchronous command per row — tens of thousands per
    // streamed chunk — so collect the rows and flush contiguous runs as
    // single ranged commands instead.
    const heights: { row: number; px: number }[] = []
    const autoRows: number[] = []
    const hiddenRows: number[] = []
    // hidden="1" rows inside a restored filter's data span belong to the
    // filter model, not the row model (see restoreFilterCriteria).
    const claimedFilterRows: number[] = []
    for (const row of rows) {
      if (row.outlineLevel !== undefined || row.collapsed) {
        const rowsOutline = sheetOutline(state, sheetId).rows
        // Session group edits own the entry; file reads only seed it.
        if (!rowsOutline.has(row.row)) {
          rowsOutline.set(row.row, {
            level: row.outlineLevel ?? 0,
            collapsed: row.collapsed ?? false,
          })
        }
      }
      const key = `${row.row}:${row.height ?? ''}:${row.customHeight ?? false}:${row.hidden}:${row.styleIndex ?? ''}`
      if (applied.has(key)) continue
      applied.add(key)
      if (row.styleIndex !== undefined) {
        // <row s= customFormat>: the default style for cells in the row that
        // carry none of their own. Model-level write; the patch that follows
        // each chunk repaints the range.
        const style = state.file.styles[row.styleIndex]
        if (style) worksheet.getSheet().setRowStyle(row.row, toUniverStyle(style))
      }
      if (row.height !== undefined) {
        const px = Math.round((row.height * 96) / 72)
        // Paint the stored ht first; the open-time wrap measure
        // (wrapAutoFitRows) re-fits auto-mode wrap rows afterwards, matching
        // Excel's own open-time re-measure of cached heights.
        heights.push({ row: row.row, px })
        if (!row.customHeight && px >= defaultRowHeightPx(state, sheetId)) {
          // Without customHeight the row is still in Excel's auto mode: a
          // later USER edit in the row must re-fit it. setRowHeightsForced
          // locked ia=0; flip it back — the suppression flag raised above
          // keeps the command from measuring (and ballooning) the row now.
          // Sub-default heights stay locked: they are deliberate spacer rows
          // an auto-fit would balloon to a full text line.
          autoRows.push(row.row)
        }
      }
      if (row.hidden) {
        const span = state.restoredFilterSpans.get(sheetId)
        if (span && row.row >= span.startRow && row.row <= span.endRow) {
          claimedFilterRows.push(row.row)
        } else {
          hiddenRows.push(row.row)
        }
      }
    }
    if (hiddenRows.length > 0) {
      let hiddenSet = state.hiddenFileRows.get(sheetId)
      if (!hiddenSet) {
        hiddenSet = new Set()
        state.hiddenFileRows.set(sheetId, hiddenSet)
      }
      for (const row of hiddenRows) hiddenSet.add(row)
    }
    heights.sort((a, b) => a.row - b.row)
    let run: { start: number; count: number; px: number } | null = null
    for (const h of heights) {
      if (run && h.row === run.start + run.count && h.px === run.px) {
        run.count += 1
      } else {
        if (run) worksheet.setRowHeightsForced(run.start, run.count, run.px)
        run = { start: h.row, count: 1, px: h.px }
      }
    }
    if (run) worksheet.setRowHeightsForced(run.start, run.count, run.px)
    // One command per contiguous run still rebuilt the skeleton (and the
    // header unhide arrows for every hidden run so far) each time: a filtered
    // sheet with 1,257 hidden runs spent 16 s in that quadratic churn. Send
    // every run in a single command / mutation instead.
    const unitId = worksheet.getSheet().getUnitId()
    const subUnitId = worksheet.getSheetId()
    const rowRanges = (list: number[]) => {
      const ranges: IRange[] = []
      forEachRowRun(list, (start, count) => {
        ranges.push({
          startRow: start,
          endRow: start + count - 1,
          startColumn: 0,
          endColumn: worksheet.getSheet().getColumnCount() - 1,
        })
      })
      return ranges
    }
    if (autoRows.length > 0) {
      runtime.univerAPI.syncExecuteCommand('sheet.command.set-row-is-auto-height', {
        unitId,
        subUnitId,
        ranges: rowRanges(autoRows),
      })
    }
    if (hiddenRows.length > 0) {
      // The command variant also rewrites the selection to the hidden ranges;
      // a file load must not move the selection, so apply the mutation.
      runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-row-hidden', {
        unitId,
        subUnitId,
        ranges: rowRanges(hiddenRows).map((range) => ({ ...range, rangeType: RANGE_TYPE.ROW })),
      })
    }
    if (claimedFilterRows.length > 0) {
      const filterModel = runtime.univer
        .__getInjector()
        .get(SheetsFilterService)
        .getFilterModel(unitId, subUnitId)
      if (filterModel) {
        const merged = new Set(filterModel.filteredOutRows)
        for (const row of claimedFilterRows) merged.add(row)
        filterModel.filteredOutRows = merged
      } else {
        // The filter is gone (removed since the restore) — plain hides again.
        runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-row-hidden', {
          unitId,
          subUnitId,
          ranges: rowRanges(claimedFilterRows).map((range) => ({
            ...range,
            rangeType: RANGE_TYPE.ROW,
          })),
        })
      }
    }
  } finally {
    journalSuppression.active = false
    loadAutoHeightSuppression.active = false
  }
}

export function forEachRowRun(rows: number[], apply: (start: number, count: number) => void): void {
  rows.sort((a, b) => a - b)
  let start = -1
  let count = 0
  for (const row of rows) {
    if (count > 0 && row === start + count) {
      count += 1
    } else {
      if (count > 0) apply(start, count)
      start = row
      count = 1
    }
  }
  if (count > 0) apply(start, count)
}

export function sheetOutline(
  state: LazyWorkbookState,
  sheetId: string,
): NonNullable<ReturnType<LazyWorkbookState['outline']['get']>> {
  let outline = state.outline.get(sheetId)
  if (!outline) {
    outline = { rows: new Map(), cols: new Map() }
    state.outline.set(sheetId, outline)
  }
  return outline
}
