// SPDX-License-Identifier: Apache-2.0
// The parts a save reads and writes: their text in the spelling the engine's patterns take,
// and which part is which, by relationship and never by file name (docs/spec/editors/spreadsheet.md,
// Canonical parts).
import {
  addOverride,
  addRelationship,
  officeRelationshipKind,
  readOverrides,
  readRelationships,
  withoutSpans,
  type OpcRelationship,
} from '@gladoffice/ooxml-repair/opc'
import { parseRange } from '../domain/cell-address'
import { relsPathFor, resolveRelTarget } from '../gateway/xlsx-drawing-add'
import type { EntrySource } from '../gateway/xlsx-gateway'
import { normalizeOoxmlPartPrefix } from '../gateway/xlsx-namespace'
import {
  nextFreeRelationshipId,
  parseSheetElements,
  partPathForRels,
  SheetEditError,
  tableDisplayName,
  type SheetElement,
} from '../gateway/xlsx-sheets'
import { StructuralShiftError, type StructuralOp } from '../gateway/xlsx-structure'
import { canonicalKind, canonicalPart, NonCanonicalPart, packagePart } from './canonical-xml'
import { areaText, moveRange } from './move-references'
import { pivotBlock, splitsPivot } from './pivot-place'
import { moveSourceAreas } from './pivot-sources'
import { isLineMove, moveOf } from './sheet-positions'
import {
  FormulaResultsError,
  STORED_TWICE,
  workbookParts,
  type WorkbookParts,
} from './workbook-parts'
import { PartNames, removePartOverrides } from './xlsx-part-names'

/** `strict` false: a save that writes no values, which reads a part the canonical reader refuses. */
export type WorkbookReader = Pick<EntrySource, 'readText' | 'paths'> & { readonly strict?: boolean }
/** The package editor of xlsx-gateway.ts, as far as our code beside it uses it */
export interface SavePackage extends WorkbookReader {
  has(path: string): Promise<boolean>
  canPatch(path: string): Promise<boolean>
  containsText(path: string, needle: string): Promise<boolean>
  write(path: string, content: string): void
  remove(path: string): void
}

/**
 * GladOffice: a part as the save planner reads it. A worksheet in the canonical spelling;
 * the workbook and relationships parts canonical where they can be, else as the
 * namespace-aware writers take them (packagePart): with a comment or processing
 * instruction exactly as written, with only prefixes or defined names inside
 * mc:AlternateContent through the upstream prefix normalization; any other part through
 * that normalization. A part the canonical reader refuses goes through that normalization
 * too: the planner writes it as the writers always have, and only the values pass, which
 * runs when the save writes values, refuses it (docs/spec/editors/spreadsheet.md,
 * Canonical parts).
 */
export function savedPartText(raw: string, path: string, strict: boolean): string {
  try {
    const kind = canonicalKind(raw, path)
    if (kind === 'worksheet') return canonicalPart(raw, path)
    if (kind === undefined) return normalizeOoxmlPartPrefix(raw)
    const { text, kept } = packagePart(raw, path)
    return kept === 'markup' ? raw : kept === 'spelling' ? normalizeOoxmlPartPrefix(raw) : text
  } catch (error) {
    if (!strict && error instanceof NonCanonicalPart) return normalizeOoxmlPartPrefix(raw)
    throw error
  }
}

/// Part names compare without letter case (Open Packaging Conventions): a plan never
/// adds a part whose name differs from another part's only in case.
export function assertNoCaseCollisions(paths: readonly string[], added: ReadonlySet<string>): void {
  if (added.size === 0) return
  const spellings = new Map<string, Set<string>>()
  for (const path of paths) {
    const key = path.toLowerCase()
    spellings.set(key, (spellings.get(key) ?? new Set()).add(path))
  }
  for (const path of added) {
    const other = [...(spellings.get(path.toLowerCase()) ?? [])].find((name) => name !== path)
    if (other !== undefined)
      throw new Error(
        `The workbook has a part named ${other}, so ${path} cannot be added: part names ignore letter case.`,
      )
  }
}

