// SPDX-License-Identifier: Apache-2.0
// What a refresh or a slicer changed in a PivotTable, written into the parts the file has for it
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable). Those of Excel hold much that our
// model does not, so nothing else in them is touched.
import {
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'
import {
  parsePivotDefinition,
  WRITES_VALUES,
  type PivotLayoutLine,
  type PivotSharedItem,
} from '../gateway/xlsx-pivot'
import { cacheItem, kindAttributes, writesDates } from './pivot-cache-items'
import type { PivotRefreshLayout } from './pivot-definition'

type Edit = { start: number; end: number; text: string }

const find = (xml: string, path: string) =>
  xmlElements(xml, SPREADSHEETML_NAMESPACES, path.split('/'))
const inside = (outer: XmlElementSpan) => (span: XmlElementSpan) =>
  span.start >= outer.contentStart && span.end <= outer.contentEnd
const nameIn = (span: XmlElementSpan, local: string) =>
  span.prefix ? `${span.prefix}:${local}` : local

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
  date1904 = false,
): { table: string; cache: string } | null {
  const file = parsePivotDefinition(tableXml, cacheXml, undefined, date1904)
  const cacheFields = find(cacheXml, 'pivotCacheDefinition/cacheFields/cacheField')
  const shared = find(cacheXml, 'pivotCacheDefinition/cacheFields/cacheField/sharedItems')
  const cacheItems = ['s', 'n', 'd', 'b', 'm', 'e']
    .flatMap((kind) =>
      find(cacheXml, `pivotCacheDefinition/cacheFields/cacheField/sharedItems/${kind}`).map(
        (span) => ({ kind, span }),
      ),
    )
    .sort((a, b) => a.span.start - b.span.start)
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

  for (const { field, items, shown, item, dates } of layout.members) {
    const known = file.fields[field]?.sharedItems ?? []
    const container = cacheFields[field] && shared.find(inside(cacheFields[field]))
    const list = pivotFields[field] && lists.find(inside(pivotFields[field]))
    if (!container || !list) return null
    // only a member that was a caption takes another value (onSource, pivot-members.ts)
    const changed = known.flatMap((item, at) =>
      at < items.length && item !== items[at] ? [at] : [],
    )
    if (changed.length > 0 && !file.captionMembers) return null
    const added = items.slice(known.length)
    if (added.length + changed.length > 0) {
      const own = cacheItems.filter(({ span }) => inside(container)(span))
      const has = (kind: string) => own.some((item) => item.kind === kind)
      if (container.selfClosing || has('e') || own.length !== known.length) return null
      const kind = {
        date1904,
        dates: has('d') || (!has('n') && writesDates(items, dates, date1904)),
      }
      if (kind.dates && !writesDates(items, true, date1904)) return null
      retag(cacheXml, cache, container, kindAttributes(items, kind))
      const write = (item: PivotSharedItem) =>
        cacheItem(item, kind, (local) => nameIn(container, local))
      for (const at of changed)
        cache.push({ start: own[at]!.span.start, end: own[at]!.span.end, text: write(items[at]!) })
      const end = container.contentEnd
      cache.push({ start: end, end, text: added.map(write).join('') })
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
  const root = find(cacheXml, 'pivotCacheDefinition')[0]
  if (file.captionMembers && root && cache.length > 0)
    retag(cacheXml, cache, root, { refreshedBy: WRITES_VALUES })
  return { table: spliceSpans(tableXml, table), cache: spliceSpans(cacheXml, cache) }
}
