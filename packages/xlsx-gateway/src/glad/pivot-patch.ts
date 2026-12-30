// SPDX-License-Identifier: Apache-2.0
// What a refresh or a slicer changed in a PivotTable, written into the parts the file has for it
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable). Those of Excel hold much that our
// model does not, so nothing else in them is touched.
import {
  escapeAttribute,
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'
import { encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import {
  parsePivotDefinition,
  type PivotLayoutLine,
  type PivotSharedItem,
} from '../gateway/xlsx-pivot'
import { CELL_TEXT_MAX, cutText, longTextAttribute } from './excel-limits'
import type { PivotRefreshLayout } from './pivot-definition'

type Edit = { start: number; end: number; text: string }

const find = (xml: string, path: string) =>
  xmlElements(xml, SPREADSHEETML_NAMESPACES, path.split('/'))
const inside = (outer: XmlElementSpan) => (span: XmlElementSpan) =>
  span.start >= outer.contentStart && span.end <= outer.contentEnd
const nameIn = (span: XmlElementSpan, local: string) =>
  span.prefix ? `${span.prefix}:${local}` : local

function sharedItem(item: PivotSharedItem, name: (local: string) => string): string {
  if (item === null) return `<${name('m')}/>`
  if (typeof item === 'number') return `<${name('n')} v="${item}"/>`
  if (typeof item === 'boolean') return `<${name('b')} v="${item ? 1 : 0}"/>`
  return `<${name('s')} v="${escapeAttribute(encodeXlsxEscapes(cutText(item, CELL_TEXT_MAX)))}"/>`
}

/** The attributes that say of which kinds the items are; Excel finds a file damaged in which they
 *  do not. */
function kindAttributes(items: readonly PivotSharedItem[]): Record<string, string | undefined> {
  const numbers = items.filter((item) => typeof item === 'number')
  const texts = items.filter((item) => typeof item === 'string')
  const blank = items.includes(null)
  const plain = numbers.length + (blank ? 1 : 0) < items.length
  const flag = (on: boolean) => (on ? '1' : undefined)
  const bound = (of: (a: number, b: number) => number) =>
    numbers.length > 0 ? String(numbers.reduce((a, b) => of(a, b))) : undefined
  return {
    containsSemiMixedTypes: plain || blank ? undefined : '0',
    containsNonDate: undefined,
    containsString: plain ? undefined : '0',
    containsBlank: flag(blank),
    containsMixedTypes: flag(plain && numbers.length > 0),
    containsNumber: flag(numbers.length > 0),
    containsInteger: flag(numbers.length > 0 && numbers.every(Number.isInteger)),
    minValue: bound(Math.min),
    maxValue: bound(Math.max),
    count: String(items.length),
    longText: flag(longTextAttribute(texts) !== ''),
  }
}

/** The lines as Excel writes them: `r` counts the leading levels kept from the line before. */
function axisItems(
  lines: readonly PivotLayoutLine[],
  name: (local: string) => string,
): string | null {
  let before: readonly (number | null)[] = []
  let dataField = 0
  let out = ''
  for (const line of lines) {
    const members = line.t === 'grand' ? [0] : line.members.slice(0, line.depth)
    if (members.includes(null)) return null
    let repeat = 0
    if (line.t !== 'grand')
      while (repeat < members.length - 1 && before[repeat] === members[repeat]) repeat += 1
    // the reader keeps the last one said, so a return to the first is said too
    const field = line.dataField === dataField ? '' : ` i="${line.dataField}"`
    dataField = line.dataField
    const attributes =
      (line.t === 'data' ? '' : ` t="${line.t}"`) + (repeat ? ` r="${repeat}"` : '') + field
    const xs = members.slice(repeat).map((x) => `<${name('x')}${x ? ` v="${x}"` : ''}/>`)
    out += `<${name('i')}${attributes}>${xs.join('')}</${name('i')}>`
    before = members
  }
  return out
}

/** The two parts with `layout`, or null when they have no place for it: the caller then writes the
 *  area alone, and Excel makes the rest when it opens the file. */
export function patchPivotParts(
  tableXml: string,
  cacheXml: string,
  layout: PivotRefreshLayout,
): { table: string; cache: string } | null {
  const file = parsePivotDefinition(tableXml, cacheXml)
  const cacheFields = find(cacheXml, 'pivotCacheDefinition/cacheFields/cacheField')
  const shared = find(cacheXml, 'pivotCacheDefinition/cacheFields/cacheField/sharedItems')
  const pivotFields = find(tableXml, 'pivotTableDefinition/pivotFields/pivotField')
  const lists = find(tableXml, 'pivotTableDefinition/pivotFields/pivotField/items')
  const allItems = find(tableXml, 'pivotTableDefinition/pivotFields/pivotField/items/item')
  const pageFields = find(tableXml, 'pivotTableDefinition/pageFields/pageField')
  const table: Edit[] = []
  const cache: Edit[] = []
  const retag = (xml: string, to: Edit[], span: XmlElementSpan, set: object) => {
    const end = span.selfClosing ? span.end : span.contentStart
    const tag = xml.slice(span.start, end)
    const text = Object.entries(set).reduce((t, [name, value]) => setAttribute(t, name, value), tag)
    if (text !== tag) to.push({ start: span.start, end, text })
  }

  for (const { field, items, shown, item } of layout.members) {
    const known = file.fields[field]?.sharedItems ?? []
    const container = cacheFields[field] && shared.find(inside(cacheFields[field]))
    const list = pivotFields[field] && lists.find(inside(pivotFields[field]))
    if (!container || !list || known.some((item, at) => at < items.length && item !== items[at]))
      return null
    const added = items.slice(known.length)
    if (added.length > 0) {
      // new dates come as the text the cell shows, which is no member of these
      const kinds = cacheXml.slice(container.contentStart, container.contentEnd)
      if (container.selfClosing || /<(?:\w+:)?[de][\s/>]/.test(kinds)) return null
      retag(cacheXml, cache, container, kindAttributes(items))
      const text = added.map((item) => sharedItem(item, (local) => nameIn(container, local)))
      cache.push({ start: container.contentEnd, end: container.contentEnd, text: text.join('') })
    }
    const own = allItems.filter(inside(list))
    const members = own.filter((item) => !item.attributes.has('t'))
    // what a filter takes out has no mark of its own in Excel, and one would outlive the filter
    const filtered = file.filters.some((filter) => filter.field === field)
    members.forEach((member, at) => {
      const hidden = shown[at]?.hidden
      if (hidden === undefined || hidden === (member.attributes.get('h') === '1')) return
      if (!hidden || !filtered) retag(tableXml, table, member, { h: hidden ? '1' : undefined })
    })
    const more = shown.slice(members.length)
    if (more.length > 0) {
      const at = own.find((item) => item.attributes.has('t'))?.start ?? list.contentEnd
      const text = more
        .map(({ x, hidden }) => {
          const mark = hidden && !filtered ? ' h="1"' : ''
          return `<${nameIn(list, 'item')}${mark} x="${x}"/>`
        })
        .join('')
      retag(tableXml, table, list, { count: String(own.length + more.length) })
      table.push({ start: at, end: at, text })
    }
    const page = file.pageFields.findIndex((entry) => entry.field === field)
    if (page < 0) continue
    // a report filter shows several of its members only with this, and without one chosen
    if (shown.some((item) => item.hidden))
      retag(tableXml, table, pivotFields[field]!, { multipleItemSelectionAllowed: '1' })
    if (item === null && file.pageFields[page]!.item !== null)
      retag(tableXml, table, pageFields[page]!, { item: undefined })
  }

  for (const [tag, now, next] of [
    ['rowItems', file.rowLines, layout.rowLines],
    ['colItems', file.colLines, layout.colLines],
  ] as const) {
    if (JSON.stringify(now) === JSON.stringify(next)) continue
    const span = find(tableXml, `pivotTableDefinition/${tag}`)[0]
    const text = span && axisItems(next, (local) => nameIn(span, local))
    if (!span || span.selfClosing || !text) return null
    retag(tableXml, table, span, { count: String(next.length) })
    table.push({ start: span.contentStart, end: span.contentEnd, text })
  }
  return { table: spliceSpans(tableXml, table), cache: spliceSpans(cacheXml, cache) }
}
