// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>; a save that changes what formulas may read leaves
// every formula without its cached value and sets fullCalcOnLoad, through the gateway's
// classifier and functions the CLI uses too. A worksheet past the engine's entry limit is
// processed in bands of rows through the engine's row reader; a part that cannot be
// processed fails the save.
import { MAX_ENTRY_BYTES, type XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  changesValues as operationsChangeValues,
  FormulaResultsError,
  formulaResultParts,
  formulaResultsStripper,
  withoutFormulaResults,
  workbookWithFullCalc,
  type SaveOperation,
} from '@gladoffice/xlsx-gateway/gateway/formula-results'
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

/** Rows of a worksheet past the entry limit, read and written back in bands. */
async function streamedPatches(client: Client, bytes: Uint8Array, name: string, bandRows: number) {
  const strip = formulaResultsStripper()
  const shape = await client.readSheetRows(bytes, name, [])
  const lastRow = Number(/[0-9]+$/.exec(shape.dimension)?.[0] ?? 0)
  const patches: { start: number; end: number; bytes: Uint8Array }[] = []
  let size = bandRows
  for (let first = 1; first <= lastRow;) {
    const last = Math.min(lastRow, first + size - 1)
    const wanted = Array.from({ length: last - first + 1 }, (_, index) => first + index)
    let band
    try {
      band = await client.readSheetRows(bytes, name, wanted)
    } catch (error) {
      // a band past the engine's allocation limit is read again in halves
      if (size > 1 && /allocation limit/.test(String(error))) {
        size = Math.ceil(size / 2)
        continue
      }
      throw new FormulaResultsError(name, 'could not be read')
    }
    // shared-formula rows outside the band come along too; each row is taken in its band
    for (const row of band.rows) {
      if (row.row < first || row.row > last || !row.xml) continue
      const doc = band.prefix.xml + row.xml + band.suffix.xml
      let stripped: string
      try {
        stripped = strip(doc)
      } catch {
        throw new FormulaResultsError(name, 'holds markup the save cannot read')
      }
      const xml = stripped.slice(band.prefix.xml.length, stripped.length - band.suffix.xml.length)
      if (xml !== row.xml)
        patches.push({ start: row.start, end: row.end, bytes: encoder.encode(xml) })
    }
    first = last + 1
  }
  return patches.sort((a, b) => a.start - b.start)
}

/**
 * The saved bytes with every formula left without its cached value and fullCalcOnLoad set;
 * throws FormulaResultsError when a part cannot be processed. `limits` are for tests.
 */
export async function withoutFormulaValues(
  client: Client,
  bytes: Uint8Array,
  limits: { wholePartBytes?: number; bandRows?: number } = {},
): Promise<Uint8Array> {
  const { wholePartBytes = MAX_ENTRY_BYTES, bandRows = 20_000 } = limits
  const manifest = await client.archiveManifest(bytes)
  const sizes = new Map(manifest.map((entry) => [entry.name, entry.uncompressedSize]))
  const readText = async (name: string) => {
    const [entry] = await client.readEntries(bytes, [name])
    if (entry?.name !== name) throw new FormulaResultsError(name, 'could not be read')
    return decoder.decode(entry.bytes)
  }
  const { workbook, worksheets } = await formulaResultParts({
    paths: async () => [...sizes.keys()],
    readText,
  })
  const replacements: { name: string; bytes: Uint8Array }[] = []
  const patches: { name: string; patches: { start: number; end: number; bytes: Uint8Array }[] }[] =
    []
  for (const sheet of worksheets) {
    if ((sizes.get(sheet) ?? 0) > wholePartBytes) {
      const edits = await streamedPatches(client, bytes, sheet, bandRows)
      if (edits.length) patches.push({ name: sheet, patches: edits })
      continue
    }
    const before = await readText(sheet)
    const after = withoutFormulaResults(before, sheet)
    if (after !== before) replacements.push({ name: sheet, bytes: encoder.encode(after) })
  }
  const before = await readText(workbook)
  const after = workbookWithFullCalc(before, workbook)
  if (after !== before) replacements.push({ name: workbook, bytes: encoder.encode(after) })
  if (!replacements.length && !patches.length) return bytes
  return client.saveArchive(bytes, { replacements, ...(patches.length ? { patches } : {}) })
}
