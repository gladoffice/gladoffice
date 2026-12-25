// SPDX-License-Identifier: Apache-2.0
// The criteria of a file's filter that the grid has no form for, as a test of a cell
// (docs/spec/editors/spreadsheet.md, Filters).
import { FilterBy, FilterColumn } from '@univerjs/sheets-filter'
import type { IFilterColumn } from '@univerjs/preset-sheets-filter'
import { customFiltersMatch, type FilterOperator } from '@gladoffice/sheets-core/filter-conditions'
import { criterionTest, plain } from '@gladoffice/sheets-core/sheet-filters'

/// `file` is a criterion the grid has no form for, as the file writes it: it stays with its column
/// until another one takes its place. Only criteria of the file have `date1904`.
export type FileFilterColumn = IFilterColumn & { file?: string | undefined; date1904?: boolean }

/// Greater than "Apple": Univer lets no text through such a condition.
const asksOrder = ({ operator = '', val }: { operator?: string; val: string | number }) =>
  /^[gl]/.test(operator) && Number.isNaN(Number(val))

type Tested = {
  _criteria?: FileFilterColumn
  _filterBy: FilterBy
  _filterFn: (value: unknown) => boolean
}
const own = FilterColumn.prototype as unknown as { _generateFilterFn(this: Tested): void }
const generate = own._generateFilterFn
own._generateFilterFn = function () {
  generate.call(this)
  const { file, date1904, filters, customFilters } = this._criteria ?? {}
  const conditions: { operator?: string; val: string | number }[] =
    customFilters?.customFilters ?? []
  if (file !== undefined) {
    this._filterBy = FilterBy.CONDITIONS // the value itself, not the text shown
    this._filterFn = criterionTest(file, date1904 === true)
  } else if (filters && date1904 !== undefined) {
    const listed = new Set(filters.filters?.map(plain))
    this._filterFn = (value) => (value ? listed.has(plain(String(value))) : !!filters.blank)
  } else if (conditions[0] && conditions.every(asksOrder)) {
    const customs = {
      and: !!customFilters!.and,
      filters: conditions.map(({ operator, val }) => ({
        operator: operator as FilterOperator,
        val: String(val),
      })),
    }
    this._filterFn = (value) => customFiltersMatch(customs, value as string | number | null)
  }
}
