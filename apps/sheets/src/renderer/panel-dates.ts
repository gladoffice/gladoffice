// SPDX-License-Identifier: Apache-2.0
import {
  IUniverInstanceService,
  UniverInstanceType,
  type Injector,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import { isCalendarDatePattern } from '@gladoffice/sheets-core/number-format'

/** Enough to tell a column of dates; a long one is not read to its end. */
const ROWS_LOOKED_AT = 1000

/** Whether every number of the cells has a date format, or without one the last cell looked at. */
export function holdDates(injector: Injector, ranges: IRange[] | undefined, sheetId?: string) {
  const book = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
  const sheet = sheetId ? book?.getSheetBySheetId(sheetId) : book?.getActiveSheet()
  if (!sheet || !ranges?.[0]) return false
  // whole columns and rows have NaN for their ends
  const [column, first] = [ranges[0].startColumn || 0, ranges[0].startRow || 0]
  const end = ranges[0].endRow
  const last = Math.min(
    Number.isNaN(end) ? Infinity : end,
    first + ROWS_LOOKED_AT - 1,
    sheet.getRowCount() - 1,
  )
  const isDate = (row: number) =>
    isCalendarDatePattern(sheet.getComposedCellStyle(row, column)?.n?.pattern ?? '')
  let found = false
  for (let row = first; row <= last; row++) {
    if (typeof sheet.getCellRaw(row, column)?.v !== 'number') continue
    if (!isDate(row)) return false
    found = true
  }
  return found || isDate(last)
}
