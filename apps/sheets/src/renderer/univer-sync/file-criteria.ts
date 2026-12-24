// SPDX-License-Identifier: Apache-2.0
// The criteria of a file's filter that the grid has no form for, as a test of a cell
// (docs/spec/editors/spreadsheet.md, Filters).
import { FilterBy, FilterColumn } from '@univerjs/sheets-filter'
import type { IFilterColumn } from '@univerjs/preset-sheets-filter'
import { textFunction } from '@gladoffice/sheets-core/display-text'
import { decodeXmlText } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import { compareText } from '@gladoffice/xlsx-gateway/glad/text-order'

/// `file` is a criterion the grid has no form for, as the file writes it: it stays with its column
/// until another one takes its place. Only criteria of the file have `date1904`.
export type FileFilterColumn = IFilterColumn & { file?: string | undefined; date1904?: boolean }

const TAG = `<(?:\\w+:)?(\\w+)((?:"[^"]*"|'[^']*'|[^>"'/])*)`
const COLUMN = new RegExp(`${TAG}>(.*?)</(?:\\w+:)?filterColumn>`, 'gs')
const DATE_PARTS = ['year', 'month', 'day', 'hour', 'minute', 'second']

/// A number in one notation: `10 000,00` and `10,000.00` are `10000.00`.
const plain = (text: string) =>
  text.replace(/(?<=[1-9]\d{0,2}|\d{3})[\s.,'’](?=\d{3}(?!\d))/g, '').replace(/,(?=\d+\D*$)/, '.')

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
  const known = new Map<number, boolean>()
  const dated = (asks: (date: string) => boolean) => (value: unknown) => {
    if (typeof value !== 'number') return false
    const ask = () => asks(textFunction(value, 'yyyy-mm-dd-hh-mm-ss', date1904))
    return known.get(value) ?? known.set(value, ask()).get(value)!
  }
  if (parts.every((part) => /^(?:filters?|dateGroupItem)$/.test(part.name!))) {
    const [groups, listed] = [new Set<string>(), new Set<string>()]
    for (const { name, val = '', ...group } of parts)
      if (name === 'filter') listed.add(val).add(String(Number(plain(val))))
      else if (name === 'dateGroupItem')
        groups.add(DATE_PARTS.flatMap((part) => group[part]?.padStart(2, '0') ?? []).join('-'))
    const ends = [0, 4, 7, 10, 13, 16, 19]
    const inGroup = dated((date) => ends.some((end) => groups.has(date.slice(0, end))))
    const blank = /^(?:1|true)$/.test(first.blank ?? '')
    return (value) => ((value ?? '') === '' ? blank : listed.has(String(value)) || inGroup(value))
  }
  const [, kind, nth] = /^([MQ])(\d+)$/.exec(type) ?? []
  const months = kind === 'Q' ? 3 : 1
  if (kind) return dated((date) => Math.ceil(Number(date.slice(5, 7)) / months) === Number(nth))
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
    this._filterFn = testOf(file, date1904 === true)
  } else if (filters && date1904 !== undefined) {
    const listed = new Set(filters.filters?.map(plain))
    this._filterFn = (value) => (value ? listed.has(plain(String(value))) : !!filters.blank)
  } else if (conditions[0] && conditions.every(asksOrder)) {
    this._filterFn = (value) =>
      typeof value === 'string' &&
      value !== '' &&
      conditions[customFilters!.and ? 'every' : 'some'](({ operator = '', val }) => {
        const order = compareText(value, String(val))
        return order ? operator[0] === (order < 0 ? 'l' : 'g') : operator.endsWith('Equal')
      })
  }
}
