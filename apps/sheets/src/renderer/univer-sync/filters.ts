// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type IRange, BooleanNumber, RANGE_TYPE, Rectangle } from '@univerjs/core'
import type { IFilterColumn } from '@univerjs/preset-sheets-filter'
import type { CustomFilterOperator } from '@univerjs/sheets-filter'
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
import { fileCriteria, tagsIn } from '@gladoffice/sheets-core/sheet-filters'
import { gridIconId } from '@gladoffice/sheets-core/cf-scale-rules'
import './file-criteria'
import type { FileFilterColumn } from './file-criteria'
import { filterModelOf, filtersOn, type HeldFilter, shareRows } from './grid-filters'
import { forEachRowRun } from './row-properties'

export function applySheetFilter(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  { autoFilter, autoFilterColumns, autoFilterXml }: WorkbookRangeResult,
): void {
  if (state.appliedFilterSheets.has(sheetId)) return
  // The grid holds one filter per sheet: the sheet's own wins, else that of the first table.
  const own = autoFilter && {
    range: autoFilter,
    columns: gridCriteria(state, autoFilterColumns, autoFilterXml).map((one) => ({
      ...one,
      colId: one.colId + autoFilter.startColumn,
    })),
  }
  const filter = own ?? filtersOn(runtime, state, sheetId)[0]
  if (!filter) return
  state.appliedFilterSheets.add(sheetId)
  const { startRow, endRow } = filter.range
  const hidden = [...(state.hiddenFileRows.get(sheetId) ?? [])]
  const rows = filter.columns?.length ? hidden.filter((row) => row > startRow && row <= endRow) : []
  putInGrid(runtime, worksheet, state, { ...filter, rows: new Set(rows) })
  if (rows.length)
    runQuietly(runtime, sheetId, 'set-row-visible', { ranges: rowIndexRanges(worksheet, rows) })
  shareRows(runtime, state, sheetId)
}

/// Runs a mutation that is no edit: a file's own filter must not mark the sheet filter-dirty.
export function runQuietly(runtime: UniverRuntime, subUnitId: string, name: string, params = {}) {
  const unitId = runtime.univerAPI.getActiveWorkbook()!.getId()
  const { active } = journalSuppression
  journalSuppression.active = true
  try {
    runtime.univerAPI.syncExecuteCommand(`sheet.mutation.${name}`, { unitId, subUnitId, ...params })
  } finally {
    journalSuppression.active = active
  }
}

/// Makes `filter` the grid's, through Univer's own no-recalc snapshot path — a recalc
/// here would evaluate criteria against a partially loaded grid. Its rows ARE the cached filter
/// result (of a file the save side wrote them), so they seed the model's cache.
export function putInGrid(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  { table, range, columns, rows, origin = range }: HeldFilter,
): void {
  const sheetId = worksheet.getSheetId()
  const kind = table ? 'table' : 'worksheet'
  state.filterOrigins.set(sheetId, { origin: kind, table, range: origin })
  runQuietly(runtime, sheetId, 'set-filter-range', { range: { ...range } })
  const model = filterModelOf(runtime, sheetId)
  if (!model || !columns?.length) return
  for (const one of columns)
    if (one.colId <= range.endColumn) model.setCriteria(one.colId, one, false)
  // The public setter seeds the cache and notifies the render controller.
  model.filteredOutRows = new Set(rows)
  ;(model as unknown as { _emitHasCriteria?: () => void })._emitHasCriteria?.()
  state.restoredFilterSpans.set(sheetId, { startRow: range.startRow + 1, endRow: range.endRow })
}

/** A file's criteria as the grid has them; `colId` still counts from the filter's first column. */
export const gridCriteria = (
  { file: { date1904, dxfStyles } }: LazyWorkbookState,
  columns: WorkbookRangeResult['autoFilterColumns'] = [],
  xml?: string,
): FileFilterColumn[] =>
  [...columns, ...(fileCriteria(xml) as typeof columns)].flatMap((column) => {
    if (column.file !== undefined) {
      const { name, iconSet, iconId, dxfId, cellColor } = tagsIn(column.file)[0]!
      const one: FileFilterColumn = { ...column, filters: {}, date1904: date1904 === true }
      if (name === 'iconFilter' && iconSet && iconId)
        one.icon = { iconType: iconSet, iconId: gridIconId(iconSet, Number(iconId)) }
      const style = name === 'colorFilter' && dxfStyles[Number(dxfId)]
      if (style) {
        const key = cellColor === '0' || cellColor === 'false' ? 'cl' : 'bg'
        one.color = { key, rgb: key === 'cl' ? style.fontColor : style.fillColor }
      }
      return one
    }
    const filters: IFilterColumn['filters'] =
      column.values !== undefined || column.blank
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
    if (!filters && !customFilters) return []
    return {
      colId: column.colId,
      date1904: date1904 === true,
      ...(filters === undefined ? {} : { filters }),
      ...(customFilters === undefined ? {} : { customFilters }),
    }
  })

/** The plain number a text is in the Region, never a date; one Excel reads itself stays as it is. */
function sizeLimit(val: string | number): string | number {
  if (!Number.isNaN(Number(val))) return val
  return readNumber(`${val}`, false, regionFormats())?.v ?? val
}

/// Whole-row IRanges (RANGE_TYPE.ROW) for a set of row indexes, one per
/// contiguous run.
export function rowIndexRanges(worksheet: UniverWorksheet, rows: number[]): IRange[] {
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
    for (const held of filtersOn(runtime!, state, sheetId)) {
      const { table = '', range, origin = range } = held
      const edited = state.editJournal.filtersEdited.has(`${sheetId} ${table}`)
      if (!edited && (table || !lost.includes(sheetId))) continue
      const visibilityRange = Rectangle.union(range, origin)
      const hiddenRows: number[] = []
      for (let row = visibilityRange.startRow + 1; row <= visibilityRange.endRow; row += 1)
        if (!worksheet.getSheet().getRowVisible(row)) hiddenRows.push(row)
      const columns = held.columns?.flatMap((criteria) => savedColumn(criteria, range.startColumn))
      filterStates.push({
        sheetId,
        filter: columns ? { range: toCellArea(range), columns } : null,
        hiddenRows,
        visibilityRange: toCellArea(visibilityRange),
      })
    }
  }
  return filterStates
}

function savedColumn(
  criteria: FileFilterColumn,
  startColumn: number,
): NonNullable<WorkbookFilterState['filter']>['columns'] {
  const colId = criteria.colId - startColumn
  if (criteria.file !== undefined) return [{ colId, file: criteria.file }]
  if (criteria.colorFilters) throw new Error(t('appColorFiltersUnsaveable'))
  if (!criteria.filters && !criteria.customFilters) return []
  return [
    {
      colId,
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
    },
  ]
}

function toCellArea(range: IRange): WorkbookFilterState['visibilityRange'] {
  return {
    startRow: range.startRow,
    startColumn: range.startColumn,
    endRow: range.endRow,
    endColumn: range.endColumn,
  }
}
