// SPDX-License-Identifier: Apache-2.0
// A chart keeps a copy of the cells it shows. A copy of cells this save changed, which nobody
// refreshed, leaves the chart: Excel and our reader fill it again from the cells.
import { decodeXml } from '@gladoffice/ooxml-repair/opc'
import { parseAddress, parseRange, type RangeBounds } from '../domain/cell-address'
import { splitSheetRef } from '../domain/chart-visual'
import { MAX_GRID_ROWS } from '../shared/grid-bounds'
import type { SavePackage, WorkbookReader } from './save-parts'
import { workbookParts } from './workbook-parts'

const CACHE =
  /<((?:\w+:)?)f\b[^>]*>([^<]*)<\/\1f>\s*(?:<\1nf\b[^>]*>[^<]*<\/\1nf>\s*)?((?:<\1(strCache|numCache|multiLvlStrCache|dlblRangeCache|lvl)\b[^>]*(?<!\/)>[\s\S]*?<\/\1\4>\s*)+)/g
const POINT = /<(?:\w+:)?(?:v|pt\b[^>]*)>([^<]+)</g
const CELL = /<((?:\w+:)?)c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/\1c>)/g
const VALUE = /<(?:\w+:)?[vt]\b[^>]*>([^<]*)</g

/** A chart's copy of a range, and the range's cells by their place in it. */
interface Cache {
  readonly text: string
  readonly sheet?: string
  readonly area?: RangeBounds
  readonly cells: Map<number, string>
}

async function cachesOf(reader: WorkbookReader, charts: readonly string[]): Promise<Cache[][]> {
  const { sheets } = await workbookParts(reader, { read: true })
  const cacheOf = ([, , ref, text]: RegExpMatchArray): Cache => {
    const split = splitSheetRef(decodeXml(ref!))
    const sheet = split ? sheets.get(split.sheetName) : undefined
    const range = split?.range
      .replace(/^([A-Z]+):([A-Z]+)$/, (_all, from, to) => `${from}1:${to}${MAX_GRID_ROWS}`)
      .replace(/^(\d+):(\d+)$/, (_all, from, to) => `A${from}:XFD${to}`)
    const known = sheet !== undefined && range !== undefined && !/[A-Z]0/.test(range)
    return { text: text!, cells: new Map(), ...(known ? { sheet, area: parseRange(range) } : {}) }
  }
  const of = async (path: string) => [...(await reader.readText(path)).matchAll(CACHE)].map(cacheOf)
  return Promise.all(charts.map(of))
}

/** Reads each cell's type and value, never its formula, which a moved row rewrites. */
function readCells(worksheetXml: string, caches: readonly Cache[]): void {
  if (caches.length === 0) return
  for (const [, , attributes, body = ''] of worksheetXml.matchAll(CELL)) {
    const address = /\sr\s*=\s*["']([A-Z]+[1-9]\d*)["']/.exec(attributes!)?.[1]
    if (address === undefined || body === '') continue
    const { row, column } = parseAddress(address)
    for (const { area, cells } of caches) {
      const { startRow, startColumn, endRow, endColumn } = area!
      if (row < startRow || row > endRow || column < startColumn || column > endColumn) continue
      const type = /\st\s*=\s*["'](\w+)/.exec(attributes!)?.[1] ?? 'n'
      const value = Array.from(body.matchAll(VALUE), ([, text]) => decodeXml(text!)).join('')
      const at = (row - startRow) * (endColumn - startColumn + 1) + column - startColumn
      if (value !== '') cells.set(at, type + value)
    }
  }
}

/** The caches of the charts among `parts` (part → kind), as they were opened and as they are now. */
export async function chartCaches(
  pkg: SavePackage,
  source: WorkbookReader,
  parts: ReadonlyMap<string, string>,
) {
  const charts: string[] = []
  for (const [part, kind] of parts)
    if (/^chart(?:Ex)?$/.test(kind) && (await pkg.has(part))) charts.push(part)
  const was = charts.length === 0 ? [] : await cachesOf(source, charts)
  const now = charts.length === 0 ? [] : await cachesOf(pkg, charts)
  return {
    /** Takes in the cells of a worksheet this save touched. */
    read(sheet: string, opened: string, planned: string) {
      const here = (cache: Cache) => cache.sheet === sheet
      readCells(opened, was.flat().filter(here))
      readCells(planned, now.flat().filter(here))
    },
    /** Drops the caches of changed cells, and those with a text of `gone`, which no cell holds now. */
    async drop(gone: ReadonlySet<string>, write: (path: string, xml: string) => void) {
      for (const [chart, path] of charts.entries()) {
        const xml = await pkg.readText(path)
        let index = -1
        const kept = xml.replace(CACHE, (whole: string, _prefix, _ref, text: string) => {
          index += 1
          const opened = [was[chart]![index], ...was[chart]!].find((one) => one?.text === text)
          // a cache that is not as it was has been refreshed by this save
          if (opened === undefined) return whole
          const { cells } = now[chart]![index]!
          const stale =
            opened.cells.size !== cells.size ||
            [...opened.cells].some(([at, value]) => cells.get(at) !== value) ||
            [...text.matchAll(POINT)].some(([, point]) => gone.has(decodeXml(point!)))
          return stale ? whole.slice(0, whole.length - text.length) : whole
        })
        if (kept !== xml) write(path, kept)
      }
    },
  }
}