/// GladOffice: each new part is sheet{k}.xml with the smallest k whose name, letter case
/// ignored, no entry of the package has, neither the part nor its relationships part (the
/// parts a save removes are still there); no number in another part's name is read
/// (Codex reviews 14 to 16)
export function newSheetPaths(paths: readonly string[], count: number): string[] {
  const taken = new Set(paths.map((path) => path.replace(/^\//, '').toLowerCase()))
  const partPaths: string[] = []
  for (let k = 1; partPaths.length < count; k++) {
    const path = `xl/worksheets/sheet${k}.xml`
    if (!taken.has(path) && !taken.has(`xl/worksheets/_rels/sheet${k}.xml.rels`))
      partPaths.push(path)
  }
  return partPaths
}

/// A part too large to read whole is scanned for the name in any letter case, in text
/// and attributes; a quoted name doubles its apostrophes, so the longest piece without
/// one is what the scan looks for. A hit means the part cannot be rewritten safely.
export async function mayReferenceSheet(
  pkg: SavePackage,
  path: string,
  sheetName: string,
): Promise<boolean> {
  const needle = sheetName
    .split("'")
    .reduce((longest, piece) => (piece.length > longest.length ? piece : longest), '')
  return needle === '' || (await pkg.containsText(path, needle))
}

interface WorkbookTarget {
  readonly id: string | undefined
  readonly type: string
  /// the part as the package stores it (part names ignore letter case)
  readonly path: string
  /// the relationship's span in the workbook relationships part
  readonly start: number
  readonly end: number
}
interface WorkbookIndex {
  readonly workbookXml: string
  readonly relsXml: string
  readonly sheets: ReadonlyMap<string, SheetElement>
  readonly targets: readonly WorkbookTarget[]
  readonly byId: ReadonlyMap<string, OpcRelationship>
  readonly names: PartNames
}
const workbookIndexes = new WeakMap<WorkbookReader, WorkbookIndex>()
const parsedRelationships = new WeakMap<
  WorkbookReader,
  Map<string, { readonly text: string; readonly rels: OpcRelationship[] }>
>()

/// The parts of Office's `kinds` a worksheet's relationships name (all without one), as stored.
export async function partsOfSheet(
  pkg: SavePackage,
  worksheetPath: string | undefined,
  ...kinds: string[]
): Promise<Set<string>> {
  const out = new Set<string>()
  if (worksheetPath === undefined) return out
  const names = new PartNames(await pkg.paths())
  const relsPath = names.find(relsPathFor(worksheetPath))
  for (const rel of relsPath === undefined ? [] : await relationshipsOf(pkg, relsPath)) {
    const kind = officeRelationshipKind(rel.type)
    if (rel.external || (kinds.length > 0 && !kinds.includes(kind ?? ''))) continue
    const part = names.target(worksheetPath, rel.target)
    if (part !== undefined) out.add(part)
  }
  return out
}

/** Whether lines move in a way a pivot's source on the sheet does not follow: all but inserted rows,
 *  and those too where a pivot stands on the sheet, as they could part it. */
export async function holdsPivotSources(
  pkg: SavePackage,
  path: string | undefined,
  ops: readonly StructuralOp[],
): Promise<boolean> {
  const lines = ops.filter(isLineMove)
  if (lines.some(({ kind }) => kind !== 'insert-rows')) return true
  return lines.length > 0 && (await partsOfSheet(pkg, path, 'pivotTable')).size > 0
}

/** Moves the areas that `caches` read on a sheet with the rows inserted there. Returns the caches
 *  still to be checked: all of them where no source may follow. One in `placed` is written by this
 *  save, with its final area. */
export async function movePivotSources(
  pkg: SavePackage,
  sheetPath: string | undefined,
  { sheetName, ops }: { readonly sheetName: string; readonly ops: readonly StructuralOp[] },
  caches: readonly string[],
  placed: readonly { readonly cachePath: string; readonly relayout?: unknown }[],
  touched: Set<string>,
): Promise<readonly string[]> {
  if (await holdsPivotSources(pkg, sheetPath, ops)) return caches
  for (const path of caches) {
    if (placed.some(({ cachePath, relayout }) => relayout && cachePath === path)) continue
    const xml = await pkg.readText(path)
    const moved = moveSourceAreas(xml, sheetName, ops)
    if (moved === xml) continue
    pkg.write(path, moved)
    touched.add(path)
  }
  return []
}

/// A pivot table goes with the cells it is written in and keeps its size, which its fields
/// decide: Excel writes it anew when it is refreshed.
export async function movePivots(
  pkg: SavePackage,
  worksheetPath: string,
  ops: readonly StructuralOp[],
  touched: Set<string>,
): Promise<void> {
  for (const path of await partsOfSheet(pkg, worksheetPath, 'pivotTable')) {
    const xml = await pkg.readText(path)
    const moved = ops.reduce((text, op) => {
      const move = moveOf(op, '')
      const ref = /<location\b[^>]*\bref="([^"]+)"/.exec(text)?.[1]
      if (!ref || !move) return text
      if (move.kind === 'insert' || move.kind === 'delete') {
        const block = pivotBlock(ref, text)
        const delta = move.kind === 'insert' ? move.count : -move.count
        if (splitsPivot(block, move.axis, move.at, delta))
          throw new StructuralShiftError(
            `Insert or delete outside the PivotTable at ${areaText(block)}.`,
          )
      }
      const start = moveRange(ref, '', move)
      if (!start || start === ref) return text
      const [was, now] = [parseRange(ref), parseRange(start)]
      const area = {
        ...now,
        endRow: now.startRow + was.endRow - was.startRow,
        endColumn: now.startColumn + was.endColumn - was.startColumn,
      }
      return text.replace(
        /(<location\b[^>]*\bref=")[^"]+/,
        (_, open: string) => open + areaText(area),
      )
    }, xml)
    if (moved === xml) continue
    pkg.write(path, moved)
    touched.add(path)
  }
}

/// The tables a worksheet's relationships name (stored part → table name), wherever and in
/// whatever capitals the table parts are stored.
export async function tablesOnSheet(
  pkg: SavePackage,
  worksheetPath: string | undefined,
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const part of await partsOfSheet(pkg, worksheetPath, 'table')) {
    const name = tableDisplayName(await pkg.readText(part))
    if (name !== undefined) out.set(part, name)
  }
  return out
}

