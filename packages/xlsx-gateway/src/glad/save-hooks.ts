// SPDX-License-Identifier: Apache-2.0
// What a save does beyond upstream's planner, one call at a fixed place of planCellEditsToXlsx
// (docs/spec/editors/spreadsheet.md). The order of the calls is part of the file they write.
import { officeRelationshipKind, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { dropOldContent } from '@gladoffice/ooxml-repair/old-content'
import {
  buildWorksheetPartXml,
  applySheetPlanToWorkbookXml,
  parseSheetElements,
  SheetEditError,
  type SheetAllocation,
  type SheetEditPlan,
} from '../gateway/xlsx-sheets'
import type {
  CellEdit,
  EntrySource,
  MutationPlan,
  SheetCfState,
  SheetStructuralOps,
} from '../gateway/xlsx-gateway'
import * as parts from '../gateway/xlsx-drawing-add'
import {
  listTableColumns,
  parseTablePart,
  StructuralShiftError,
  type InsertedTableColumn,
  type StructuralOp,
} from '../gateway/xlsx-structure'
import { NonCanonicalPart } from './canonical-xml'
import { dropDeleted } from './drop-deleted'
import { keepFileFormats } from './file-formats'
import { moveSheetParts, receivedMappings } from './move-sheet'
import { PartNames } from './xlsx-part-names'
import { moveCells } from './move-cells'
import { settlePivotCharts } from './pivot-charts'
import { pivotCacheReadsFromTable } from './pivot-sources'
import { settlePivotSources } from './pivot-table-sources'
import { repairLists } from './repair-lists'
import {
  assertNoCaseCollisions,
  holdsPivotSources,
  newSheetPaths,
  partsOfSheet,
  relationshipsOf,
  resolveWorksheetPath,
  savedParts,
  savedPartText,
  tablesOnSheet,
  workbookIndex,
  worksheetPartPaths,
  type SavePackage,
} from './save-parts'
import { isCellMove, moveOf, runsOf, sheetsOf } from './sheet-positions'
import { applySheetRenames } from './sheet-renames'
import { syncTableHeaders, type WrittenCells } from './table-headers'
import { dropUnnamedPeople } from './threads'
import { sheetOrder, writesValues, type SaveRequest } from './writes-values'

const WORKBOOK = 'xl/workbook.xml'
const VIEW = 'http://schemas.microsoft.com/office/2019/04/relationships/namedSheetView'

export type Planned = SavePackage &
  parts.MutablePackage & {
    removedPaths(): readonly string[]
    toPlan(touched: ReadonlySet<string>): MutationPlan
  }

/** `strict` for a save that writes values: every part it reads is canonical or refused. */
export interface CanonicalSource extends EntrySource {
  readonly strict: boolean
}

/** The parts through the canonical reader (savedPartText), so that every text pattern of the
 *  planner sees one spelling, each prepared once. */
export function canonicalSource(source: EntrySource, strict = true): CanonicalSource {
  const prepared = new Map<string, string>()
  return {
    ...source,
    strict,
    readText: async (path) => {
      const known = prepared.get(path)
      if (known !== undefined) return known
      const text = savedPartText(await source.readText(path), path, strict)
      prepared.set(path, text)
      return text
    },
    releaseText: (path) => {
      prepared.delete(path)
      source.releaseText?.(path)
    },
    // a source that holds the parts in memory has no scan of its own
    containsText: async (path, needle) =>
      source.containsText
        ? source.containsText(path, needle)
        : (await source.readText(path)).includes(needle),
  }
}

/** A package as a plan leaves it, read as one that was opened. */
export const overlaid = (
  source: EntrySource,
  texts: ReadonlyMap<string, string>,
  added: readonly string[],
  lost: ReadonlySet<string> = new Set(),
): EntrySource => ({
  ...source,
  paths: async () => [...(await source.paths()).filter((path) => !lost.has(path)), ...added],
  has: async (path) => texts.has(path) || (!lost.has(path) && source.has(path)),
  readText: async (path) => texts.get(path) ?? source.readText(path),
  canPatch: async (path) => texts.has(path) || ((await source.canPatch?.(path)) ?? true),
  containsText: async (path, needle) =>
    !texts.has(path) && source.containsText
      ? source.containsText(path, needle)
      : (texts.get(path) ?? (await source.readText(path))).includes(needle),
})

export async function requestedSource(
  source: EntrySource,
  request: SaveRequest,
): Promise<CanonicalSource> {
  const originalOrder = request.sheetPlan === undefined ? [] : await sheetOrder(source)
  return canonicalSource(source, writesValues({ originalOrder, ...request }))
}

/** Before upstream's first phase: refusals, long lists, and the renames alone, on the file as it
 *  was opened. What follows names sheets by final names and never renames. */
export async function beforeSave(
  pkg: SavePackage,
  { sheetPlan }: SaveRequest,
  touched: Set<string>,
): Promise<void> {
  // the planner edits the workbook at its usual path (Codex review 12)
  const { workbook } = await savedParts(pkg)
  if (workbook !== WORKBOOK)
    throw new NonCanonicalPart(workbook, 'a workbook stored away from xl/workbook.xml')
  // on every sheet, before one is renamed or copied; only one the scan finds is read
  for (const path of await worksheetPartPaths(pkg)) {
    if (!(await pkg.has(path)) || !(await pkg.canPatch(path))) continue
    if (!(await pkg.containsText(path, '"[""'))) continue
    pkg.write(path, repairLists(await pkg.readText(path)))
    touched.add(path)
  }
  if (sheetPlan && sheetPlan.renames.length > 0) await applySheetRenames(pkg, sheetPlan, touched)
}

/** Once the added sheets are there: the parts a sheet of this save alone passes through
 *  (`paths` learns them), and the package later edits are compared with. A copied sheet's parts
 *  are compared with the copy before any edit, not with nothing. */
export async function afterCopies(
  pkg: Planned,
  given: EntrySource,
  source: EntrySource,
  plan: SheetEditPlan | undefined,
  additions: readonly SheetAllocation[],
  paths: Map<string, string>,
): Promise<{ readonly before: EntrySource; readonly passing: readonly string[] }> {
  let before = given
  if (plan?.additions.some((one) => one.sourceSheetName)) {
    const { replaced, added } = pkg.toPlan(new Set())
    const xml = await pkg.readText(WORKBOOK)
    const order = [...parseSheetElements(xml), ...additions].map(({ name }) => name)
    const copied = { ...plan, removals: [], hiddenChanges: [], order }
    const texts = new Map([...replaced, ...added])
    texts.set(WORKBOOK, applySheetPlanToWorkbookXml(xml, copied, additions))
    before = overlaid(source, texts, [...added.keys()])
  }
  const passing = newSheetPaths(await pkg.paths(), plan?.passing?.length ?? 0)
  for (const [index, { name, sourceSheetName: from }] of (plan?.passing ?? []).entries()) {
    const path = passing[index]!
    const xml = from && (await pkg.readText(await resolveWorksheetPath(pkg, from)))
    const cells = xml && /<sheetData\b[^>]*>[\s\S]*<\/sheetData>/.exec(xml)?.[0]
    pkg.add(
      path,
      buildWorksheetPartXml().replace('<sheetData/>', (none) => cells || none),
    )
    paths.set(name, path)
  }
  return { before, passing }
}

/** One structural entry, before upstream moves its lines: refuses where a pivot reads one of the
 *  sheet's tables by name, and moves cells that move by themselves. Returns the sheets whose own
 *  text is done and the operations left for upstream. */
export async function applyEntry(
  pkg: SavePackage,
  xmls: Map<string, string>,
  path: string | undefined,
  { sheetName, ops }: { readonly sheetName: string; readonly ops: readonly StructuralOp[] },
  pivotCaches: readonly string[],
): Promise<{ readonly done: readonly string[]; readonly lines: readonly StructuralOp[] }> {
  if (pivotCaches.length > 0 && holdsPivotSources(ops)) {
    const names = [...(await tablesOnSheet(pkg, path)).values()]
    const tables = new Set(names.map((name) => name.toLowerCase()))
    for (const cache of pivotCaches)
      if (pivotCacheReadsFromTable(await pkg.readText(cache), tables))
        throw new StructuralShiftError(
          `A pivot table reads its source data from "${sheetName}" — ` +
            'row/column changes there cannot be saved.',
        )
  }
  const [first] = ops
  if (!first || !isCellMove(first)) return { done: [sheetName], lines: ops }
  const tables = []
  for (const [part, name] of await tablesOnSheet(pkg, path))
    tables.push({ name, range: parseTablePart(await pkg.readText(part)) })
  return { done: moveCells(xmls, sheetName, first, tables), lines: [] }
}

/** A chart sheet holds one chart and no cells, nor has an Excel 5 dialog sheet any; both are kept
 *  as the parts they are. */
export function assertHasCells(xml: string, sheetName: string): void {
  const kind = /<(?:\w+:)?(chart|dialog)sheet[\s>/]/.exec(xml)?.[1]
  if (kind)
    throw new SheetEditError(`"${sheetName}" is a ${kind} sheet; its cells cannot be edited.`)
}

/** Each sheet's conditional formats as the file has them now, written once its cells are. */
export const formatWriters = (states: readonly SheetCfState[], xmls: Map<string, string>) =>
  states.map((state) => [state.sheetName, keepFileFormats(state, xmls)] as const)

/** The header cells of the columns a table gained, where they are now. */
export function insertedHeaders(tableXml: string, inserted: readonly InsertedTableColumn[]) {
  const { headerRows, startRow, startColumn } = parseTablePart(tableXml)
  const places = listTableColumns(tableXml).map(({ id }) => id)
  const columns = inserted.flatMap((column) => {
    const place = places.indexOf(column.id)
    return place < 0 ? [] : [{ ...column, column: startColumn + place }]
  })
  return [{ headerRow: headerRows > 0 ? startRow : null, columns }]
}

/** Moves XML mappings and sheet views, then syncs table headers and their defined names. */
export async function afterCells(
  pkg: Planned,
  given: EntrySource,
  structuralOps: readonly SheetStructuralOps[],
  worksheetPaths: ReadonlyMap<string, string>,
  edits: ReadonlyMap<string, readonly CellEdit[]>,
  fills: ReadonlyMap<string, WrittenCells['fills']>,
  touched: Set<string>,
  /** the names of the tables this save adds */
  made: ReadonlySet<string>,
): Promise<(workbookXml: string) => string> {
  const sheets = [...worksheetPaths].map(([name, path]) => ({
    path,
    edits: edits.get(name) ?? [],
    fills: fills.get(name) ?? [],
    moved: structuralOps.some(
      (entry) => entry.ops.some(isCellMove) && sheetsOf(entry).includes(name),
    ),
  }))
  let { names } = await workbookIndex(pkg)
  for (const { sheetName, ops } of runsOf(structuralOps)) {
    const sheet = worksheetPaths.get(sheetName)!
    const rels = names.find(parts.relsPathFor(sheet))
    if (!rels) continue
    const moves = ops.map((op) => moveOf(op, sheetName)).filter((move) => move !== null)
    for (const rel of await relationshipsOf(pkg, rels)) {
      if (rel.external) continue
      const cells = officeRelationshipKind(rel.type) === 'tableSingleCells'
      if (!cells && rel.type !== VIEW) continue
      const part = names.target(sheet, rel.target)!
      const xml = await pkg.readText(part)
      const moved = moves.reduce((text, move) => moveSheetParts(text, sheetName, move), xml)
      if (moved === xml) continue
      const empty = cells && !/<(?:\w+:)?singleXmlCell\b/.test(moved)
      const path = empty ? rels : part
      pkg.write(path, empty ? withoutSpans(await pkg.readText(rels), [rel]) : moved)
      touched.add(path)
      const move = moves[0]!
      if (!cells || move.kind !== 'block' || move.toSheet === sheetName) continue
      const dest = worksheetPaths.get(move.toSheet)!
      const [existing] = await partsOfSheet(pkg, dest, 'tableSingleCells')
      let target = existing ?? part
      const received = receivedMappings(xml, existing && (await pkg.readText(existing)), move)
      if (existing || empty) pkg.write(target, received)
      else {
        target = await parts.allocatePartPath(pkg, 'xl/tables/singleCells', '.xml')
        pkg.add(target, received)
        const type =
          'application/vnd.openxmlformats-officedocument.spreadsheetml.tableSingleCells+xml'
        await parts.registerContentTypeOverride(pkg, target, type, touched)
      }
      touched.add(target)
      if (!existing) {
        const to = names.find(parts.relsPathFor(dest)) ?? parts.relsPathFor(dest)
        await parts.appendRelationship(pkg, to, rel.type, parts.relativeTarget(dest, target))
        touched.add(to)
        names = new PartNames(await pkg.paths())
      }
    }
  }
  return syncTableHeaders(pkg, given, sheets, touched, made)
}

/** What Office wrote beside the content about the content; before upstream edits links, as a save
 *  that only gives a link another target leaves it. */
export async function dropOld(pkg: SavePackage, touched: Set<string>): Promise<void> {
  if (touched.size === 0) return
  const parts = {
    read: async (path: string) => ((await pkg.has(path)) ? pkg.readText(path) : undefined),
    write: (path: string, xml: string) => {
      pkg.write(path, xml)
      touched.add(path)
    },
    remove: async (path: string) => {
      if (await pkg.has(path)) pkg.remove(path)
    },
  }
  await dropOldContent(parts, 'xlsx')
}

/** The end: people no comment names, what the save made unreachable, and the plan, unless a part it
 *  adds differs from another only in letter case. */
export async function afterSave(
  pkg: Planned,
  before: EntrySource,
  refreshedPivots: readonly string[],
  structuralOps: readonly SheetStructuralOps[],
  touched: Set<string>,
): Promise<MutationPlan> {
  await dropUnnamedPeople(pkg, touched)
  await settlePivotSources(pkg, before, structuralOps, touched)
  await settlePivotCharts(pkg, before, touched)
  await dropDeleted(pkg, before, refreshedPivots, structuralOps, touched)
  const plan = pkg.toPlan(touched)
  assertNoCaseCollisions(await pkg.paths(), new Set(plan.addedEntries))
  return plan
}
