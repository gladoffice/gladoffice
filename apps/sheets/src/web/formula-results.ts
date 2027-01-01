// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>; a save that changes what formulas may read leaves
// every formula without its cached value and sets fullCalcOnLoad, through the gateway's
// classifier and functions the CLI uses too. A worksheet past the engine's entry limit is
// left as the planner wrote it; a part that cannot be processed fails the save.
import { MAX_ENTRY_BYTES, type XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  arrayRanges,
  changesValues as operationsChangeValues,
  FormulaResultsError,
  sheetStripOptions,
  withoutFormulaResults,
  workbookWithFullCalc,
  type Area,
  type BatchCells,
  type CellRef,
  type SaveOperation,
} from '@gladoffice/xlsx-gateway/glad/formula-results'
import { canonicalPart } from '@gladoffice/xlsx-gateway/glad/canonical-xml'
import { workbookParts } from '@gladoffice/xlsx-gateway/glad/workbook-parts'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { WorkbookSaveRequest } from '../shared/desktop-api'

type Client = Pick<XlsxWorkerClient, 'archiveManifest' | 'readEntries' | 'saveArchive'>
type Request = WorkbookSaveRequest

const some = (count: number | undefined, operation: SaveOperation) => (count ? [operation] : [])

/**
 * Each field of a save request as the operations it holds (the gateway's SAVE_OPERATIONS).
 * Keyed by every field, so a new field is a type error until it is classified.
 */
export const REQUEST_OPERATIONS: {
  readonly [Field in keyof Request]-?: (request: Request) => SaveOperation[]
} = {
  sessionId: () => [],
  mode: () => [],
  reopen: () => [],
  // the tab order rides with sheetOps, which name what changed
  sheetOrder: () => [],
  edits: (request) =>
    request.edits.map((edit) =>
      !edit.writeValue ? 'cell-format' : edit.formula ? 'cell-formula' : 'cell-value',
    ),
  // what stays as it is
  heldCells: () => [],
  bulkConstantFills: (request) => some(request.bulkConstantFills?.length, 'constant-fill'),
  structuralOps: (request) => request.structuralOps.map((op) => op.kind),
  sheetOps: (request) => request.sheetOps.map((op) => op.kind),
  chartEdits: (request) => some(request.chartEdits.length, 'chart'),
  visualEdits: (request) => some(request.visualEdits.length, 'visual'),
  visualAdditions: (request) => some(request.visualAdditions.length, 'visual'),
  tableGrowth: (request) => some(request.tableGrowth?.length, 'edit-table'),
  tableAdditions: (request) => some(request.tableAdditions.length, 'add-table'),
  pivotAdditions: (request) => some(request.pivotAdditions.length, 'add-pivot'),
  pivotRemovals: (request) => some(request.pivotRemovals?.length, 'delete-pivot'),
  pivotCacheRefreshPaths: (request) => some(request.pivotCacheRefreshPaths.length, 'refresh-pivot'),
  pivotRefreshUpdates: (request) => some(request.pivotRefreshUpdates.length, 'refresh-pivot'),
  filterStates: (request) => some(request.filterStates.length, 'filter'),
  hyperlinkEdits: (request) => some(request.hyperlinkEdits.length, 'hyperlink'),
  cfStates: (request) => some(request.cfStates.length, 'conditional-format'),
  dvStates: (request) => some(request.dvStates.length, 'data-validation'),
  pageSetupStates: (request) => some(request.pageSetupStates.length, 'page-setup'),
  noteStates: (request) => some(request.noteStates.length, 'note'),
  sheetProtections: (request) => some(request.sheetProtections.length, 'sheet-protection'),
  sparklineAdditions: (request) => some(request.sparklineAdditions.length, 'sparkline'),
  definedNamesState: (request) => (request.definedNamesState ? ['defined-names'] : []),
  themeState: (request) => (request.themeState ? ['theme'] : []),
  workbookProtectionState: (request) =>
    request.workbookProtectionState ? ['workbook-protection'] : [],
  protectedRangeStates: (request) => some(request.protectedRangeStates.length, 'protected-ranges'),
}

/** The operations of a save request. */
export function saveOperations(request: Request): SaveOperation[] {
  return Object.values(REQUEST_OPERATIONS).flatMap((operations) => operations(request))
}

