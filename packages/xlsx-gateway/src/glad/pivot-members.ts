// SPDX-License-Identifier: Apache-2.0
// Which member of a PivotTable field a cell belongs to, the same when it is made, refreshed and
// saved (docs/spec/editors/spreadsheet-screen.md, A new PivotTable). A member is a value; its
// caption is made only where one is shown.
import type { PivotCacheField, PivotDefinition, PivotSharedItem } from '../gateway/xlsx-pivot'
import { compareText } from './text-order'

type Cell = PivotSharedItem | undefined
type Rows<T> = readonly (readonly T[])[]
/** A member as it is shown, in the number format of its field. */
export type PivotCaption = (value: PivotSharedItem, format: string | undefined) => string

export const plainCaption = (value: Cell): string =>
  typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value ?? '')

export const isDateFormat = (format = ''): boolean =>
  /[ymdhs]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))

/** `dates`: the field's numbers are dates, which Excel's cache keeps to the second. */
export function memberKey(value: Cell, dates = false): string {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'number')
    return `n${dates ? Math.round(value * 86_400) : Number(value.toPrecision(15))}`
  return typeof value === 'boolean' ? `b${value}` : `s${value.toLowerCase()}`
}

export class PivotMembers {
  // a cache can list a blank and an empty text, which only the value itself tells apart
  private readonly exact = new Map<Cell, number>()
  private readonly keyed = new Map<string, number>()
  private count = 0

  constructor(
    items: readonly Cell[],
    private readonly dates = false,
  ) {
    for (const item of items) this.add(item)
  }

  add(item: Cell): void {
    if (!this.exact.has(item)) this.exact.set(item, this.count)
    const key = memberKey(item, this.dates)
    if (!this.keyed.has(key)) this.keyed.set(key, this.count)
    this.count += 1
  }

  indexOf(value: Cell): number | undefined {
    let index = this.exact.get(value)
    if (index !== undefined) return index
    index = this.keyed.get(memberKey(value, this.dates))
    if (index !== undefined) this.exact.set(value, index)
    return index
  }
}

/** The number format of a field's members; a group's are texts. */
export const memberFormat = ({ grouping, numFmt, dates }: PivotCacheField): string | undefined =>
  grouping ? undefined : (numFmt ?? (dates ? 'yyyy-mm-dd' : undefined))
export const hasDates = (field: PivotCacheField): boolean =>
  !field.grouping && (field.dates === true || isDateFormat(field.numFmt))

const tables = new WeakMap<PivotCacheField, PivotMembers>()
export function membersOf(field: PivotCacheField): PivotMembers {
  let members = tables.get(field)
  if (!members) tables.set(field, (members = new PivotMembers(field.sharedItems, hasDates(field))))
  return members
}

/** The caption of an item of a field, as a slicer, a chart or a report filter shows it. */
export function memberCaption(
  { fields, fieldItems }: PivotDefinition,
  field: number,
  member: number,
  caption: PivotCaption = plainCaption,
): string {
  const x = fieldItems[field]?.[member]?.x
  const value = typeof x === 'number' ? fields[field]?.sharedItems[x] : null
  return value === null || value === undefined ? '' : caption(value, memberFormat(fields[field]!))
}

/** The member a person or an op names: a text itself before a number that is shown so. */
export function memberNamed(
  items: readonly PivotSharedItem[],
  name: string,
  caption: (value: PivotSharedItem) => string,
): number {
  const text = (value: PivotSharedItem) => (typeof value === 'string' ? value : undefined)
  for (const said of [text, caption, plainCaption]) {
    const at = items.findIndex((item) => said(item)?.toLowerCase() === name.toLowerCase())
    if (at >= 0) return at
  }
  return -1
}

/** The members of a field of a new PivotTable in Excel's order: numbers, texts, TRUE and FALSE, blank. */
export function memberOrder(values: readonly Cell[], dates = false): PivotSharedItem[] {
  const rank = (value: PivotSharedItem) =>
    value === null ? 3 : ['number', 'string', 'boolean'].indexOf(typeof value)
  const members = new Map<string, PivotSharedItem>()
  for (const value of values) {
    const key = memberKey(value, dates)
    if (!members.has(key)) members.set(key, key === '' ? null : value!)
  }
  return [...members.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (typeof a === 'number' ? a - Number(b) : compareText(plainCaption(a), plainCaption(b))),
  )
}

/** The number format of the first number in a column of a source, whose first row is the header. */
export function sourceFormat(
  rows: Rows<unknown>,
  formats: Rows<unknown>,
  column: number,
): string | undefined {
  const at = rows.findIndex((row, r) => r > 0 && typeof row[column] === 'number')
  const format = String(formats[at]?.[column] ?? '')
  return format === '' || /^general$/i.test(format) ? undefined : format
}

/**
 * The definition with the number formats its source has for the fields without one, and, in a file
 * of ours whose members are captions, with the values that these show.
 */
export function onSource(
  definition: PivotDefinition,
  rows: Rows<Cell>,
  formats: Rows<unknown>,
  caption: PivotCaption,
): PivotDefinition {
  const { rowFields, colFields, pageFields } = definition
  const laidOut = new Set([...rowFields, ...colFields, ...pageFields.map(({ field }) => field)])
  const fields = definition.fields.map((field, at) => {
    if (!laidOut.has(at) || field.grouping) return field
    const numFmt = field.numFmt ?? sourceFormat(rows, formats, at)
    const sharedItems = definition.captionMembers
      ? shownValues(field, rows, formats, at, caption)
      : field.sharedItems
    return { ...field, sharedItems, ...(numFmt === undefined ? {} : { numFmt }) }
  })
  return { ...definition, captionMembers: undefined, fields }
}

function shownValues(
  { name, sharedItems }: PivotCacheField,
  rows: Rows<Cell>,
  formats: Rows<unknown>,
  column: number,
  caption: PivotCaption,
): PivotSharedItem[] {
  const texts = new Set<string>()
  const shown = new Map<string, { value: number | boolean; captions: Set<string> }>()
  rows.forEach((row, r) => {
    const value = row[column]
    if (r === 0 || value === null || value === undefined) return
    if (typeof value === 'string') return void texts.add(value.toLowerCase())
    const key = memberKey(value)
    if (!shown.has(key)) shown.set(key, { value, captions: new Set() })
    const format = String(formats[r]?.[column] ?? '')
    const { captions } = shown.get(key)!
    // the editor saved TRUE as the 1 its grid keeps, the CLI as "true"
    if (typeof value === 'boolean') captions.add(String(value))
    captions.add(caption(Number(value), format).toLowerCase())
  })
  const listed = new Map<string, number[]>()
  sharedItems.forEach((item, at) => {
    if (typeof item !== 'string') return
    const text = item.toLowerCase()
    listed.set(text, [...(listed.get(text) ?? []), at])
  })
  const members = [...sharedItems]
  for (const { value, captions } of shown.values()) {
    let at = [...captions].flatMap((text) => listed.get(text) ?? [])
    if (at.length === 0) at = listed.get(plainCaption(value).toLowerCase()) ?? []
    if (at.length === 0) continue
    const was = sharedItems[at[0]!] as string
    if (at.length > 1 || members[at[0]!] !== was || texts.has(was.toLowerCase()))
      throw new Error(
        `The members of "${name}" were saved as shown texts, and "${was}" is not one value. Make the PivotTable anew.`,
      )
    members[at[0]!] = value
  }
  return members
}