/// A relationships part's relationships, parsed once per reader while its text is unchanged
/// (a save reads the workbook's for every lookup, chart discovery and the removal scans).
/// `known` is a reader that may have parsed the same text already.
export async function relationshipsOf(
  reader: WorkbookReader,
  path: string,
  known = reader,
): Promise<OpcRelationship[]> {
  const text = await reader.readText(path)
  let byPath = parsedRelationships.get(reader)
  if (!byPath) parsedRelationships.set(reader, (byPath = new Map()))
  const parsed = [byPath, parsedRelationships.get(known)].map((one) => one?.get(path))
  const entry = parsed.find((one) => one?.text === text) ?? { text, rels: readRelationships(text) }
  byPath.set(path, entry)
  return entry.rels
}

/// The workbook's sheets and relationships, parsed once per reader while neither part's
/// text changes (one save reads them for every sheet it touches).
export async function workbookIndex(reader: WorkbookReader): Promise<WorkbookIndex> {
  const workbookXml = await reader.readText('xl/workbook.xml')
  const relsXml = await reader.readText('xl/_rels/workbook.xml.rels')
  const cached = workbookIndexes.get(reader)
  if (cached?.workbookXml === workbookXml && cached.relsXml === relsXml) return cached
  const names = new PartNames(await reader.paths())
  const rels = await relationshipsOf(reader, 'xl/_rels/workbook.xml.rels')
  const targets: WorkbookTarget[] = []
  for (const rel of rels) {
    if (rel.external) continue
    let path = names.target('xl/workbook.xml', rel.target)
    try {
      // a target no entry has keeps its decoded name (a dangling chain still goes)
      path ??= resolveRelTarget('xl/workbook.xml', rel.target)
    } catch {
      // an unusable target names no part
    }
    if (path !== undefined)
      targets.push({ id: rel.id, type: rel.type, path, start: rel.start, end: rel.end })
  }
  const index: WorkbookIndex = {
    workbookXml,
    relsXml,
    sheets: new Map(parseSheetElements(workbookXml).map((sheet) => [sheet.name, sheet])),
    targets,
    byId: new Map(rels.flatMap((rel) => (rel.id === undefined ? [] : [[rel.id, rel]]))),
    names,
  }
  workbookIndexes.set(reader, index)
  return index
}

