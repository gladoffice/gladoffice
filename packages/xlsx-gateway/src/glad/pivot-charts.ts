// SPDX-License-Identifier: Apache-2.0
// Which charts of a saved workbook are PivotCharts (docs/spec/editors/spreadsheet.md, PivotCharts).
import { SPREADSHEETML_NAMESPACES, xmlElements } from '@gladoffice/ooxml-repair/opc'
import { escapeXmlText, type ChartAdd } from '../gateway/xlsx-drawing-add'
import type { EntrySource } from '../gateway/xlsx-gateway'
import { decodeXmlText } from '../gateway/xlsx-escapes'
import { plotsPivot, type PlottedPivot } from './pivot-plot'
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

/** The charts of a PivotTable that goes become ordinary charts of their last values, as in Excel. */
export async function unbindPivotCharts(
  pkg: SavePackage,
  sheet: string,
  name: string,
  touched: Set<string>,
): Promise<void> {
  for (const path of await partsNamedBy(pkg, 'chart')) {
    const xml = await pkg.readText(path)
    const source = SOURCE.exec(xml)?.[3]
    if (source === undefined || decodeXmlText(source).toLowerCase() !== key(sheet, name)) continue
    pkg.write(
      path,
      xml.replace(PIVOT_PARTS, '').replace(SERIES, (series) => literal(series)),
    )
    touched.add(path)
  }
}

const SERIES = /<(\w+:|)ser>[\s\S]*?<\/\1ser>/g

/** A series with the values it last had in place of its references: the cells of a deleted PivotTable
 *  are empty. A reference without stored values stays. */
const literal = (series: string) =>
  series
    .replace(
      /(<(\w+:|)order\b[^>]*>\s*<\2tx>)\s*<\2strRef>([\s\S]*?)<\/\2strRef>/,
      (all, open: string, prefix: string, ref: string) => {
        const text = new RegExp(`<${prefix}v>[^<]*</${prefix}v>`).exec(ref)
        return text ? open + text[0] : all
      },
    )
    .replace(
      /<(\w+:|)(num|str|multiLvlStr)Ref>([\s\S]*?)<\/\1\2Ref>/g,
      (all, prefix: string, kind: string, ref: string) => {
        const cache = new RegExp(`<${prefix}${kind}Cache>([\\s\\S]*)</${prefix}${kind}Cache>`)
        const points = cache.exec(ref)?.[1]
        if (points === undefined) return all
        const tag = `${prefix}${kind === 'num' ? 'num' : 'str'}Lit`
        return `<${tag}>${kind === 'multiLvlStr' ? oneLevel(points, prefix) : points}</${tag}>`
      },
    )

/** Labels of several levels as one, "East - Ann", like those of our own PivotCharts
 *  (pivot-chart.ts): the format has levels only for references to cells. */
function oneLevel(points: string, prefix: string): string {
  const level = new RegExp(`<${prefix}lvl>([\\s\\S]*?)</${prefix}lvl>`, 'g')
  const point = new RegExp(
    `<${prefix}pt\\b[^>]*?\\bidx="(\\d+)"[^>]*>\\s*<${prefix}v>([^<]*)</${prefix}v>`,
    'g',
  )
  // the file has the level beside the axis first; an outer label holds until the next one
  const [inner, ...outer] = [...points.matchAll(level)].map(
    ([, own]) => new Map([...own!.matchAll(point)].map(([, at, text]) => [Number(at), text!])),
  )
  if (!inner) return points
  const held: string[] = outer.map(() => '')
  const indexes = [...new Set([inner, ...outer].flatMap((labels) => [...labels.keys()]))]
  const labels = indexes
    .sort((a, b) => a - b)
    .map((at) => {
      outer.forEach((own, depth) => (held[depth] = own.get(at) ?? held[depth]!))
      const text = [inner.get(at), ...held].filter(Boolean).reverse().join(' - ')
      return `<${prefix}pt idx="${at}"><${prefix}v>${text}</${prefix}v></${prefix}pt>`
    })
  return points.slice(0, points.search(level)) + labels.join('')
}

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

/** Where a PivotTable stands, from its part. */
function placed({ sheet, xml }: { sheet: string; xml: string }): PlottedPivot | undefined {
  const at = (...path: string[]) =>
    xmlElements(xml, SPREADSHEETML_NAMESPACES, ['pivotTableDefinition', ...path])
  const place = at('location')[0]?.attributes
  const totals = (axis: string) =>
    at(axis, 'i').filter((line) => line.attributes.get('t') === 'grand').length
  return (
    place && {
      sheet,
      outputRef: place.get('ref') ?? '',
      firstDataRow: Number(place.get('firstDataRow')),
      firstDataCol: Number(place.get('firstDataCol')),
      totalRows: totals('rowItems'),
      totalColumns: totals('colItems'),
    }
  )
}

/** The last word on the charts a save adds, when every PivotTable is where it stays: one that plots
 *  a whole PivotTable becomes its PivotChart, and one that names a PivotTable the file does not get
 *  stays an ordinary chart. The charts of a PivotTable this save deletes are done by then. */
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
    const pivot = [...pivots.values()].find((one) => {
      const place = placed(one)
      return place && plotsPivot(refs, place)
    })
    if (!pivot) continue
    const bound = xml
      .replace('<c:chart>', (open) => pivotSourceXml(`[]${pivot.sheet}!${pivot.name}`) + open)
      .replace('<c:autoTitleDeleted val="0"/>', (tag) => tag + PIVOT_FORMATS)
    pkg.write(path, bound)
  }
}
