// SPDX-License-Identifier: Apache-2.0
// Takes PivotTables out of a workbook (docs/spec/sheets-agent.md, deletePivot), as a save of its own
// before the rest of the save, for which they were never there.
import {
  attributeIn,
  holdsRelationships,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  SPREADSHEETML_NAMESPACES,
  withoutSpans,
  xmlElements,
} from '@gladoffice/ooxml-repair/opc'
import { relsPathFor, type MutablePackage } from '../gateway/xlsx-drawing-add'
import type { EntrySource, MutationPlan } from '../gateway/xlsx-gateway'
import { applySlicerState, parseSlicerState, SLICER_CACHE_REL_TYPE } from '../gateway/xlsx-slicer'
import { dropDeleted } from './drop-deleted'
import { unbindPivotCharts } from './pivot-charts'
import { pivotOnCache } from './pivot-parts'
import { canonicalSource, overlaid, type Planned } from './save-hooks'
import {
  partsNamedBy,
  partsOfSheet,
  relationshipsOf,
  savedParts,
  workbookIndex,
  type SavePackage,
  type WorkbookReader,
} from './save-parts'

const WORKBOOK = 'xl/workbook.xml'
const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels'
const TIMELINE_CACHE = 'http://schemas.microsoft.com/office/2011/relationships/timelineCache'
const FILTER_NAMESPACES = [
  'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main',
  'http://schemas.microsoft.com/office/spreadsheetml/2010/11/main',
]

/** The PivotTable of a part: its sheet and name, and what each cache of `kind` says it filters. */
async function filteredBy(reader: WorkbookReader, pivot: string, kind: string) {
  for (const [sheet, sheetPath] of (await savedParts(reader)).sheets) {
    if (!(await partsOfSheet(reader, sheetPath, 'pivotTable')).has(pivot)) continue
    const at = (xml: string, ...path: string[]) => xmlElements(xml, SPREADSHEETML_NAMESPACES, path)
    const [root] = at(await reader.readText(pivot), 'pivotTableDefinition')
    const name = root?.attributes.get('name') ?? ''
    const tabId = at(await reader.readText(WORKBOOK), 'workbook', 'sheets', 'sheet')
      .find(({ attributes }) => attributes.get('name') === sheet)
      ?.attributes.get('sheetId')
    const caches = []
    for (const path of await partsNamedBy(reader, kind)) {
      const xml = await reader.readText(path)
      const all = ['slicerCacheDefinition', 'timelineCacheDefinition'].flatMap((cache) =>
        xmlElements(xml, FILTER_NAMESPACES, [cache, 'pivotTables', 'pivotTable']),
      )
      const own = all.filter(
        ({ attributes }) => attributes.get('name') === name && attributes.get('tabId') === tabId,
      )
      if (own.length === 0) continue
      caches.push({ path, rest: withoutSpans(xml, own), shared: own.length < all.length })
    }
    return { sheet, sheetPath, name, caches }
  }
  throw new Error(`The workbook has no PivotTable at ${pivot}.`)
}

/** Whether a timeline of the file filters the PivotTable of a part, which then cannot be deleted. */
export const hasTimeline = async (reader: WorkbookReader, pivot: string): Promise<boolean> =>
  (await filteredBy(reader, pivot, TIMELINE_CACHE)).caches.length > 0

async function dropRels(
  pkg: SavePackage,
  path: string,
  gone: readonly { start: number; end: number }[],
  touched: Set<string>,
) {
  const rest = withoutSpans(await pkg.readText(path), gone)
  if (holdsRelationships(rest)) pkg.write(path, rest)
  else pkg.remove(path)
  touched.add(path)
}

