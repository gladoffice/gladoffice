// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  type Injector,
  type IRange,
  type Worksheet,
  BooleanNumber,
  RANGE_TYPE,
  Rectangle,
} from '@univerjs/core'
import type { IFilterColumn } from '@univerjs/preset-sheets-filter'
import { SheetsFilterService, type CustomFilterOperator } from '@univerjs/sheets-filter'
import { readNumber } from '@gladoffice/platform/region-number'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { columnIndex, columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookRangeResult, WorkbookFilterState } from '../../shared/desktop-api'
import { isSheetRemoved } from '../edit-journal'
import { t } from '../i18n/locale'
import {
  type AdvancedFilterCondition,
  buildCustomFilters,
  type AdvancedFilterColumn,
} from '../dialog-models'
import {
  type UniverRuntime,
  type UniverWorksheet,
  type LazyWorkbookState,
  journalSuppression,
} from '../univer-state'
import { type FileFilterColumn, fileCriteria } from './file-criteria'
import { forEachRowRun } from './row-properties'

const filterModelOf = (injector: Injector, sheet: Worksheet) =>
  injector.has(SheetsFilterService)
    ? injector.get(SheetsFilterService).getFilterModel(sheet.getUnitId(), sheet.getSheetId())
    : null

export function applySheetFilter(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  { autoFilter, autoFilterColumns, autoFilterXml }: WorkbookRangeResult,
): void {
  if (state.appliedFilterSheets.has(sheetId)) return
  const sheet = state.file.sheets.find((candidate) => candidate.id === sheetId)
  // The grid holds one filter per sheet: worksheet autoFilter wins, else that of the
  // first table with a header and its buttons on, without its totals.
  const table = autoFilter
    ? undefined
    : sheet?.tables.find((each) => each.headerRowCount > 0 && each.autoFilterXml)
  const area = autoFilter ?? table?.range
  if (!area) return
  state.appliedFilterSheets.add(sheetId)
  const range: IRange = {
    startRow: area.startRow,
    startColumn: area.startColumn,
    endRow: area.endRow - (table?.totalsRowCount ?? 0),
    endColumn: area.endColumn,
  }
  state.filterOrigins.set(sheetId, {
    origin: autoFilter ? 'worksheet' : 'table',
    range,
  })
  // Installing the file's own filter must not mark the sheet filter-dirty.
  journalSuppression.active = true
  try {
    worksheet
      .getRange(
        range.startRow,
        range.startColumn,
        range.endRow - range.startRow + 1,
        range.endColumn - range.startColumn + 1,
      )
      .createFilter()
    const columns = table
      ? [...(table.filterColumns ?? []), ...fileCriteria(table.autoFilterXml)]
      : [...autoFilterColumns, ...fileCriteria(autoFilterXml)]
    if (columns.length > 0) {
      restoreFilterCriteria(runtime, worksheet, state, sheetId, range, columns)
    }
  } catch {
    // A pre-existing filter is fine.
  } finally {
    journalSuppression.active = false
  }
}

