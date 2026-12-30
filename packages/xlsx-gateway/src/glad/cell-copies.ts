// SPDX-License-Identifier: Apache-2.0
// Other parts keep copies of a cell's content (docs/spec/editors/spreadsheet.md, Copies of cells).
// Each names its source. Where the source changed, the copy is written again if that is certain,
// and taken out if not: the program that opens the file makes it from the cells.
import {
  decodeXml,
  escapeAttribute,
  escapeElementText,
  withoutSpans,
} from '@gladoffice/ooxml-repair/opc'
import {
  formatAddress,
  parseAddress,
  parseRange,
  rangeCellCount,
  type RangeBounds,
} from '../domain/cell-address'
import { encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { cellStringText } from '@gladoffice/ooxml-repair/shared-strings'
import { parseSharedStringsXml, type EntrySource } from '../gateway/xlsx-gateway'
import { MAX_GRID_ROWS } from '../shared/grid-bounds'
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
const COUNT = /<((?:\w+:)?)ptCount\b[^>]*?\sval="(\d+)"[^>]*\/>/
/** The caches that are one list of points. */
const LIST = /^(?:str|num|dlblRange|dlblFieldTable)Cache$/
const NAME = /^(?:\[0\]!|'?((?:[^'![\]]|'')+)'?!)?([\p{L}_\\][\p{L}\p{M}\p{N}_.\\?]*)$/u

/** A range and what its cells hold, each with its place in the range: `type:value`, `f` before a
 *  formula's; empty cells are left out. */
type Area = RangeBounds & { cells: [place: number, cell: string][] }
/** Where a reference leads; undefined: only Excel or another workbook knows. */
type Source = { readonly sheet: string; readonly areas: readonly Area[] } | undefined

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
  editCopies(xml, (ref, text) => (found.push({ ref, text }), text))
  return found
}