/// Every worksheet part the workbook's worksheet relationships name, as stored.
export async function worksheetPartPaths(reader: WorkbookReader): Promise<Set<string>> {
  const { targets } = await workbookIndex(reader)
  return new Set(
    targets
      .filter((rel) => officeRelationshipKind(rel.type) === 'worksheet')
      .map((rel) => rel.path),
  )
}

const CHART_EX = 'http://schemas.microsoft.com/office/2014/relationships/chartEx'
/// The kinds of parts beside the sheets that hold formulas; a linked text box is a drawing's.
export const FORMULA_PARTS = ['chart', CHART_EX, 'table', 'drawing', 'ctrlProp', 'connections']

/// Every part a relationship of Office's `kinds` (or of a full type) names from any
/// relationships part, as stored.
export async function partsNamedBy(
  pkg: SavePackage,
  ...kinds: readonly string[]
): Promise<Set<string>> {
  const paths = await pkg.paths()
  const names = new PartNames(paths)
  const named = new Set<string>()
  for (const relsPath of paths) {
    if (!/(^|\/)_rels\/[^/]*\.rels$/i.test(relsPath)) continue
    const owner = names.find(partPathForRels(relsPath)) ?? partPathForRels(relsPath)
    for (const rel of await relationshipsOf(pkg, relsPath)) {
      if (rel.external || !kinds.includes(officeRelationshipKind(rel.type) ?? rel.type)) continue
      const path = names.target(owner, rel.target)
      if (path !== undefined) named.add(path)
    }
  }
  return named
}

/// The calculation chain's relationship type, transitional and strict.
const CALC_CHAIN_TYPES = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/calcChain',
])

/// Drops the calculation chain: the part the workbook's calcChain relationship names (any
/// path, any letter case), with its content-type override and relationship. Only that
/// relationship type names the chain, never a file name, and a part another workbook
/// relationship also names (a worksheet stored under that name) is never the chain.
export async function dropCalcChain(pkg: SavePackage, touched: Set<string>) {
  const { targets } = await workbookIndex(pkg)
  const isChain = (type: string) => CALC_CHAIN_TYPES.has(type)
  const otherTargets = new Set(targets.filter((rel) => !isChain(rel.type)).map((rel) => rel.path))
  const chains = targets.filter((rel) => isChain(rel.type) && !otherTargets.has(rel.path))
  // nothing to drop: no content-types read (that part may be too large to materialise)
  if (chains.length === 0) return
  // exactly the entries the relationships resolved to: a part stored under the same name in
  // other capitals is another part and stays
  const wanted = new Set(chains.map((rel) => rel.path))
  const contentTypesPath = '[Content_Types].xml'
  const contentTypes = await pkg.readText(contentTypesPath)
  const paths = await pkg.paths()
  for (const path of wanted) if (await pkg.has(path)) pkg.remove(path)
  const strippedTypes = removePartOverrides(contentTypes, wanted, paths)
  if (strippedTypes !== contentTypes) {
    pkg.write(contentTypesPath, strippedTypes)
    touched.add(contentTypesPath)
  }
  // removed by the spans the index read them at (the same text): no second parse
  const workbookRelsPath = 'xl/_rels/workbook.xml.rels'
  const workbookRels = await pkg.readText(workbookRelsPath)
  const strippedRels = withoutSpans(workbookRels, chains)
  if (strippedRels !== workbookRels) {
    pkg.write(workbookRelsPath, strippedRels)
    touched.add(workbookRelsPath)
  }
}

