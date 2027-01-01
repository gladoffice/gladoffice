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
import { relsPathFor } from '../gateway/xlsx-drawing-add'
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

const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels'
const FILTER_CONTROLS = [
  'http://schemas.microsoft.com/office/2007/relationships/slicerCache',
  'http://schemas.microsoft.com/office/2011/relationships/timelineCache',
]

export async function removePivots(
  pkg: SavePackage,
  removals: readonly SheetPivotRemoval[],
  workbookXml: string,
  touched: Set<string>,
): Promise<string> {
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
  const filterControls = await partsNamedBy(pkg, ...FILTER_CONTROLS)
  const caches = new Set<string>()
  for (const { sheetName, name } of removals) {
    const sheet = await resolveWorksheetPath(pkg, sheetName)
    const rels = names.find(relsPathFor(sheet))
    for (const rel of rels ? await relationshipsOf(pkg, rels) : []) {
      const part = names.target(sheet, rel.target)
      if (officeRelationshipKind(rel.type) !== 'pivotTable' || part === undefined) continue
      if ((await nameOf(part)) !== name) continue
      for (const control of filterControls)
        if (
          [...(await pkg.readText(control)).matchAll(/<(?:\w+:)?pivotTable\b[^>]*>/g)].some(
            ([tag]) => tag.includes(` name="${name}"`),
          )
        )
          throw new Error(
            `PivotTable "${name}" is filtered by a slicer or timeline; delete that in Excel or GladOffice first.`,
          )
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
    caches.has(names.target('xl/workbook.xml', rel.target) ?? ''),
  )
  if (gone.length === 0) return workbookXml
  await dropRels(WORKBOOK_RELS, gone)
  const ids = new Set(gone.map(({ id }) => id))
  const entries = xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, [
    'workbook',
    'pivotCaches',
    'pivotCache',
  ])
  const lost = entries.filter((entry) =>
    ids.has(attributeIn(entry, OFFICE_RELATIONSHIPS_NAMESPACES, 'id')),
  )
  return withoutSpans(
    workbookXml,
    lost.length < entries.length
      ? lost
      : xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, ['workbook', 'pivotCaches']),
  )
}