/** Reads references, each once; `own` is the sheet of one that names none. */
async function referenceReader(reader: WorkbookReader) {
  const { sheets, names, workbook } = await workbookParts(reader, { read: true })
  const parts = new Map([...sheets].map(([name, part]) => [name.toLowerCase(), part]))
  const defined = new Map<string, string>()
  for (const { name, localSheetId = -1, text } of definedNameSpans(await reader.readText(workbook)))
    defined.set(`${names[localSheetId] ?? ''}!${name}`.toLowerCase(), text)
  const known = new Map<string, Source>()
  const read = (ref: string, own: string, named = false): Source => {
    const ranges = scanSheetRanges(ref)
    const on = new Set<string | undefined>()
    const areas: Area[] = []
    for (const { first, second } of ranges) {
      const text = `${first.address}${second ? `:${second.address}` : ''}`
        .replace(/\$/g, '')
        .toUpperCase()
        .replace(/^([A-Z]+):([A-Z]+)$/, (_all, from, to) => `${from}1:${to}${MAX_GRID_ROWS}`)
        .replace(/^([1-9]\d*):([1-9]\d*)$/, 'A$1:XFD$2')
      if (!/^[A-Z]+[1-9]\d*(?::[A-Z]+[1-9]\d*)?$/.test(text) || first.qualifier?.last) break
      areas.push({ ...parseRange(text), cells: [] })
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
  return (ref: string, own: string) => {
    const key = `${own}!${ref}`
    if (!known.has(key)) known.set(key, read(ref, own))
    return known.get(key)
  }
}

/** Every row of a sheet before and now from the first to the last that changed: a large sheet is
 *  not searched for one cell. */
export function changedRows(was: string, now: string): string[] {
  // the last piece is what follows the rows
  const [a = [], b = []] = [was, now].map((xml) =>
    xml.slice(xml.indexOf('sheetData')).split('row>'),
  )
  let [start, end] = [0, 1]
  while (start < a.length && a[start] === b[start]) start += 1
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end += 1
  return [a, b].map((rows) => rows.slice(start, -end).join('row>'))
}

/** Fills the areas with their cells; false if all of these are empty. */
function readCells(worksheetXml: string, areas: ReadonlySet<Area>): boolean {
  const byColumn: Area[][] = []
  for (const area of areas) {
    area.cells = []
    for (let at = area.startColumn; at <= area.endColumn; at += 1) (byColumn[at] ??= []).push(area)
  }
  for (const [, , attributes, body = ''] of areas.size ? worksheetXml.matchAll(CELL) : []) {
    const address = /\sr\s*=\s*["']([A-Z]+[1-9]\d*)["']/.exec(attributes!)?.[1]
    if (address === undefined || body === '') continue
    const { row, column } = parseAddress(address)
    const inside = byColumn[column]?.filter((area) => area.startRow <= row && row <= area.endRow)
    if (!inside?.length) continue
    const type = /\st\s*=\s*["'](\w+)/.exec(attributes!)?.[1] ?? 'n'
    const value =
      type === 'inlineStr'
        ? cellStringText(body, decodeXml)
        : Array.from(body.matchAll(VALUE), ([, text]) => decodeXml(text!)).join('')
    const formula = /<(?:\w+:)?f\b/.test(body) ? 'f' : ''
    if (!value && !formula) continue
    for (const { startRow, startColumn, endColumn, cells } of inside) {
      const place = (row - startRow) * (endColumn - startColumn + 1) + column - startColumn
      cells.push([place, `${formula}${type}:${value}`])
    }
  }
  return [...areas].some((area) => area.cells.length > 0)
}

const cellsOf = (areas: readonly Area[]) => JSON.stringify(areas.map((area) => area.cells))

/** Writes the copies of a sheet's cells again. `parts`: the parts of the file as opened, each with
 *  its kind and the part that leads to it; `moved`: rows, columns or cells changed their places;
 *  `strings` reads the shared strings, where it can. */
export async function cellCopies(
  pkg: SavePackage,
  source: EntrySource,
  parts: ReadonlyMap<string, { readonly kind: string; readonly from: string }>,
  moved: boolean,
  readable: (part: string) => Promise<boolean>,
  strings: () => Promise<string>,
) {
  const readers = [await referenceReader(source), await referenceReader(pkg)]
  // sheet → the parts that say something of its cells, and which cells before and now
  const spoken = new Map<string, { parts: Set<string>; areas: [Set<Area>, Set<Area>] }>()
  const collect = (part: string, own: string, texts: readonly string[]) => {
    for (const [when, xml] of texts.entries())
      for (const { ref } of copiesIn(xml)) {
        const found = readers[when]!(ref, own)
        if (found === undefined) continue
        const entry = spoken.get(found.sheet) ?? { parts: new Set(), areas: [new Set(), new Set()] }
        spoken.set(found.sheet, entry)
        entry.parts.add(part)
        for (const area of found.areas) entry.areas[when]!.add(area)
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
  /** A cell's text as the file spells it (`_x001B_`), or its number; undefined: only Excel knows. */
  const said = (cell: string, number: boolean) => {
    const [, type, value] = /^f?(\w+):([\s\S]+)$/.exec(cell) ?? []
    if (number) return type === 'n' ? value : undefined
    if (type === 's') return shared![Number(value)]
    return type === 'str' || type === 'inlineStr' ? value : undefined
  }
  /** A copy of what `was` holds as the copy of what `now` holds. */
  const written = (text: string, was: readonly Area[], now: readonly Area[]): string => {
    if (cellsOf(was) === cellsOf(now)) return text
    const [, attribute, name = ''] = /^(?:\s(\w+)=|<(?:\w+:)?(\w+))/.exec(text)!
    const [area] = !moved && now.length === 1 ? now : []
    const cells = area?.cells ?? []
    const values = cells.map(([, cell]) => said(cell, name === 'numCache'))
    const only = (cells[0]?.[0] === 0 && values[0]) || ''
    if (attribute) return only && ` ${attribute}="${escapeAttribute(only)}"`
    if (/^(?:v|txBody|textbox)$/.test(name)) {
      const words = [escapeElementText(only)]
      return text.replace(/>[^<]*[^<\s][^<]*</g, () => `>${words.pop() ?? ''}<`)
    }
    const [, c, count] = COUNT.exec(text) ?? []
    // Excel leaves the cells of hidden rows out: then a point's number is not its cell's place
    const listed = area && LIST.test(name) && Number(count) === rangeCellCount(area)
    const plain = listed && text.match(POINT)?.length === was[0]!.cells.length
    if (!plain || values.includes(undefined)) return ''
    const points = cells.map(
      ([at], n) => `<${c}pt idx="${at}"><${c}v>${escapeElementText(values[n]!)}</${c}v></${c}pt>`,
    )
    return text.replace(POINT, '').replace(COUNT, (head) => head + points.join(''))
  }

  return async (sheet: string, was: string, now: string, write: SavePackage['write']) => {
    // a worksheet names its links behind its rows
    const tails = [was, now].map((xml) => xml.slice(xml.lastIndexOf('</sheetData>') + 1))
    collect(sheet, sheet, tails)
    const entry = spoken.get(sheet)
    if (entry === undefined) return
    const { areas } = entry
    const [opened, planned] = areas.map((some) => JSON.stringify([...some]))
    const rows = changedRows(was, now)
    if (opened === planned && !areas.some((some, n) => readCells(rows[n]!, some))) return
    areas.forEach((some, n) => readCells([was, now][n]!, some))
    // a reading aid is no part of a text
    shared ??= parseSharedStringsXml(await strings()).map(encodeXlsxEscapes)
    for (const part of entry.parts) {
      const own = part === sheet ? sheet : parts.get(part)!.from
      const [opened, xml] = part === sheet ? tails : await textsOf(part)
      const old = copiesIn(opened!)
      let index = 0
      const out = editCopies(xml!, (ref, text) => {
        // a copy that is not as it was has been written by this save
        const same = [old[index++], ...old].find((one) => one?.text === text)
        const from = same && readers[0]!(same.ref, own)
        if (from?.sheet !== sheet) return text
        const to = readers[1]!(ref, own)
        return written(text, from.areas, to?.sheet === sheet ? to.areas : [])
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
