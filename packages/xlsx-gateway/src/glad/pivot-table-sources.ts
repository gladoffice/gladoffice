// SPDX-License-Identifier: Apache-2.0
// A PivotTable over a whole table names the table, as Excel writes it, so that the table's new rows
// are in its source (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
import { setAttribute, spliceSpans, type XmlElementSpan } from '@gladoffice/ooxml-repair/opc'
import type { EntrySource } from '../gateway/xlsx-gateway'
import { parseTablePart } from '../gateway/xlsx-structure'
import { areaText } from './move-references'
import { tableSource } from './pivot-fields'
import { sheetSource } from './pivot-sources'
import {
  partsNamedBy,
  savedParts,
  tablesOnSheet,
  type SavePackage,
  type WorkbookReader,
} from './save-parts'

const key = (sheet: string, area: string) => `${sheet}!${area}`.toLowerCase()

/** The tables that can be a source, by part, each with the area it is then. */
async function tableSources(reader: WorkbookReader) {
  const found = new Map<string, { name: string; area: string }>()
  for (const [sheet, path] of (await savedParts(reader)).sheets)
    for (const [part, name] of await tablesOnSheet(reader, path)) {
      const { headerRows, totalsRows, ...area } = parseTablePart(await reader.readText(part))
      const source = tableSource(area, headerRows, totalsRows)
      if (source) found.set(part, { name, area: key(sheet, areaText(source)) })
    }
  return found
}

/** The area a source has by its cells; undefined when it names a table. */
const areaOf = ({ attributes }: XmlElementSpan) => {
  const [sheet, ref] = [attributes.get('sheet'), attributes.get('ref')]
  return sheet && ref ? key(sheet, ref.replaceAll('$', '')) : undefined
}

/** The last word on the sources, when every table and every cache is what it stays. A cache of the
 *  file keeps its area, and its bytes, while that is still the area of its table. */
export async function settlePivotSources(
  pkg: SavePackage,
  before: EntrySource,
  touched: Set<string>,
): Promise<void> {
  if (touched.size === 0) return
  const caches = await partsNamedBy(pkg, 'pivotCacheDefinition')
  if (caches.size === 0) return
  const tables = await tableSources(pkg)
  if (tables.size === 0) return
  let old: typeof tables | undefined
  for (const path of caches) {
    const xml = await pkg.readText(path)
    const source = sheetSource(xml)
    const area = source && areaOf(source)
    if (!area) continue
    const was = (await before.has(path)) ? sheetSource(await before.readText(path)) : undefined
    const wasArea = was && areaOf(was)
    let table = [...tables.values()].find((one) => one.area === area)
    if (wasArea) {
      if (table) continue
      old ??= await tableSources(before)
      const [part] = [...old].find(([, one]) => one.area === wasArea) ?? []
      table = part === undefined ? undefined : tables.get(part)
    }
    if (!table) continue
    const { start, contentStart: end } = source
    let tag = setAttribute(xml.slice(start, end), 'name', table.name)
    for (const name of ['ref', 'sheet']) tag = setAttribute(tag, name, undefined)
    pkg.write(path, spliceSpans(xml, [{ start, end, text: tag }]))
    touched.add(path)
  }
}
