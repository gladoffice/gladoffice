// SPDX-License-Identifier: Apache-2.0
// The filters of a sheet, its own and its tables' (docs/spec/editors/spreadsheet-screen.md, The
// filters of a sheet and its tables): which one an op means, and what a file's criterion says of a cell.
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { columnIndex } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { decodeXmlText } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import { customFiltersMatch, type FilterOperator } from './filter-conditions'
import { formatCellValue } from './number-format'

/// `table` is its table's name; the sheet's own filter has none.
export interface SheetFilter {
  readonly table?: string | undefined
  readonly range: RangeBounds
}

/** The filter an op means; throws what to do where there is none, or more than one. */
export function filterFor<F extends SheetFilter>(
  filters: readonly F[],
  { tableName, column }: { tableName?: string | undefined; column?: string | undefined },
): F {
  const at = column === undefined ? undefined : columnIndex(column)
  const holds = ({ range }: F) =>
    at === undefined || (at >= range.startColumn && at <= range.endColumn)
  const named = filters.filter(
    ({ table }) => !tableName || table?.toLowerCase() === tableName.toLowerCase(),
  )
  const fit = named.filter(holds)
  const one = fit.find(({ table }) => table === undefined) ?? fit[0]
  if (one && (fit.length === 1 || one.table === undefined)) return one
  const tables = (fit.length ? fit : filters).flatMap(({ table }) => (table ? `"${table}"` : []))
  if (one)
    throw new Error(`several tables have a filter there; give tableName: ${tables.join(', ')}`)
  if (named.length) throw new Error(`column ${column} is outside the filter range`)
  throw new Error(
    tableName
      ? `no table "${tableName}" with a filter on this sheet${tables.length ? `; there is ${tables.join(', ')}` : ''}`
      : 'the sheet has no filter; run setFilter first',
  )
}

const TAG = `<(?:\\w+:)?(\\w+)((?:"[^"]*"|'[^']*'|[^>"'/])*)`
const COLUMN = new RegExp(`${TAG}>(.*?)</(?:\\w+:)?filterColumn>`, 'gs')
const DATE_PARTS = ['year', 'month', 'day', 'hour', 'minute', 'second']

/// A number in one notation: `10 000,00` and `10,000.00` are `10000.00`.
export const plain = (text: string) =>
  text.replace(/(?<=[1-9]\d{0,2}|\d{3})[\s.,'’](?=\d{3}(?!\d))/g, '').replace(/,(?=\d+\D*$)/, '.')

export const tagsIn = (xml: string): Record<string, string>[] =>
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
export function criterionTest(file: string, date1904: boolean): (value: unknown) => boolean {
  const parts = tagsIn(file)
  const { name, type = '', ...first } = parts[0]!
  const known = new Map<number, boolean>()
  const dated = (asks: (date: string) => boolean) => (value: unknown) => {
    if (typeof value !== 'number') return false
    const ask = () => asks(formatCellValue('yyyy-mm-dd-hh-mm-ss', value, { date1904 }))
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
  if (name === 'customFilters') {
    const filters = parts.slice(1).map(({ operator = 'equal', val = '' }) => ({
      operator: operator as FilterOperator,
      val,
    }))
    const customs = { and: /^(?:1|true)$/.test(first.and ?? ''), filters }
    return (value) => customFiltersMatch(customs, value as string | number | boolean | null)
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
