// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Tools } from '@univerjs/core'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { DataToolsContext } from './data-tools-actions'
import { buildCustomFilters, type AdvancedFilterCriteria } from './dialog-models'
import { t } from './i18n/locale'
import { plainNumber } from './text-to-columns'
import { applyFilterCriteria } from './univer-sync'

/// The Advanced Filter dialog's OK: lands through the same
/// applyFilterCriteria path as the AI op set_filter_criteria. A value is read as one typed in a
/// cell, but an equality with a text of the column is one: a code 1-2 is no date there.
export function handleApplyAdvancedFilter(
  ctx: DataToolsContext,
  criteria: AdvancedFilterCriteria,
): string | null {
  const worksheet = ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const filter = worksheet?.getFilter()
  if (!worksheet || !filter) return t('appAdvFilterGone')
  const { startRow, endRow, startColumn } = filter.getRange().getRange()
  const column = startColumn + criteria.colId
  const isText = (operator: string, text: string) => {
    if (operator !== 'equal' && operator !== 'notEqual') return false
    for (let row = startRow + 1; row <= endRow; row++)
      if (worksheet.getSheet().getCellRaw(row, column)?.v === text) return true
    return false
  }
  try {
    const date1904 = ctx.lazyWorkbookRef.current?.file?.date1904 === true
    const filters = criteria.filters.map(({ operator, val }) => ({
      operator,
      val: isText(operator, val) ? val : plainNumber(val, date1904),
    }))
    applyFilterCriteria(worksheet, columnLabel(column), {
      customs: { and: criteria.and, filters },
    })
    // a command gate cancels without a throw
    const applied = filter.getColumnFilterCriteria(column)?.customFilters
    if (!Tools.diffValue(applied, buildCustomFilters(criteria.and, filters)))
      return t(
        ctx.lazyWorkbookRef.current?.flags.preloadRunning
          ? 'appFullLoadRunning'
          : 'appAdvFilterFailed',
      )
  } catch (error: unknown) {
    return error instanceof Error ? error.message : t('appAdvFilterFailed')
  }
  ctx.setMessage(t('appAdvFilterApplied'))
  return null
}
