// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>; a save that changes what formulas may read leaves
// every formula without its cached value and sets fullCalcOnLoad, through the gateway's
// classifier and functions the CLI uses too. A worksheet past the engine's entry limit is
// processed in bands of rows through the engine's row reader; a part that cannot be
// processed fails the save.
import { MAX_ENTRY_BYTES, type XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  arrayRanges,
  changesValues as operationsChangeValues,
  FormulaResultsError,
  formulaResultParts,
  formulaResultsStripper,
  sheetStripOptions,
  withoutFormulaResults,
  workbookWithFullCalc,
  type Area,
  type BatchCells,
  type CellRef,
  type SaveOperation,
  type StripOptions,
} from '@gladoffice/xlsx-gateway/gateway/formula-results'
import { canonicalPart, NonCanonicalPart } from '@gladoffice/xlsx-gateway/gateway/canonical-xml'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { WorkbookSaveRequest } from '../shared/desktop-api'

type Client = Pick<
  XlsxWorkerClient,
  'archiveManifest' | 'readEntries' | 'readSheetRows' | 'saveArchive'
>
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
  bulkConstantFills: (request) => some(request.bulkConstantFills?.length, 'constant-fill'),
  structuralOps: (request) => request.structuralOps.map((op) => op.kind),
  sheetOps: (request) => request.sheetOps.map((op) => op.kind),
  chartEdits: (request) => some(request.chartEdits.length, 'chart'),
  visualEdits: (request) => some(request.visualEdits.length, 'visual'),
  visualAdditions: (request) => some(request.visualAdditions.length, 'visual'),
  tableAdditions: (request) => some(request.tableAdditions.length, 'add-table'),
  pivotAdditions: (request) => some(request.pivotAdditions.length, 'add-pivot'),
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

/** The rows of a worksheet past the entry limit, read in bands of exactly those rows. */
async function* bands(client: Client, bytes: Uint8Array, name: string, bandRows: number) {
  const shape = await client.readSheetRows(bytes, name, [], true)
  const lastRow = Number(/[0-9]+$/.exec(shape.dimension)?.[0] ?? 0)
  let size = bandRows
  for (let first = 1; first <= lastRow;) {
    const last = Math.min(lastRow, first + size - 1)
    const wanted = Array.from({ length: last - first + 1 }, (_, index) => first + index)
    let band
    try {
      // only these rows: the planner's reads add every shared-formula row, which on a
      // sheet of many would make every band too large (Codex review 11)
      band = await client.readSheetRows(bytes, name, wanted, true)
    } catch (error) {
      // a band past the engine's allocation limit is read again in halves
      if (size > 1 && /allocation limit/.test(String(error))) {
        size = Math.ceil(size / 2)
        continue
      }
      throw new FormulaResultsError(name, 'could not be read')
    }
    yield band
    first = last + 1
  }
}

/** The array and data-table ranges of a worksheet past the entry limit, band by band. */
async function streamedRanges(client: Client, bytes: Uint8Array, name: string, bandRows: number) {
  const ranges: Area[] = []
  for await (const band of bands(client, bytes, name, bandRows)) {
    const xml = band.prefix.xml + band.rows.map((row) => row.xml).join('') + band.suffix.xml
    try {
      ranges.push(...arrayRanges(canonicalPart(xml, name)))
    } catch (error) {
      if (error instanceof NonCanonicalPart) throw error
      throw new FormulaResultsError(name, 'holds markup the save cannot read')
    }
  }
  return ranges
}

/** A worksheet past the entry limit without its formula results, as patches. */
async function streamedPatches(
  client: Client,
  bytes: Uint8Array,
  name: string,
  bandRows: number,
  options: StripOptions,
) {
  const strip = formulaResultsStripper({ ...options, part: name })
  const patches: { start: number; end: number; bytes: Uint8Array }[] = []
  for await (const band of bands(client, bytes, name, bandRows)) {
    for (const row of band.rows) {
      if (!row.xml) continue
      const doc = band.prefix.xml + row.xml + band.suffix.xml
      let stripped: string
      try {
        stripped = strip(doc)
      } catch (error) {
        if (error instanceof NonCanonicalPart) throw error
        throw new FormulaResultsError(name, 'holds markup the save cannot read')
      }
      const xml = stripped.slice(band.prefix.xml.length, stripped.length - band.suffix.xml.length)
      if (xml !== row.xml)
        patches.push({ start: row.start, end: row.end, bytes: encoder.encode(xml) })
    }
  }
  return patches.sort((a, b) => a.start - b.start)
}

