// SPDX-License-Identifier: Apache-2.0
// The members of a PivotTable field as its cache holds them
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
import { escapeAttribute } from '@gladoffice/ooxml-repair/opc'
import { DAYS_TO_1904 } from '../domain/pivot-grouping'
import { encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import type { PivotSharedItem } from '../gateway/xlsx-pivot'
import { CELL_TEXT_MAX, cutText, longTextAttribute } from './excel-limits'

const DAY = 86_400
const EPOCH = Date.UTC(1899, 11, 30)
const LAST_DAY = 2_958_466

/** A serial number as `<d>` has it, to the second; undefined for one that is no day of Excel's
 *  calendar, nor for its 29 February 1900. */
export function cacheDate(serial: number, date1904: boolean): string | undefined {
  const days = date1904 ? serial + DAYS_TO_1904 : serial
  if (!(serial >= 0 && days < LAST_DAY) || (days >= 60 && days < 61)) return undefined
  // Excel's days before March 1900 are one behind, as it counts a 29 February
  const seconds = Math.round((days >= 1 && days < 60 ? days + 1 : days) * DAY)
  return new Date(EPOCH + seconds * 1000).toISOString().slice(0, 19)
}

export function cacheDateSerial(text: string, date1904: boolean): number | undefined {
  const at = Date.parse(`${text.slice(0, 10)}T${text.slice(11, 19) || '00:00:00'}Z`)
  if (Number.isNaN(at)) return undefined
  const seconds = Math.round((at - EPOCH) / 1000)
  const behind = seconds >= 2 * DAY && seconds < 61 * DAY ? 1 : 0
  return (seconds - (date1904 ? DAYS_TO_1904 : behind) * DAY) / DAY
}

/** Excel has the day after for a last date without a time. */
const lastDate = (serial: number, date1904: boolean) =>
  (Number.isInteger(serial) ? cacheDate(serial + 1, date1904) : undefined) ??
  cacheDate(serial, date1904)

const numbersOf = (items: readonly PivotSharedItem[]) =>
  items.filter((item) => typeof item === 'number')

/** Whether a field with these members is written with `<d>`: all its numbers or none. */
export const writesDates = (
  items: readonly PivotSharedItem[],
  dates: boolean,
  date1904: boolean,
): boolean => dates && numbersOf(items).every((item) => cacheDate(item, date1904) !== undefined)

export interface CacheItemKind {
  readonly dates: boolean
  readonly date1904: boolean
}

export function cacheItem(
  item: PivotSharedItem,
  { dates, date1904 }: CacheItemKind,
  name = (local: string) => local,
): string {
  if (item === null) return `<${name('m')}/>`
  if (typeof item === 'number')
    return dates
      ? `<${name('d')} v="${cacheDate(item, date1904)}"/>`
      : `<${name('n')} v="${item}"/>`
  if (typeof item === 'boolean') return `<${name('b')} v="${item ? 1 : 0}"/>`
  return `<${name('s')} v="${escapeAttribute(encodeXlsxEscapes(cutText(item, CELL_TEXT_MAX)))}"/>`
}

/** The attributes that say of which kinds the items are; Excel finds a file damaged in which they
 *  do not. */
export function kindAttributes(
  items: readonly PivotSharedItem[],
  { dates, date1904 }: CacheItemKind,
): Record<string, string | undefined> {
  const numbers = numbersOf(items)
  const texts = items.filter((item) => typeof item === 'string')
  const blank = items.includes(null)
  const plain = numbers.length + (blank ? 1 : 0) < items.length
  const kinds = new Set(items.filter((item) => item !== null).map((item) => typeof item)).size
  const [asDates, asNumbers] = [dates && numbers.length > 0, !dates && numbers.length > 0]
  const flag = (on: boolean) => (on ? '1' : undefined)
  const bound = (of: (a: number, b: number) => number) => numbers.reduce((a, b) => of(a, b))
  return {
    containsSemiMixedTypes: plain || blank ? undefined : '0',
    containsNonDate: !plain && !asNumbers ? '0' : undefined,
    containsDate: flag(asDates),
    containsString: plain ? undefined : '0',
    containsBlank: flag(blank),
    containsMixedTypes: flag(kinds > 1),
    containsNumber: flag(asNumbers),
    containsInteger: flag(asNumbers && numbers.every(Number.isInteger)),
    minValue: asNumbers ? String(bound(Math.min)) : undefined,
    maxValue: asNumbers ? String(bound(Math.max)) : undefined,
    minDate: asDates ? cacheDate(bound(Math.min), date1904) : undefined,
    maxDate: asDates ? lastDate(bound(Math.max), date1904) : undefined,
    count: String(items.length),
    longText: flag(longTextAttribute(texts) !== ''),
  }
}

const sharedItemsTag = (attributes: Record<string, string | undefined>) =>
  `<sharedItems${Object.entries(attributes)
    .flatMap(([name, value]) => (value === undefined ? [] : [` ${name}="${value}"`]))
    .join('')}`

/** Of a field whose values are in the records alone: Excel's caches say there too of which kinds. */
export const unlistedItemsXml = (values: readonly PivotSharedItem[]): string =>
  values.length === 0
    ? '<sharedItems/>'
    : `${sharedItemsTag({ ...kindAttributes([...new Set(values)], { dates: false, date1904: false }), count: undefined })}/>`

export function sharedItemsXml(
  items: readonly PivotSharedItem[],
  dates: boolean,
  date1904: boolean,
): string {
  if (items.length === 0) return '<sharedItems/>'
  const kind = { dates: writesDates(items, dates, date1904), date1904 }
  return `${sharedItemsTag(kindAttributes(items, kind))}>${items.map((item) => cacheItem(item, kind)).join('')}</sharedItems>`
}