/// Re-attaches the file's saved per-column criteria to the freshly created
/// filter model, through Univer's own no-recalc snapshot path — a recalc
/// here would evaluate criteria against a partially loaded grid. The file's
/// hidden rows inside the data span ARE the cached filter result (the save
/// side wrote them from getFilteredOutRows), so they seed the model's cache
/// and their row-level hidden flags are lifted: the filter owns their
/// visibility again, and a later criteria change can unhide them.
function restoreFilterCriteria(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  range: IRange,
  autoFilterColumns: WorkbookRangeResult['autoFilterColumns'],
): void {
  const unitId = worksheet.getSheet().getUnitId()
  const subUnitId = worksheet.getSheetId()
  const filterModel = filterModelOf(runtime.univer.__getInjector(), worksheet.getSheet())
  if (!filterModel) return
  for (const column of autoFilterColumns) {
    // The wire colId is the OOXML offset; the model keys columns absolutely.
    const col = range.startColumn + column.colId
    if (col > range.endColumn) continue
    const filters: IFilterColumn['filters'] =
      column.file !== undefined || column.values !== undefined || column.blank
        ? {
            ...(column.blank ? { blank: true as const } : {}),
            ...(column.values === undefined ? {} : { filters: [...column.values] }),
          }
        : undefined
    const toCustom = (custom: { val: string | number; operator?: string | undefined }) => ({
      // Versions before 2026-12-24 saved a typed `2,5` as it was. The other conditions compare
      // texts too, so theirs stays as written (spreadsheet-screen.md, Numbers typed in …)
      val: /^(?:greater|less)Than/.test(custom.operator ?? '') ? sizeLimit(custom.val) : custom.val,
      ...(custom.operator === undefined || custom.operator === 'equal'
        ? {}
        : { operator: custom.operator as CustomFilterOperator }),
    })
    let customFilters: IFilterColumn['customFilters']
    if (column.customs) {
      const [first, second] = column.customs.filters
      if (first !== undefined) {
        customFilters = {
          ...(column.customs.and && second !== undefined ? { and: BooleanNumber.TRUE } : {}),
          customFilters:
            second === undefined ? [toCustom(first)] : [toCustom(first), toCustom(second)],
        }
      }
    }
    if (!filters && !customFilters) continue
    const criteria: FileFilterColumn = {
      colId: col,
      file: column.file,
      date1904: state.file.date1904 === true,
      ...(filters === undefined ? {} : { filters }),
      ...(customFilters === undefined ? {} : { customFilters }),
    }
    filterModel.setCriteria(col, criteria, false)
  }
  const claimed = new Set<number>()
  const hidden = state.hiddenFileRows.get(sheetId)
  if (hidden) {
    for (const row of hidden) {
      if (row > range.startRow && row <= range.endRow) claimed.add(row)
    }
  }
  // The public setter seeds the cache and notifies the render controller.
  filterModel.filteredOutRows = claimed
  ;(filterModel as unknown as { _emitHasCriteria?: () => void })._emitHasCriteria?.()
  state.restoredFilterSpans.set(sheetId, { startRow: range.startRow + 1, endRow: range.endRow })
  if (claimed.size > 0) {
    runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-row-visible', {
      unitId,
      subUnitId,
      ranges: rowIndexRanges(worksheet, [...claimed]),
    })
  }
}

/** The plain number a text is in the Region, never a date; one Excel reads itself stays as it is. */
function sizeLimit(val: string | number): string | number {
  if (!Number.isNaN(Number(val))) return val
  return readNumber(`${val}`, false, regionFormats())?.v ?? val
}

/// Whole-row IRanges (RANGE_TYPE.ROW) for a set of row indexes, one per
/// contiguous run.
function rowIndexRanges(worksheet: UniverWorksheet, rows: number[]): IRange[] {
  const ranges: IRange[] = []
  forEachRowRun(rows, (start, count) => {
    ranges.push({
      startRow: start,
      endRow: start + count - 1,
      startColumn: 0,
      endColumn: worksheet.getSheet().getColumnCount() - 1,
      rangeType: RANGE_TYPE.ROW,
    })
  })
  return ranges
}

/// Shared landing path for column filter criteria: the AI op
/// `set_filter_criteria` and the Advanced Filter dialog both come through
/// here, so manual and AI edits hit the same facade command (and journal
/// through the same filter mutations). null clears the column's criteria.
export function applyFilterCriteria(
  worksheet: UniverWorksheet,
  column: string,
  criteria:
    | { readonly values: readonly string[] }
    | {
        readonly customs: {
          readonly and: boolean
          readonly filters: readonly AdvancedFilterCondition[]
        }
      }
    | null,
): void {
  const filter = worksheet.getFilter()
  if (!filter) throw new Error('This sheet has no auto-filter — set_filter first.')
  const filterColumn = columnIndex(column)
  const filterBounds = filter.getRange().getRange()
  if (filterColumn < filterBounds.startColumn || filterColumn > filterBounds.endColumn) {
    throw new Error(`Column ${column} is outside the auto-filter range.`)
  }
  if (criteria === null) {
    filter.removeColumnFilterCriteria(filterColumn)
    return
  }
  const colId = filterColumn - filterBounds.startColumn
  if ('values' in criteria) {
    filter.setColumnFilterCriteria(filterColumn, {
      colId,
      filters: { filters: [...criteria.values] },
    })
    return
  }
  filter.setColumnFilterCriteria(filterColumn, {
    colId,
    customFilters: buildCustomFilters(criteria.customs.and, criteria.customs.filters),
  })
}

