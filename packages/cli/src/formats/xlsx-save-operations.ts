// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a CLI batch is
// classified with the gateway's SAVE_OPERATIONS, as the editor's save request is, and a
// value-changing batch (or a conversion from another format) leaves every formula without
// its cached value, in memory, before the one write of the output.
import {
  assembleWithJsZip,
  createBufferEntrySource,
  type CellEdit,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import {
  changesValues,
  FormulaResultsError,
  formulaResultsRemoved,
  type BatchCells,
  type CellRef,
  type SaveOperation,
} from '@gladoffice/xlsx-gateway/gateway/formula-results'
import { NonCanonicalPart } from '@gladoffice/xlsx-gateway/gateway/canonical-xml'
import { CliError, EXIT } from '../result'
import type { GatewayPayloads } from './xlsx-gateway-ops'

const some = (count: number, operation: SaveOperation): SaveOperation[] =>
  count ? [operation] : []

/**
 * Each gateway payload as the operations it holds. Keyed by every field, so a new payload
 * is a type error until it is classified. Hidden ranges, tab moves and baked cells reach
 * the writer as structural ops, the sheet plan and cell edits, classified there.
 */
const PAYLOAD_OPERATIONS: {
  readonly [Field in keyof GatewayPayloads]-?: (payloads: GatewayPayloads) => SaveOperation[]
} = {
  hyperlinkEdits: (g) => some(g.hyperlinkEdits.length, 'hyperlink'),
  noteStates: (g) => some(g.noteStates.length, 'note'),
  pageSetupStates: (g) => some(g.pageSetupStates.length, 'page-setup'),
  filterStates: (g) => some(g.filterStates.length, 'filter'),
  cfStates: (g) => some(g.cfStates.length, 'conditional-format'),
  dvStates: (g) => some(g.dvStates.length, 'data-validation'),
  definedNamesState: (g) => (g.definedNamesState ? ['defined-names'] : []),
  visualAdditions: (g) => some(g.visualAdditions.length, 'visual'),
  sheetProtections: (g) => some(g.sheetProtections.length, 'sheet-protection'),
  workbookProtectionState: (g) => (g.workbookProtectionState ? ['workbook-protection'] : []),
  tableAdditions: (g) => some(g.tableAdditions.length, 'add-table'),
  tableEdits: (g) => some(g.tableEdits.length, 'edit-table'),
  visualEdits: (g) => some(g.visualEdits.length, 'visual'),
  chartEdits: (g) => some(g.chartEdits.length, 'chart'),
  pivotAdditions: (g) => some(g.pivotAdditions.length, 'add-pivot'),
  sparklineAdditions: (g) => some(g.sparklineAdditions.length, 'sparkline'),
  hiddenOps: () => [],
  tabs: () => [],
  bakedCells: () => [],
  warnings: () => [],
}

/** The save operations of a CLI batch, as the editor's save request names them. */
export function cliSaveOperations(
  edits: readonly CellEdit[],
  structuralOps: readonly { readonly ops: readonly StructuralOp[] }[],
  plan: SheetEditPlan | undefined,
  gateway: GatewayPayloads,
): SaveOperation[] {
  const operations: SaveOperation[] = edits.map((edit) =>
    !edit.writeValue ? 'cell-format' : edit.cell.formula ? 'cell-formula' : 'cell-value',
  )
  for (const { ops } of structuralOps) for (const op of ops) operations.push(op.kind)
  if (plan) {
    operations.push(
      ...some(plan.renames.length, 'rename-sheet'),
      ...plan.additions.map((added): SaveOperation =>
        added.sourceSheetName ? 'duplicate-sheet' : 'add-sheet',
      ),
      ...some(plan.removals.length, 'remove-sheet'),
      ...some(plan.hiddenChanges?.length ?? 0, 'set-sheet-hidden'),
      ...(plan.orderChanged ? (['reorder-sheets'] as const) : []),
    )
  }
  for (const operations_ of Object.values(PAYLOAD_OPERATIONS))
    operations.push(...operations_(gateway))
  return operations
}

/**
 * What a CLI batch wrote and moved, by the file's original sheet names, for the removal of
 * former spills (spreadsheet.md, Former spills come from the original sheet). The batch's
 * payloads name sheets by their final names (the save renames first); the plan's renames
 * give each its original one back.
 */
export function batchCells(
  edits: readonly CellEdit[],
  structuralOps: readonly { readonly sheetName: string; readonly ops: readonly StructuralOp[] }[],
  plan?: SheetEditPlan,
): BatchCells {
  const renames = new Map((plan?.renames ?? []).map((r) => [r.sheetName, r.newName]))
  const originalOf = new Map((plan?.renames ?? []).map((r) => [r.newName, r.sheetName]))
  const original = (name: string) => originalOf.get(name) ?? name
  // a sheet the batch adds is addressed by its new name; a duplicate starts with its
  // source's ranges (Codex review 12)
  const added = new Map(
    (plan?.additions ?? []).map((addition) => [
      addition.name,
      {
        ...(addition.sourceSheetName === undefined
          ? {}
          : { source: original(addition.sourceSheetName) }),
        written: [] as CellRef[],
        structural: [] as StructuralOp[],
      },
    ]),
  )
  const written = new Map<string, CellRef[]>()
  const structural = new Map<string, StructuralOp[]>()
  for (const edit of edits) {
    if (!edit.writeValue) continue
    const cell = { row: edit.row, column: edit.column }
    const sheet = added.get(edit.sheetName)
    if (sheet) sheet.written.push(cell)
    else {
      let list = written.get(original(edit.sheetName))
      if (!list) written.set(original(edit.sheetName), (list = []))
      list.push(cell)
    }
  }
  for (const { sheetName, ops } of structuralOps) {
    const sheet = added.get(sheetName)
    if (sheet) sheet.structural.push(...ops)
    else {
      let list = structural.get(original(sheetName))
      if (!list) structural.set(original(sheetName), (list = []))
      list.push(...ops)
    }
  }
  return { written, structural, renames, added }
}

/** Whether a CLI batch changes anything formulas may read. */
export function batchChangesValues(...batch: Parameters<typeof cliSaveOperations>): boolean {
  return changesValues(cliSaveOperations(...batch))
}

/**
 * The workbook bytes with every formula left without its cached value and fullCalcOnLoad
 * set (the gateway's formulaResultsRemoved, the editor's rule); a part the pass cannot
 * process refuses the write, naming it.
 */
export async function withoutFormulaValues(
  bytes: Buffer,
  /** the workbook before the batch and what the batch wrote: former spills are read from it */
  before?: { bytes: Buffer; batch: BatchCells },
): Promise<{ bytes: Buffer; manual: boolean }> {
  let removed: Awaited<ReturnType<typeof formulaResultsRemoved>>
  try {
    removed = await formulaResultsRemoved(
      await createBufferEntrySource(bytes),
      before && (await createBufferEntrySource(before.bytes)),
      before?.batch,
    )
  } catch (error) {
    if (!(error instanceof FormulaResultsError) && !(error instanceof NonCanonicalPart)) throw error
    throw new CliError(EXIT.file, error.message, undefined, { reason: 'invalid_file' })
  }
  const { replaced, manual } = removed
  if (replaced.size === 0) return { bytes, manual }
  const assembled = await assembleWithJsZip(bytes, {
    replaced,
    added: new Map(),
    addedBinary: new Map(),
    removedEntries: [],
    addedEntries: [],
    touchedEntries: [...replaced.keys()],
  })
  return { bytes: assembled.buffer, manual }
}
