// SPDX-License-Identifier: Apache-2.0
// Other parts keep copies of a cell's content (docs/spec/editors/spreadsheet.md, Copies of cells).
// Each names its source; where the source changed, the copy is written again from the cells.
import {
  decodeXml,
  escapeAttribute,
  escapeElementText,
  withoutSpans,
} from '@gladoffice/ooxml-repair/opc'
import { formatAddress, parseAddress, parseRange, type RangeBounds } from '../domain/cell-address'
import { decodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { parseSharedStringsXml, type EntrySource } from '../gateway/xlsx-gateway'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '../shared/grid-bounds'
import type { SavePackage, WorkbookReader } from './save-parts'
import { scanSheetRanges } from './sheet-references'
import { workbookParts } from './workbook-parts'
import { definedNameSpans } from './xlsx-workbook-xml'

/** The kinds of part, beside the worksheets, that hold copies. */
const HOLDERS = /^(?:chart|chartEx|chartUserShapes|drawing|vmlDrawing|table)$/
/** Each kind of copy: the reference of its source, and what it says. */
const COPIES = [
  // a chart's cache behind its formula, a hidden series' behind the formula's extension
  /<(?:\w+:)?(?:f|sqref)\b[^>]*>(?<ref>[^<]*)<\/(?:\w+:)?(?:f|sqref)>(?:\s*<(?:\w+:)?nf\b[^>]*>[^<]*<\/(?:\w+:)?nf>|\s*<\/(?:\w+:)?(?:formulaRef|ext|extLst)>)*\s*(?<text>(?:<((?:\w+:)?(?:\w+Cache|lvl|v))\b[^>]*(?<!\/)>[\s\S]*?<\/\3>\s*)+)/g,
  /<((?:\w+:)?)sp\b[^>]*\stextlink="(?<ref>[^"]+)"(?:(?!<\/\1sp>)[\s\S])*?(?<text><\1txBody\b[\s\S]*?<\/\1txBody>)/g,
  /<v:shape\b(?:(?!<\/v:shape>)[\s\S])*?(?<text><v:textbox\b[^>]*(?<!\/)>[\s\S]*?<\/v:textbox>)(?:(?!<\/v:shape>)[\s\S])*?<x:FmlaTxbx\b[^>]*>(?<ref>[^<]*)</g,
  /<(?:\w+:)?hyperlink\b(?=[^>]*\sref="(?<ref>[^":]+))[^>]*?(?<text>\sdisplay="[^"]*")/g,
  /<(?:\w+:)?tableColumn\b(?:[^>]*?(?<text>\stotalsRowLabel="[^"]*"))?/g,
]
const CELL = /<((?:\w+:)?)c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/\1c>)/g
const VALUE = /<(?:\w+:)?[vt]\b[^>]*>([^<]*)</g
const POINT = /<(?:\w+:)?pt\b[^>]*?\sidx="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?pt>)/g
const COUNT = /(<((?:\w+:)?)ptCount\b[^>]*?\sval=")(\d+)("[^>]*>)/
const NAME = /^(?:\[0\]!|'?((?:[^'![\]]|'')+)'?!)?([\p{L}_\\][\p{L}\p{M}\p{N}_.\\?]*)$/u

/** Where a reference leads; undefined: only Excel or another workbook knows. */
type Source = { readonly sheet: string; readonly areas: readonly RangeBounds[] } | undefined
/** A cell as `type:value`, a formula's with `f` before it; undefined is an empty cell. */
type Cell = string | undefined

