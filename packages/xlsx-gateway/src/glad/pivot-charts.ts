// SPDX-License-Identifier: Apache-2.0
// Which charts of a saved workbook are PivotCharts (docs/spec/editors/spreadsheet.md, PivotCharts).
import { SPREADSHEETML_NAMESPACES, xmlElements } from '@gladoffice/ooxml-repair/opc'
import { parseRange } from '../domain/cell-address'
import { splitSheetRef } from '../domain/chart-visual'
import { escapeXmlText, type ChartAdd } from '../gateway/xlsx-drawing-add'
import type { EntrySource } from '../gateway/xlsx-gateway'
import { decodeXmlText } from '../gateway/xlsx-escapes'
import {
  partsNamedBy,
  partsOfSheet,
  savedParts,
  type SavePackage,
  type WorkbookReader,
} from './save-parts'

/** `[Book1.xlsx]Sheet1!PivotTable1`: Excel ignores the file's name, which may be an old one. */
const SOURCE = /(<(\w+:|)pivotSource>\s*<\2name>(?:\[[^\]]*\])?)([^<]*)/
const PIVOT_PARTS = /<(\w+:|)(pivotSource|pivotFmts)\b(?:[^>]*\/>|[\s\S]*?<\/\1\2>)/g

const pivotSourceXml = (name: string) =>
  `<c:pivotSource><c:name>${escapeXmlText(name)}</c:name><c:fmtId val="0"/></c:pivotSource>`
const PIVOT_FORMATS = '<c:pivotFmts><c:pivotFmt><c:idx val="0"/></c:pivotFmt></c:pivotFmts>'

const key = (sheet: string, name: string) => `${sheet}!${name}`.toLowerCase()

/** A chart that names its PivotTable; the end of the save looks whether that is there. */
export const namePivotSource = (sheet: string, chart: ChartAdd): ChartAdd =>
  chart.pivotTable === undefined || chart.chartType === 'scatter'
    ? chart
    : { ...chart, pivotSourceName: `[]${sheet}!${chart.pivotTable}` }

export const renamePivotSource = (chartXml: string, from: string, to: string): string =>
  chartXml.replace(SOURCE, (all, open: string, _prefix, name: string) => {
    const text = decodeXmlText(name)
    // a sheet's name may hold a "!" itself
    if (text.slice(0, text.lastIndexOf('!')).toLowerCase() !== from.toLowerCase()) return all
    return open + escapeXmlText(to + text.slice(from.length))
  })

/** The workbook's PivotTables by `sheet!name`, each with its sheet and its part. */
async function pivotTables(reader: WorkbookReader) {
  const found = new Map<string, { sheet: string; name: string; xml: string }>()
  for (const [sheet, path] of (await savedParts(reader)).sheets)
    for (const part of await partsOfSheet(reader, path, 'pivotTable')) {
      const xml = await reader.readText(part)
      const [root] = xmlElements(xml, SPREADSHEETML_NAMESPACES, ['pivotTableDefinition'])
      const name = root?.attributes.get('name')
      if (name) found.set(key(sheet, name), { sheet, name, xml })
    }
  return found
}

/** Whether the ranges plot all values of the PivotTable and nothing beside it. Its grand totals may
 *  be there or not: Excel plots none. */
function plotsPivot(refs: readonly string[], { sheet, xml }: { sheet: string; xml: string }) {
  const at = (...path: string[]) =>
    xmlElements(xml, SPREADSHEETML_NAMESPACES, ['pivotTableDefinition', ...path])
  const place = at('location')[0]?.attributes
  if (!place || refs.length === 0) return false
  const area = parseRange(place.get('ref') ?? '')
  const totals = (axis: string) =>
    at(axis, 'i').filter((line) => line.attributes.get('t') === 'grand').length
  const top = area.startRow + Number(place.get('firstDataRow'))
  const left = area.startColumn + Number(place.get('firstDataCol'))
  const bottom = area.endRow - totals('rowItems')
  const right = area.endColumn - totals('colItems')
  const plotted = new Set<string>()
  for (const ref of refs) {
    const split = splitSheetRef(ref)
    if (split?.sheetName.toLowerCase() !== sheet.toLowerCase()) return false
    const cells = parseRange(split.range)
    if (cells.startRow < top || cells.endRow > area.endRow) return false
    if (cells.startColumn < left || cells.endColumn > area.endColumn) return false
    for (let row = cells.startRow; row <= cells.endRow; row++)
      for (let column = cells.startColumn; column <= cells.endColumn; column++)
        if (row <= bottom && column <= right) plotted.add(`${row},${column}`)
  }
  return plotted.size > 0 && plotted.size === (bottom - top + 1) * (right - left + 1)
}

/** The last word on the charts a save adds, when every PivotTable is where it stays: one that plots
 *  a whole PivotTable becomes its PivotChart, and one that names a PivotTable the file does not get
 *  stays an ordinary chart. A PivotTable of the file never goes, so its charts keep theirs. */
export async function settlePivotCharts(
  pkg: SavePackage,
  before: EntrySource,
  touched: Set<string>,
): Promise<void> {
  const added: string[] = []
  for (const path of touched) if (!(await before.has(path))) added.push(path)
  if (added.length === 0) return
  const charts = await partsNamedBy(pkg, 'chart')
  const newCharts = added.filter((path) => charts.has(path))
  if (newCharts.length === 0) return
  const pivots = await pivotTables(pkg)
  for (const path of newCharts) {
    const xml = await pkg.readText(path)
    const source = SOURCE.exec(xml)?.[3]
    if (source !== undefined) {
      if (!pivots.has(decodeXmlText(source).toLowerCase()))
        pkg.write(path, xml.replace(PIVOT_PARTS, ''))
      continue
    }
    const refs = [...xml.matchAll(/<c:val><c:numRef><c:f>([^<]*)/g)].map(([, ref]) =>
      decodeXmlText(ref!),
    )
    const pivot = [...pivots.values()].find((one) => plotsPivot(refs, one))
    if (!pivot) continue
    const bound = xml
      .replace('<c:chart>', (open) => pivotSourceXml(`[]${pivot.sheet}!${pivot.name}`) + open)
      .replace('<c:autoTitleDeleted val="0"/>', (tag) => tag + PIVOT_FORMATS)
    pkg.write(path, bound)
  }
}
