// SPDX-License-Identifier: Apache-2.0
// The criteria of a file's filter that the grid has no form for, as a test of a cell
// (docs/spec/editors/spreadsheet.md, Filters).
import { FilterBy, FilterColumn } from '@univerjs/sheets-filter'
import type { IFilterColumn } from '@univerjs/preset-sheets-filter'
import { textFunction } from '@gladoffice/sheets-core/display-text'
import { decodeXmlText } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'

/// `file` is the criterion as the file writes it: it stays with its column, through Undo and moved
/// columns too, until another one takes its place.
export type FileFilterColumn = IFilterColumn & { file?: string; date1904?: boolean }

const TAG = `<(?:\\w+:)?(\\w+)((?:"[^"]*"|'[^']*'|[^>"'/])*)`
const COLUMN = new RegExp(`${TAG}>(.*?)</(?:\\w+:)?filterColumn>`, 'gs')
const DATE_PARTS = ['year', 'month', 'day', 'hour', 'minute', 'second']

const tagsIn = (xml: string): Record<string, string>[] =>
  Array.from(xml.matchAll(new RegExp(TAG, 'g')), ([, name = '', text = '']) => ({
    ...Object.fromEntries(
      Array.from(text.matchAll(/(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), ([, key, a, b]) => [
        key,
        decodeXmlText(a ?? b ?? ''),
      ]),
    ),
    name,
  }))

/// The columns of an `<autoFilter>` with a criterion the reader gives no other form.
export const fileCriteria = (autoFilterXml = '') =>
  Array.from(autoFilterXml.matchAll(COLUMN), ([column, , , file = '']) => ({
    colId: Number(tagsIn(column)[0]!.colId),
    file,
  })).filter(({ file }) =>
    tagsIn(file).some(({ name }) => !/^(?:filters?|customFilters?)$/.test(name!)),
  )

/// The test of a cell's value; a criterion without one (colour, icon, unknown) lets it through.
function testOf(file: string, date1904: boolean): (value: unknown) => boolean {
  const parts = tagsIn(file)
  const { name, type = '', ...first } = parts[0]!
  const dateOf = (value: unknown) =>
    typeof value === 'number'
      ? textFunction(value, 'yyyy-mm-dd-hh-mm-ss', date1904).split('-').map(Number)
      : []
  if (parts.every((part) => /^(?:filters?|dateGroupItem)$/.test(part.name!)))
    return (value) => {
      if ((value ?? '') === '') return /^(?:1|true)$/.test(first.blank ?? '')
      const date = dateOf(value)
      return parts.some(({ name, val, ...group }) =>
        name === 'filter'
          ? val === value || (typeof value === 'number' && Number(val) === value)
          : name === 'dateGroupItem' &&
            DATE_PARTS.every((part, n) => !group[part] || Number(group[part]) === date[n]),
      )
    }
  const [, kind, nth] = /^([MQ])(\d+)$/.exec(type) ?? []
  if (kind) return (value) => Math.ceil(dateOf(value)[1]! / (kind === 'M' ? 1 : 3)) === Number(nth)
  // the result the file holds: a changed cell or another column does not count it again
  const limit = Number(name === 'top10' ? first.filterVal : first.val)
  const hides = (value: number) => {
    if (name === 'top10')
      return /^(?:0|false)$/.test(first.top ?? '') ? value > limit : value < limit
    if (type === 'aboveAverage') return value <= limit
    if (type === 'belowAverage') return value >= limit
    return value < limit || value >= Number(first.maxVal)
  }
  return (value) => Number.isNaN(limit) || (typeof value === 'number' && !hides(value))
}

type Tested = {
  _criteria?: FileFilterColumn
  _filterBy: FilterBy
  _filterFn: (value: unknown) => boolean
}
const own = FilterColumn.prototype as unknown as { _generateFilterFn(this: Tested): void }
const generate = own._generateFilterFn
own._generateFilterFn = function () {
  generate.call(this)
  const { file, date1904 = false } = this._criteria ?? {}
  if (file === undefined) return
  this._filterBy = FilterBy.CONDITIONS // the value itself, not the text shown
  this._filterFn = testOf(file, date1904)
}