/** `xml` with every copy as `edit` returns it. */
function editCopies(xml: string, edit: (ref: string, text: string) => string): string {
  const table = /<(?:\w+:)?table\s(?=[^>]*\stotalsRowCount="[1-9])[^>]*?\bref="([^"]+)"/.exec(xml)
  const total = table && parseRange(table[1]!)
  let column = total?.startColumn ?? 0
  const one = (whole: string, ...rest: unknown[]) => {
    const { ref, text } = rest.at(-1) as { ref?: string; text?: string }
    const from = ref ?? (total ? formatAddress(total.endRow, column++) : undefined)
    if (from === undefined || text === undefined) return whole
    return whole.replace(text, () => edit(decodeXml(from), text))
  }
  return COPIES.reduce((out, pattern) => out.replace(pattern, (...found) => one(...found)), xml)
}

function copiesIn(xml: string) {
  const found: { readonly ref: string; readonly text: string }[] = []
  editCopies(xml, (ref, text) => {
    found.push({ ref, text })
    return text
  })
  return found
}

/** Reads references; `own` is the sheet of one that names none. */
async function referenceReader(reader: WorkbookReader) {
  const { sheets, names, workbook } = await workbookParts(reader, { read: true })
  const parts = new Map([...sheets].map(([name, part]) => [name.toLowerCase(), part]))
  const defined = new Map<string, string>()
  for (const { name, localSheetId = -1, text } of definedNameSpans(await reader.readText(workbook)))
    defined.set(`${names[localSheetId] ?? ''}!${name}`.toLowerCase(), text)
  return function read(ref: string, own: string, named = false): Source {
    const ranges = scanSheetRanges(ref)
    const on = new Set<string | undefined>()
    const areas: RangeBounds[] = []
    for (const { first, second } of ranges) {
      const text = `${first.address}${second ? `:${second.address}` : ''}`
        .replace(/\$/g, '')
        .toUpperCase()
        .replace(/^([A-Z]+):([A-Z]+)$/, (_all, from, to) => `${from}1:${to}${MAX_GRID_ROWS}`)
        .replace(/^([1-9]\d*):([1-9]\d*)$/, 'A$1:XFD$2')
      if (!/^[A-Z]+[1-9]\d*(?::[A-Z]+[1-9]\d*)?$/.test(text) || first.qualifier?.last) break
      areas.push(parseRange(text))
      on.add(first.qualifier ? parts.get(first.qualifier.first.toLowerCase()) : own)
    }
    const [sheet] = on
    if (areas.length === ranges.length && !/[^\s(),]/.test(withoutSpans(ref, ranges)))
      return sheet === undefined || on.size > 1 ? undefined : { sheet, areas }
    const [, scope, name] = NAME.exec(ref.trim()) ?? []
    const [local, global] = [scope, ''].map((at) => defined.get(`${at}!${name}`.toLowerCase()))
    const body = local ?? global
    return body === undefined || named ? undefined : read(body, own, true)
  }
}

const CHUNK = 65_536
/** The rows between the first and the last difference of a sheet's cells before and now: a large
 *  sheet is not searched for one cell. */
export function changedRows(was: string, now: string): [string, string] {
  const [a, b] = [was, now].map((xml) => {
    const end = xml.lastIndexOf('sheetData')
    return end < 0 ? xml : xml.slice(xml.indexOf('sheetData'), end)
  }) as [string, string]
  const most = Math.min(a.length, b.length)
  let start = 0
  while (start < most && a.startsWith(b.slice(start, start + CHUNK), start)) start += CHUNK
  start = a.lastIndexOf('row>', Math.min(start, most) - 4) + 1
  let same = 0
  while (
    same + CHUNK < most - start &&
    a.endsWith(b.slice(-same - CHUNK, b.length - same), a.length - same)
  )
    same += CHUNK
  const end = a.indexOf('row>', a.length - same)
  same = end < 0 ? 0 : a.length - end
  return [a.slice(start, a.length - same), b.slice(start, b.length - same)]
}

/** The cells of `areas` as a function that lists an area's or a union's cells in order. */
function readCells(worksheetXml: string, areas: readonly RangeBounds[]) {
  const cells = new Map<number, string>()
  const byColumn: RangeBounds[][] = []
  for (const area of areas)
    for (let at = area.startColumn; at <= area.endColumn; at += 1) (byColumn[at] ??= []).push(area)
  for (const [, , attributes, body = ''] of areas.length ? worksheetXml.matchAll(CELL) : []) {
    const address = /\sr\s*=\s*["']([A-Z]+[1-9]\d*)["']/.exec(attributes!)?.[1]
    if (address === undefined || body === '') continue
    const { row, column } = parseAddress(address)
    if (!byColumn[column]?.some((area) => area.startRow <= row && row <= area.endRow)) continue
    const type = /\st\s*=\s*["'](\w+)/.exec(attributes!)?.[1] ?? 'n'
    const value = Array.from(body.matchAll(VALUE), ([, text]) => decodeXml(text!)).join('')
    const formula = /<(?:\w+:)?f\b/.test(body) ? 'f' : ''
    if (value || formula) cells.set(row * MAX_GRID_COLUMNS + column, `${formula}${type}:${value}`)
  }
  return (wanted: readonly RangeBounds[]): Cell[] => {
    const list: Cell[] = []
    for (const { startRow, endRow, startColumn, endColumn } of wanted)
      for (let row = startRow; row <= endRow; row += 1)
        for (let column = startColumn; column <= endColumn; column += 1)
          list.push(cells.get(row * MAX_GRID_COLUMNS + column))
    return list
  }
}

/** A copy of the cells `was` as the copy of the cells `now`. `said`: what a cell says as text or
 *  as a number, undefined where only Excel can tell. */
function writeCopy(
  text: string,
  was: readonly Cell[],
  now: readonly Cell[],
  said: (cell: Cell, number: boolean) => string | undefined,
): string {
  const moved = was.length !== now.length
  // among cells that came or went, a result not known yet is another cell's
  const stale = (cell: Cell, at: number) => cell !== was[at] || (moved && cell?.endsWith(':'))
  if (!moved && !now.some(stale)) return text
  const [, attribute, p, name] = /^(?:\s(\w+)=|<((?:\w+:)?)(\w+))/.exec(text)!
  const only = said(now[0], false) ?? ''
  if (attribute) return only && ` ${attribute}="${escapeAttribute(only)}"`
  if (name === 'v') return only && `<${p}v>${escapeElementText(only)}</${p}v>`
  if (name === 'txBody' || name === 'textbox') {
    const words = [escapeElementText(only)]
    return text.replace(/>[^<]*[^<\s][^<]*</g, () => `>${words.pop() ?? ''}<`)
  }
  const [, , c, count] = COUNT.exec(text) ?? []
  if (now.length === 0 || !count || name === 'multiLvlStrCache' || name === 'lvl') return ''
  const points = new Map(Array.from(text.matchAll(POINT), ([point, at]) => [Number(at), point]))
  let length = Number(count) + now.length - was.length
  const list = now.map((cell, at) => {
    if (!stale(cell, at)) return points.get(at) ?? ''
    const value = said(cell, name === 'numCache')
    if (value === undefined) return ''
    length = Math.max(length, at + 1)
    return `<${c}pt idx="${at}"><${c}v>${escapeElementText(value)}</${c}v></${c}pt>`
  })
  return text
    .replace(POINT, '')
    .replace(COUNT, (_all, open, _c, _count, end) => `${open}${length}${end}${list.join('')}`)
}

/** Writes the copies of a sheet's cells again. `parts`: the parts of the file as opened, each with
 *  its kind and the part that leads to it; `strings` reads the shared strings, where it can. */
export async function cellCopies(
  pkg: SavePackage,
  source: EntrySource,
  parts: ReadonlyMap<string, { readonly kind: string; readonly from: string }>,
  readable: (part: string) => Promise<boolean>,
  strings: () => Promise<string>,
) {
  const readers = [await referenceReader(source), await referenceReader(pkg)]
  // sheet → the parts that say something of its cells, and which cells before and now
  const spoken = new Map<string, { parts: Set<string>; areas: [RangeBounds[], RangeBounds[]] }>()
  const collect = (part: string, own: string, texts: readonly string[]) => {
    for (const [when, xml] of texts.entries())
      for (const { ref } of copiesIn(xml)) {
        const found = readers[when]!(ref, own)
        if (found === undefined) continue
        const entry = spoken.get(found.sheet) ?? { parts: new Set(), areas: [[], []] }
        spoken.set(found.sheet, entry)
        entry.parts.add(part)
        for (const area of found.areas) entry.areas[when]!.push(area)
      }
  }
  /** A part as opened and as planned. */
  const textsOf = async (part: string) => {
    const opened = await source.readText(part)
    source.releaseText?.(part)
    return [opened, (await pkg.has(part)) ? await pkg.readText(part) : '']
  }
  for (const [part, { kind, from }] of parts)
    if (HOLDERS.test(kind) && (await readable(part))) collect(part, from, await textsOf(part))

  let shared: string[] | undefined
  const said = (cell: Cell, number: boolean) => {
    const [, type, value] = /^f?(\w+):([\s\S]+)$/.exec(cell ?? '') ?? []
    const text = type === 's' || type === 'str' || type === 'inlineStr'
    if (number) return type === 'n' ? value : text ? '0' : undefined
    return !text ? undefined : type === 's' ? shared![Number(value)] : decodeXlsxEscapes(value!)
  }

  return async (sheet: string, was: string, now: string, write: SavePackage['write']) => {
    // a worksheet names its links behind its rows
    const tails = [was, now].map((xml) => xml.slice(xml.lastIndexOf('</sheetData>') + 1))
    collect(sheet, sheet, tails)
    const entry = spoken.get(sheet)
    if (entry === undefined) return
    const { areas } = entry
    const touched = changedRows(was, now).some((rows, n) =>
      readCells(rows, areas[n]!)(areas[n]!).some(Boolean),
    )
    if (!touched && JSON.stringify(areas[0]) === JSON.stringify(areas[1])) return
    const [before, after] = [readCells(was, areas[0]), readCells(now, areas[1])]
    // a reading aid is no part of a text
    shared ??= parseSharedStringsXml((await strings()).replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''))
    for (const part of entry.parts) {
      const own = part === sheet ? sheet : parts.get(part)!.from
      const [opened, xml] = part === sheet ? tails : await textsOf(part)
      const old = copiesIn(opened!)
      let index = -1
      const out = editCopies(xml!, (ref, text) => {
        index += 1
        // a copy that is not as it was has been written by this save
        const same = [old[index], ...old].find((one) => one?.text === text)
        const from = same && readers[0]!(same.ref, own)
        if (from?.sheet !== sheet) return text
        const to = readers[1]!(ref, own)
        return writeCopy(text, before(from.areas), after(to?.sheet === sheet ? to.areas : []), said)
      })
      if (out === xml) continue
      // what only Excel can make of the cells: the places of a map, the text of a label's field
      const kept = out
        .replace(/<((?:\w+:)?)geoCache\b[^>]*>[\s\S]*?<\/\1geoCache>/g, '')
        .replace(/(\stype="CELLREF"(?:(?!<\/a:fld>)[\s\S])*?<a:t>)[^<]*/g, '$1[CELLREF]')
      write(part, part === sheet ? now.slice(0, now.length - xml!.length) + kept : kept)
    }
  }
}