// GladOffice: the one lookup every save path uses (workbook-parts.ts): the <sheet>'s id in
// the Office relationships namespace, a relationship of exactly a sheet type, through the
// canonical reader (Codex reviews 11 and 12). Built once per state of the workbook and its
// relationships, not once per sheet (Codex review 13).
const resolvedParts = new WeakMap<
  object,
  { workbook: string; relationships: string; parts: Promise<WorkbookParts> }
>()
export async function savedParts(reader: WorkbookReader): Promise<WorkbookParts> {
  // the memo's key; workbookParts itself finds both by the package's relationships
  const workbook = await reader.readText('xl/workbook.xml').catch(() => '')
  const relationships = await reader.readText('xl/_rels/workbook.xml.rels').catch(() => '')
  const known = resolvedParts.get(reader)
  if (known && known.workbook === workbook && known.relationships === relationships)
    return known.parts
  const parts = plannedParts(reader)
  resolvedParts.set(reader, { workbook, relationships, parts })
  return parts
}

/**
 * The parts as the save resolves them; where the strict resolver refuses the package's
 * relationships, as a read resolves them (the workbook at xl/workbook.xml), so a save that
 * writes no values goes through as the writers always took it and the values pass refuses
 * the rest. A part stored twice in different letter case refuses every save.
 */
export async function plannedParts(reader: WorkbookReader) {
  try {
    return await workbookParts(reader)
  } catch (error) {
    if (reader.strict !== false) throw error
    const ambiguous = error instanceof FormulaResultsError && error.why === STORED_TWICE
    if (ambiguous || !(error instanceof NonCanonicalPart || error instanceof FormulaResultsError))
      throw error
    return workbookParts(reader, { read: true })
  }
}

/**
 * A sheet's part for an edit: a worksheet, or a refusal naming the sheet; a chart, dialog
 * or macro sheet is edited by no write path (Codex review 14). `any` is for the removal of
 * a sheet, which takes every kind.
 */
export async function resolveWorksheetPath(
  reader: WorkbookReader,
  sheetName: string,
  kind: 'worksheet' | 'any' = 'worksheet',
): Promise<string> {
  const parts = await savedParts(reader)
  const part = parts.sheets.get(sheetName)
  if (part === undefined) throw new Error(`Sheet "${sheetName}" was not found in workbook.xml.`)
  const tab = parts.kinds.get(sheetName)
  if (kind === 'worksheet' && tab !== 'worksheet')
    throw new SheetEditError(
      tab === 'chartsheet'
        ? `"${sheetName}" is a chart sheet; its cells cannot be edited.`
        : `"${sheetName}" is a dialog or macro sheet; its cells cannot be edited or duplicated.`,
    )
  return part
}

/// A part the workbook relationship of Office's `kind` names, added with that relationship
/// (unless one is there) and its override (unless the part has one), each written by span.
export async function addWorkbookPart(
  pkg: SavePackage,
  touchedEntries: Set<string>,
  kind: string,
  target: string,
  contentType: string,
): Promise<void> {
  const relationshipsPath = 'xl/_rels/workbook.xml.rels'
  const relationships = await pkg.readText(relationshipsPath)
  const rels = await relationshipsOf(pkg, relationshipsPath)
  if (!rels.some((rel) => officeRelationshipKind(rel.type) === kind)) {
    pkg.write(
      relationshipsPath,
      addRelationship(relationships, {
        id: nextFreeRelationshipId(relationships),
        type: `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}`,
        target,
      }),
    )
    touchedEntries.add(relationshipsPath)
  }

  const contentTypesPath = '[Content_Types].xml'
  const contentTypes = await pkg.readText(contentTypesPath)
  const partName = `xl/${target}`.toLowerCase()
  if (
    !readOverrides(contentTypes).some((override) => override.partName.toLowerCase() === partName)
  ) {
    pkg.write(contentTypesPath, addOverride(contentTypes, `xl/${target}`, contentType))
    touchedEntries.add(contentTypesPath)
  }
}