/** Takes out what leads to them; the parts nothing leads to any more go with the plan. */
async function unlink(
  pkg: SavePackage & MutablePackage,
  removals: readonly string[],
  touched: Set<string>,
): Promise<void> {
  const caches = new Set<string>()
  const { names } = await workbookIndex(pkg)
  for (const pivot of removals) {
    const { sheet, sheetPath, name, ...slicers } = await filteredBy(
      pkg,
      pivot,
      SLICER_CACHE_REL_TYPE,
    )
    if (await hasTimeline(pkg, pivot))
      throw new Error(`PivotTable "${name}" has a timeline; delete the timeline in Excel first.`)
    // as in Excel, a slicer goes with the last PivotTable it filters
    for (const { path, rest, shared } of slicers.caches) {
      if (shared) pkg.write(path, rest)
      else {
        const removed = (await parseSlicerState(pkg)).filter(({ cachePath }) => cachePath === path)
        const state = { slicers: [], removals: removed }
        pkg.write(
          WORKBOOK,
          await applySlicerState(pkg, state, await pkg.readText(WORKBOOK), touched),
        )
      }
      touched.add(path)
    }
    for (const cache of await partsOfSheet(pkg, pivot, 'pivotCacheDefinition')) caches.add(cache)
    const rels = names.find(relsPathFor(sheetPath))!
    const own = (await relationshipsOf(pkg, rels)).filter(
      (rel) => !rel.external && names.target(sheetPath, rel.target) === pivot,
    )
    await dropRels(pkg, rels, own, touched)
    await unbindPivotCharts(pkg, sheet, name, touched)
  }
  // a cache goes with the last PivotTable that reads it
  for (const cache of caches) if (await pivotOnCache(pkg, cache)) caches.delete(cache)
  const gone = (await relationshipsOf(pkg, WORKBOOK_RELS)).filter((rel) =>
    caches.has(names.target(WORKBOOK, rel.target) ?? ''),
  )
  if (gone.length > 0) await dropRels(pkg, WORKBOOK_RELS, gone, touched)
  const ids = new Set(gone.map(({ id }) => id))
  const xml = await pkg.readText(WORKBOOK)
  const list = ['workbook', 'pivotCaches']
  const entries = xmlElements(xml, SPREADSHEETML_NAMESPACES, [...list, 'pivotCache'])
  const lost = entries.filter((entry) =>
    ids.has(attributeIn(entry, OFFICE_RELATIONSHIPS_NAMESPACES, 'id')),
  )
  const all = lost.length === entries.length
  pkg.write(
    WORKBOOK,
    withoutSpans(xml, all ? xmlElements(xml, SPREADSHEETML_NAMESPACES, list) : lost),
  )
  touched.add(WORKBOOK)
}

/** The opened file without the PivotTables of these parts, for the rest of the save to start from,
 *  and that save's plan as one of the opened file. */
export async function withoutPivots(
  opened: EntrySource,
  removals: readonly string[],
  edit: (source: EntrySource) => Planned,
): Promise<{ source: EntrySource; joined: (plan: MutationPlan) => MutationPlan }> {
  if (removals.length === 0) return { source: opened, joined: (plan) => plan }
  const pkg = edit(canonicalSource(opened))
  const touched = new Set<string>()
  await unlink(pkg, removals, touched)
  await dropDeleted(pkg, opened, [], [], touched)
  const cut = pkg.toPlan(touched)
  const lost = new Set(cut.removedEntries)
  const joined = (plan: MutationPlan): MutationPlan => {
    const gone = new Set([...lost, ...plan.removedEntries])
    const replaced = new Map([...cut.replaced, ...plan.replaced])
    const added = new Map(plan.added)
    for (const path of plan.removedEntries) replaced.delete(path)
    // a new part may take the name of one that went; in the opened file it replaces that one
    for (const path of lost) {
      const text = added.get(path)
      if (text === undefined) continue
      added.delete(path)
      replaced.set(path, text)
      gone.delete(path)
    }
    return {
      ...plan,
      replaced,
      added,
      removedEntries: [...gone].sort(),
      addedEntries: plan.addedEntries.filter((path) => !lost.has(path)),
      touchedEntries: [...new Set([...touched, ...plan.touchedEntries])].sort(),
    }
  }
  return { source: overlaid(opened, cut.replaced, [], lost), joined }
}