/** The parts of an archive through the engine, each read whole only when it fits. */
async function archiveReader(client: Client, bytes: Uint8Array) {
  const manifest = await client.archiveManifest(bytes)
  const sizes = new Map(manifest.map((entry) => [entry.name, entry.uncompressedSize]))
  const readText = async (name: string) => {
    const [entry] = await client.readEntries(bytes, [name])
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
  const added = new Map<string, string>()
  const renames = new Map<string, string>()
  for (const op of request.sheetOps) {
    if (op.kind === 'add-sheet' || op.kind === 'duplicate-sheet') added.set(op.sheetId, op.name)
    else if (op.kind === 'rename-sheet') {
      const name = sheetNames.get(op.sheetId)
      if (name !== undefined) renames.set(name, op.newName)
    }
  }
  // a sheet the batch added has no original: its cells are keyed by no original name
  const nameOf = (sheetId: string) => (added.has(sheetId) ? undefined : sheetNames.get(sheetId))
  const push = <T>(map: Map<string, T[]>, sheetId: string, item: T) => {
    const name = nameOf(sheetId)
    if (name !== undefined) map.set(name, [...(map.get(name) ?? []), item])
  }
  const written = new Map<string, CellRef[]>()
  for (const edit of request.edits)
    if (edit.writeValue) push(written, edit.sheetId, { row: edit.row, column: edit.column })
  const filled = new Map<string, Area[]>()
  for (const fill of request.bulkConstantFills ?? [])
    push(filled, fill.sheetId, {
      top: fill.startRow,
      left: fill.startColumn,
      bottom: fill.endRow,
      right: fill.endColumn,
    })
  const structural = new Map<string, StructuralOp[]>()
  for (const { sheetId, ...op } of request.structuralOps)
    push(structural, sheetId, op as StructuralOp)
  return { written, filled, structural, renames }
}

/**
 * The saved bytes with every formula left without its cached value and fullCalcOnLoad set,
 * and, given the bytes the save started from and what it did, the cells of the original's
 * array ranges without theirs too (sheetStripOptions, the CLI's rule). Throws
 * FormulaResultsError or NonCanonicalPart when a part cannot be processed. The limits are
 * for tests.
 */
export async function withoutFormulaValues(
  client: Client,
  bytes: Uint8Array,
  options: {
    wholePartBytes?: number
    bandRows?: number
    original?: Uint8Array
    batch?: BatchCells
  } = {},
): Promise<Uint8Array> {
  const { wholePartBytes = MAX_ENTRY_BYTES, bandRows = 20_000 } = options
  const saved = await archiveReader(client, bytes)
  const original = options.original && (await archiveReader(client, options.original))
  const large = (sizes: Map<string, number>, name: string) =>
    (sizes.get(name) ?? 0) > wholePartBytes
  const { workbook } = await formulaResultParts(saved.reader)
  const plans = await sheetStripOptions(
    saved.reader,
    original?.reader,
    options.batch,
    original &&
      (async (part) =>
        large(original.sizes, part)
          ? streamedRanges(client, options.original!, part, bandRows)
          : arrayRanges(canonicalPart(await original.reader.readText(part), part))),
  )
  const replacements: { name: string; bytes: Uint8Array }[] = []
  const patches: { name: string; patches: { start: number; end: number; bytes: Uint8Array }[] }[] =
    []
  for (const [sheet, strip] of plans) {
    if (large(saved.sizes, sheet)) {
      const edits = await streamedPatches(client, bytes, sheet, bandRows, strip)
      if (edits.length) patches.push({ name: sheet, patches: edits })
      continue
    }
    const before = await saved.reader.readText(sheet)
    const after = withoutFormulaResults(before, sheet, strip)
    if (after !== before) replacements.push({ name: sheet, bytes: encoder.encode(after) })
  }
  const before = await saved.reader.readText(workbook)
  const after = workbookWithFullCalc(before, workbook)
  if (after !== before) replacements.push({ name: workbook, bytes: encoder.encode(after) })
  if (!replacements.length && !patches.length) return bytes
  return client.saveArchive(bytes, { replacements, ...(patches.length ? { patches } : {}) })
}
