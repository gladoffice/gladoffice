// SPDX-License-Identifier: Apache-2.0
// Takes PivotTables out of a workbook (docs/spec/sheets-agent.md, deletePivot): only what leads to
// them. The parts nothing leads to any more go at the end of the save (drop-deleted.ts).
import {
  attributeIn,
  holdsRelationships,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  officeRelationshipKind,
  SPREADSHEETML_NAMESPACES,
  withoutSpans,
  xmlElements,
} from '@gladoffice/ooxml-repair/opc'
import { relsPathFor, type MutablePackage } from '../gateway/xlsx-drawing-add'
import { applySlicerState, parseSlicerState, SLICER_CACHE_REL_TYPE } from '../gateway/xlsx-slicer'
import { unbindPivotCharts } from './pivot-charts'
import {
  partsNamedBy,
  relationshipsOf,
  resolveWorksheetPath,
  workbookIndex,
  type SavePackage,
} from './save-parts'

/** A PivotTable to take out; its cells are the caller's to clear. */
export interface SheetPivotRemoval {
  readonly sheetName: string
  readonly name: string
}

const WORKBOOK = 'xl/workbook.xml'
const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels'
const TIMELINE_CACHE = 'http://schemas.microsoft.com/office/2011/relationships/timelineCache'
const FILTER_NAMESPACES = [
  'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main',
  'http://schemas.microsoft.com/office/spreadsheetml/2010/11/main',
]

/** As in Excel, a slicer goes with the last PivotTable it filters, and lets go of one of several. */
async function releaseSlicers(
  pkg: SavePackage & MutablePackage,
  sheetName: string,
  name: string,
  workbookXml: string,
  touched: Set<string>,
): Promise<string> {
  const tabId = xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, ['workbook', 'sheets', 'sheet'])
    .find(({ attributes }) => attributes.get('name') === sheetName)
    ?.attributes.get('sheetId')
  for (const path of await partsNamedBy(pkg, SLICER_CACHE_REL_TYPE, TIMELINE_CACHE)) {
    const xml = await pkg.readText(path)
    const filtered = ['slicerCacheDefinition', 'timelineCacheDefinition'].flatMap((root) =>
      xmlElements(xml, FILTER_NAMESPACES, [root, 'pivotTables', 'pivotTable']),
    )
    const own = filtered.filter(
      ({ attributes }) => attributes.get('name') === name && attributes.get('tabId') === tabId,
    )
    if (own.length === 0) continue
    if (own.length < filtered.length) {
      pkg.write(path, withoutSpans(xml, own))
      touched.add(path)
      continue
    }
    const slicers = (await parseSlicerState(pkg)).filter(({ cachePath }) => cachePath === path)
    if (slicers.length === 0)
      throw new Error(`PivotTable "${name}" has a timeline; delete the timeline in Excel first.`)
    workbookXml = await applySlicerState(
      pkg,
      { slicers: [], removals: slicers },
      workbookXml,
      touched,
    )
  }
  return workbookXml
}

/** Runs before rows, columns and sheets change, which a PivotTable would refuse. */
export async function removePivots(
  pkg: SavePackage & MutablePackage,
  removals: readonly SheetPivotRemoval[],
  touched: Set<string>,
): Promise<void> {
  if (removals.length === 0) return
  let workbookXml = await pkg.readText(WORKBOOK)
  const { names } = await workbookIndex(pkg)
  const nameOf = async (part: string) =>
    xmlElements(await pkg.readText(part), SPREADSHEETML_NAMESPACES, [
      'pivotTableDefinition',
    ])[0]?.attributes.get('name')
  const dropRels = async (path: string, gone: readonly { start: number; end: number }[]) => {
    const rest = withoutSpans(await pkg.readText(path), gone)
    if (holdsRelationships(rest)) pkg.write(path, rest)
    else pkg.remove(path)
    touched.add(path)
  }
  const cacheOf = async (pivot: string) => {
    const rels = names.find(relsPathFor(pivot))
    const cache = (rels ? await relationshipsOf(pkg, rels) : []).find(
      ({ type }) => officeRelationshipKind(type) === 'pivotCacheDefinition',
    )
    return cache && names.target(pivot, cache.target)
  }
  const caches = new Set<string>()
  for (const { sheetName, name } of removals) {
    // first: a slicer's removal writes to the cache and to the sheet's relationships
    workbookXml = await releaseSlicers(pkg, sheetName, name, workbookXml, touched)
    const sheet = await resolveWorksheetPath(pkg, sheetName)
    const rels = names.find(relsPathFor(sheet))
    for (const rel of rels ? await relationshipsOf(pkg, rels) : []) {
      const part = names.target(sheet, rel.target)
      if (officeRelationshipKind(rel.type) !== 'pivotTable' || part === undefined) continue
      if ((await nameOf(part)) !== name) continue
      const cache = await cacheOf(part)
      if (cache) caches.add(cache)
      await dropRels(rels!, [rel])
      break
    }
    await unbindPivotCharts(pkg, sheetName, name, touched)
  }
  // a cache goes with the last PivotTable that reads it
  for (const pivot of await partsNamedBy(pkg, 'pivotTable')) {
    const used = await cacheOf(pivot)
    if (used) caches.delete(used)
  }
  const gone = (await relationshipsOf(pkg, WORKBOOK_RELS)).filter((rel) =>
    caches.has(names.target(WORKBOOK, rel.target) ?? ''),
  )
  if (gone.length > 0) await dropRels(WORKBOOK_RELS, gone)
  const ids = new Set(gone.map(({ id }) => id))
  const list = ['workbook', 'pivotCaches']
  const entries = xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, [...list, 'pivotCache'])
  const lost = entries.filter((entry) =>
    ids.has(attributeIn(entry, OFFICE_RELATIONSHIPS_NAMESPACES, 'id')),
  )
  const spans =
    lost.length < entries.length ? lost : xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, list)
  pkg.write(WORKBOOK, withoutSpans(workbookXml, spans))
  touched.add(WORKBOOK)
}