/** Whether a save request changes anything formulas may read. */
export function changesValues(request: Request): boolean {
  return operationsChangeValues(saveOperations(request))
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/** The parts of an archive through the engine, each read whole only when it fits. */
/** `generated`: bytes GladOffice wrote, read without the checks for Office input */
async function archiveReader(client: Client, bytes: Uint8Array, generated: boolean) {
  const manifest = await client.archiveManifest(bytes, generated)
  const sizes = new Map(manifest.map((entry) => [entry.name, entry.uncompressedSize]))
  const readText = async (name: string) => {
    const [entry] = await client.readEntries(bytes, [name], generated)
    if (entry?.name !== name) throw new FormulaResultsError(name, 'could not be read')
    return decoder.decode(entry.bytes)
  }
  return { sizes, reader: { paths: async () => [...sizes.keys()], readText } }
}

/**
 * What a save request wrote and moved, by the session's original sheet names, for the
 * removal of former spills (spreadsheet.md, Former spills come from the original sheet).
 */
export function requestBatch(
  request: Request,
  sheetNames: ReadonlyMap<string, string>,
): BatchCells {
  const renames = new Map<string, string>()
  // the sheets the batch added, by id: their saved name and, for a duplicate, the original
  // name of the sheet it copies (save-plan.ts resolves them the same way)
  const addedById = new Map<string, { name: string; source?: string }>()
  for (const op of request.sheetOps) {
    if (op.kind === 'add-sheet') addedById.set(op.sheetId, { name: op.name })
    else if (op.kind === 'duplicate-sheet') {
      const source = sheetNames.get(op.sourceSheetId)
      addedById.set(op.sheetId, { name: op.name, ...(source === undefined ? {} : { source }) })
    } else if (op.kind === 'rename-sheet') {
      const name = sheetNames.get(op.sheetId)
      if (name !== undefined) renames.set(name, op.newName)
    } else if (op.kind === 'remove-sheet') addedById.delete(op.sheetId)
  }
  const written = new Map<string, CellRef[]>()
  const filled = new Map<string, Area[]>()
  const held = new Map<string, Area[]>()
  const structural = new Map<string, StructuralOp[]>()
  const added = new Map<
    string,
    {
      source?: string
      written: CellRef[]
      filled: Area[]
      held: Area[]
      structural: StructuralOp[]
    }
  >()
  for (const { name, source } of addedById.values())
    added.set(name, {
      ...(source === undefined ? {} : { source }),
      written: [],
      filled: [],
      held: [],
      structural: [],
    })
  /** the list of `sheetId`'s sheet under `key`, created once (no copies per item) */
  const listOf = <K extends 'written' | 'filled' | 'held' | 'structural'>(
    key: K,
    original: Map<string, (typeof added extends Map<string, infer A> ? A : never)[K]>,
    sheetId: string,
  ) => {
    const sheet = addedById.get(sheetId)
    if (sheet) return added.get(sheet.name)![key]
    const name = sheetNames.get(sheetId)
    if (name === undefined) return undefined
    let list = original.get(name)
    if (!list) original.set(name, (list = []))
    return list
  }
  for (const edit of request.edits)
    if (edit.writeValue)
      listOf('written', written, edit.sheetId)?.push({ row: edit.row, column: edit.column })
  const areaOf = (range: NonNullable<Request['heldCells']>[number]): Area => ({
    top: range.startRow,
    left: range.startColumn,
    bottom: range.endRow,
    right: range.endColumn,
  })
  for (const fill of request.bulkConstantFills ?? [])
    listOf('filled', filled, fill.sheetId)?.push(areaOf(fill))
  for (const cells of request.heldCells ?? [])
    listOf('held', held, cells.sheetId)?.push(areaOf(cells))
  for (const { sheetId, ...op } of request.structuralOps) {
    if (op.kind === 'move-range' && op.toSheet) {
      op.into = (op.into ?? [op.toSheet]).map((id) => {
        const name = sheetNames.get(id)!
        return addedById.get(id)?.name ?? renames.get(name) ?? name
      })
    }
    listOf('structural', structural, sheetId)?.push(op as StructuralOp)
  }
  return { written, filled, held, structural, renames, added }
}

/**
 * The saved bytes with every formula left without its cached value and fullCalcOnLoad set,
 * and, given the bytes the save started from and what it did, the cells of the original's
 * array ranges without theirs too (sheetStripOptions, the CLI's rule). A worksheet past the
 * engine's entry limit is left as the save planner wrote it, its stored values with it, as
 * before this feature: Excel recalculates it on open (fullCalcOnLoad; spreadsheet.md, Large
 * worksheets, Codex review 12). Throws FormulaResultsError or NonCanonicalPart when a part
 * cannot be processed. `generated` says `bytes` were written by GladOffice and
 * `originalGenerated` the same of `original` (the archive checks apply to Office input
 * only); `wholePartBytes` is for tests.
 */
export async function withoutFormulaValues(
  client: Client,
  bytes: Uint8Array,
  options: {
    wholePartBytes?: number
    original?: Uint8Array
    batch?: BatchCells
    generated?: boolean
    originalGenerated?: boolean
  } = {},
): Promise<Uint8Array> {
  const { wholePartBytes = MAX_ENTRY_BYTES, generated = false } = options
  const saved = await archiveReader(client, bytes, generated)
  const original =
    options.original &&
    (await archiveReader(client, options.original, options.originalGenerated ?? false))
  const large = (sizes: Map<string, number>, name: string) =>
    (sizes.get(name) ?? 0) > wholePartBytes
  // one index of the saved archive for the whole pass (Codex review 14)
  const now = await workbookParts(saved.reader)
  const { workbook } = now
  const plans = await sheetStripOptions(
    saved.reader,
    original?.reader,
    options.batch,
    original &&
      (async (part) =>
        large(original.sizes, part)
          ? []
          : arrayRanges(canonicalPart(await original.reader.readText(part), part))),
    now,
  )
  const replacements: { name: string; bytes: Uint8Array }[] = []
  for (const [sheet, strip] of plans) {
    if (large(saved.sizes, sheet)) continue
    const before = await saved.reader.readText(sheet)
    const after = withoutFormulaResults(before, sheet, strip)
    if (after !== before) replacements.push({ name: sheet, bytes: encoder.encode(after) })
  }
  const before = await saved.reader.readText(workbook)
  const after = workbookWithFullCalc(before, workbook)
  if (after !== before) replacements.push({ name: workbook, bytes: encoder.encode(after) })
  if (!replacements.length) return bytes
  return client.saveArchive(bytes, { replacements }, generated)
}