/// Column choices for the Advanced Filter dialog: the filter range's header
/// row texts, falling back to the column letter for blank headers.
export function advancedFilterColumnOptions(
  worksheet: UniverWorksheet,
  filter: NonNullable<ReturnType<UniverWorksheet['getFilter']>>,
): AdvancedFilterColumn[] {
  const bounds = filter.getRange().getRange()
  const width = Math.min(bounds.endColumn - bounds.startColumn + 1, 26)
  const headerRow =
    worksheet.getRange(bounds.startRow, bounds.startColumn, 1, width).getValues()[0] ?? []
  return Array.from({ length: width }, (unused, offset) => {
    const header = headerRow[offset]
    return {
      colId: offset,
      label:
        header === null || header === undefined || header === ''
          ? t('appColumnLabel', { col: columnLabel(bounds.startColumn + offset) })
          : String(header),
    }
  })
}

export function collectFilterStates(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState,
): WorkbookFilterState[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return []
  const filterStates: WorkbookFilterState[] = []
  // a filter that went with its header row is no edit, but some rows there are hidden by hand
  const lost = [...state.editJournal.structuralOps].flatMap(([sheetId, ops]) =>
    state.filterOrigins.get(sheetId)?.origin === 'worksheet' &&
    ops.some(({ kind }) => kind === 'remove-rows') &&
    !workbook.getSheetBySheetId(sheetId)?.getFilter()
      ? sheetId
      : [],
  )
  for (const sheetId of new Set([...state.editJournal.filterDirty, ...lost])) {
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const worksheet = workbook.getSheetBySheetId(sheetId)
    if (!worksheet) continue
    const filter = worksheet.getFilter()
    const range = filter?.getRange().getRange()
    const areas = [range, state.filterOrigins.get(sheetId)?.range].filter((area) => !!area)
    if (areas.length === 0) continue
    const visibilityRange = Rectangle.union(...areas)
    // a row hidden by hand is not the filter's to show
    const hidden = new Set(filter?.getFilteredOutRows())
    for (let row = visibilityRange.startRow + 1; row <= visibilityRange.endRow; row += 1)
      if (!worksheet.getSheet().getRowRawVisible(row)) hidden.add(row)
    const rows = { hiddenRows: [...hidden], visibilityRange: toCellArea(visibilityRange) }
    if (!filter || !range) {
      filterStates.push({ sheetId, filter: null, ...rows })
      continue
    }
    const columns: NonNullable<WorkbookFilterState['filter']>['columns'] = []
    for (let column = range.startColumn; column <= range.endColumn; column += 1) {
      const criteria = filter.getColumnFilterCriteria(column) as FileFilterColumn | null
      if (!criteria) continue
      if (criteria.file !== undefined) {
        columns.push({ colId: column - range.startColumn, file: criteria.file })
        continue
      }
      if (criteria.colorFilters) {
        throw new Error(t('appColorFiltersUnsaveable'))
      }
      if (!criteria.filters && !criteria.customFilters) continue
      columns.push({
        colId: column - range.startColumn,
        ...(criteria.filters?.filters ? { values: [...criteria.filters.filters] } : {}),
        ...(criteria.filters?.blank ? { blank: true } : {}),
        ...(criteria.customFilters
          ? {
              customs: {
                ...(criteria.customFilters.and ? { and: true } : {}),
                filters: criteria.customFilters.customFilters.map((custom) => ({
                  val: custom.val,
                  ...(custom.operator ? { operator: custom.operator } : {}),
                })),
              },
            }
          : {}),
      })
    }
    filterStates.push({ sheetId, filter: { range: toCellArea(range), columns }, ...rows })
  }
  return filterStates
}

function toCellArea(range: IRange): WorkbookFilterState['visibilityRange'] {
  return {
    startRow: range.startRow,
    startColumn: range.startColumn,
    endRow: range.endRow,
    endColumn: range.endColumn,
  }
}
