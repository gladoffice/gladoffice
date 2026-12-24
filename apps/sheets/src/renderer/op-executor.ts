// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Applies a planned batch of workbook operations to the live Univer workbook:
 * prechecks, one undo item per batch, per-op facade calls and journal
 * records. Extracted from App.tsx so ribbon actions can run the same ops the
 * AI proposes; every function receives its App-scope context explicitly.
 * The ops themselves live in op-executor/.
 */
import { IUniverInstanceService } from '@univerjs/core'
import { beginUndoBatch } from './undo-batch'
import { columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { ChangePlan, ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { journalSize, recordNeutralStyleRange } from './edit-journal'
import type { WorkbookStyleEdit } from '../shared/desktop-api'
import { buildLazyChangePlan } from './lazy-plan'
import { t } from './i18n/locale'
import { typedCellAt } from './text-to-columns'
import {
  type StreamedRefSheet,
  streamedRefSheetList,
  collectStreamedFormulaPrecedents,
} from './plan-operations'
import { structuralDeleteFormulaError, type DeleteSpanError } from './structural-delete-formulas'
import {
  type LazyWorkbookState,
  type ActiveWorkbook,
  type UniverWorksheet,
  aiBulkUndoGate,
} from './univer-state'
import {
  measureImage,
  lazyWorkbookCellReader,
  workbookStructureLocked,
  pinStreamedPrecedents,
  applyFormatPatchToRange,
  pushVisualUndo,
  topUndoElement,
} from './univer-sync'
import type {
  PlannedOp,
  LoadedImage,
  OpExecutorContext,
  ApplyPlanOptions,
  OpRun,
} from './op-executor/types'
import { executeOp } from './op-executor/execute-op'

const SHEET_LIFECYCLE_OPS = new Set([
  'add_sheet',
  'delete_sheet',
  'duplicate_sheet',
  'move_sheet',
  'set_sheet_hidden',
  'rename_sheet',
])

/**
 * Image bytes load BEFORE any drift check and the (synchronous) mutation
 * loop, so a slow disk read can never interleave with edits.
 */
async function prefetchOpImages(
  ops: readonly PlannedOp[],
  provided?: ReadonlyMap<string, LoadedImage>,
): Promise<Map<string, LoadedImage>> {
  const imageData = new Map<string, LoadedImage>(provided)
  for (const op of ops) {
    if (op.op !== 'add_image' || imageData.has(op.path)) continue
    // Remote images are never fetched; a path names a run attachment.
    if (/^(https?|file):\/\//i.test(op.path)) throw new Error(t('appCannotReadImage'))
    const image = await window.desktopApi.readLocalImage({ path: op.path })
    const dataUrl = `data:${image.mediaType};base64,${image.base64}`
    const mediaType = image.mediaType
    const size = await measureImage(dataUrl)
    imageData.set(op.path, { dataUrl, mediaType, ...size })
  }
  return imageData
}

/**
 * Names the formula a batch's first row/column-shifting delete would strand,
 * so the caller rejects before ANY op runs (the save-time guard would otherwise abort at
 * ⌘S). Only the FIRST shifting op is checked: pre-batch formula texts are
 * exact for it, while any later delete sees coordinates an earlier shift
 * already moved (a stale check would false-reject); those keep the save-time
 * guard as the backstop. Table row/column deletes are whole-sheet deletes
 * underneath, so they translate to the same span check.
 */
export async function precheckStructuralDeletes(
  state: LazyWorkbookState,
  workbook: ActiveWorkbook,
  ops: readonly PlannedOp[],
): Promise<DeleteSpanError | null> {
  const deleteSpanOf = (
    op: PlannedOp,
  ):
    | { op: 'delete_rows'; sheetId: string; row: number; count: number }
    | { op: 'delete_cols'; sheetId: string; column: string; count: number }
    | 'shifts'
    | null => {
    if (op.op === 'delete_rows' || op.op === 'delete_cols') return op
    if (op.op === 'delete_table_row' || op.op === 'delete_table_column') {
      const entry = state.editJournal.tableAdds.find(
        (table) =>
          table.sheetId === op.sheetId && table.name.toLowerCase() === op.tableName.toLowerCase(),
      )
      if (!entry) return 'shifts'
      // mirrors applyAiTableRowDelete/applyAiTableColumnDelete addressing
      return op.op === 'delete_table_row'
        ? {
            op: 'delete_rows',
            sheetId: op.sheetId,
            row: entry.area.startRow + op.row + 1,
            count: op.count ?? 1,
          }
        : {
            op: 'delete_cols',
            sheetId: op.sheetId,
            column: columnLabel(entry.area.startColumn + op.column - 1),
            count: op.count ?? 1,
          }
    }
    if (
      op.op === 'insert_rows' ||
      op.op === 'insert_cols' ||
      op.op === 'add_table_row' ||
      op.op === 'add_table_column' ||
      op.op === 'insert_cells' ||
      op.op === 'delete_cells' ||
      op.op === 'subtotal'
    ) {
      return 'shifts'
    }
    return null
  }
  for (const op of ops) {
    const translated = deleteSpanOf(op)
    if (translated === null) continue
    if (translated !== 'shifts') {
      const spanError = await structuralDeleteFormulaError(state, workbook, translated)
      if (spanError) return spanError
    }
    break
  }
  return null
}

/** Wraps ops the UI built (ribbon, dialogs) into the plan shape the AI path applies. */
export function planFromOps(
  ops: readonly WorkbookOperation[],
  workbook: ActiveWorkbook,
  summary: string,
): ChangePlan {
  return buildLazyChangePlan(
    {
      dslVersion: 1,
      transactionId: `ui-${Date.now().toString(36)}`,
      baseRevision: 0,
      summary,
      operations: [...ops],
    },
    lazyWorkbookCellReader(workbook),
    (id) => {
      const sheet = workbook.getSheetBySheetId(id)
      if (!sheet) throw new Error(`Unknown sheet: ${id}`)
      return sheet.getSheetName()
    },
  )
}

/** Cell protection has no Univer model: it goes to the journal, with an undo step of its own. */
function journalCellProtection(
  ctx: OpExecutorContext,
  change: ChangePlan['formatChanges'][number],
): void {
  const { locked, hidden } = change.format
  if (locked === undefined && hidden === undefined) return
  // the DSL caps the range at 10,000 cells before anything applies
  const bounds = parseRange(change.range)
  const delta: WorkbookStyleEdit = {
    ...(locked === undefined ? {} : { protectionLocked: locked }),
    ...(hidden === undefined ? {} : { protectionHidden: hidden }),
  }
  const { state, runtime, setPendingEdits } = ctx
  const record = () => recordNeutralStyleRange(state.editJournal, change.sheetId, bounds, delta)
  const restore = record()
  const settle = () => setPendingEdits(journalSize(state.editJournal))
  pushVisualUndo(runtime, {
    undo: () => {
      restore()
      settle()
    },
    redo: () => {
      record()
      settle()
    },
  })
  settle()
}

/**
 * Applies a plan: prechecks, then every operation inside one undo batch —
 * range/structural ops first (so inserts establish the final coordinate
 * space), then cell, format and rename changes.
 */
let applyQueue: Promise<void> = Promise.resolve()

export function applyChangePlan(
  plan: ChangePlan,
  ctx: OpExecutorContext,
  options: ApplyPlanOptions = {},
): Promise<ApplyOutcome> {
  // One apply at a time: the undo batch and aiBulkUndoGate are not reentrant,
  // and the async prechecks yield — a ribbon click landing during an AI apply
  // (or a second click during a delete precheck) must wait its turn.
  const run = applyQueue.then(() => applyChangePlanNow(plan, ctx, options))
  applyQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function applyChangePlanNow(
  plan: ChangePlan,
  ctx: OpExecutorContext,
  options: ApplyPlanOptions,
): Promise<ApplyOutcome> {
  const { runtime, workbook, state, lazyWorkbookRef, setMessage, setPendingEdits } = ctx
  const plannedOps = plan.structuralChanges.map((structural) => structural.op)
  const notices: string[] = []
  let imageData: Map<string, LoadedImage>
  try {
    imageData = await prefetchOpImages(plannedOps, options.images)
    const spanError = await precheckStructuralDeletes(state, workbook, plannedOps)
    if (spanError)
      throw new Error(
        options.userFacing
          ? `${t('appDeleteSpanFormulas')} (${spanError.cell})`
          : spanError.message,
      )
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : t('appCannotReadImage')
    setMessage(reason)
    return { ok: false, reason }
  }
  try {
    options.agentGuard?.assertCurrent()
  } catch {
    return { ok: false, reason: 'The workbook request is no longer current.' }
  }
  const stale = options.verifyBeforeApply?.()
  if (stale) return stale
  const undoBatch = beginUndoBatch(runtime)
  let anyApplied = false
  /** the history as the batch's own last write left it: another one, after a wait, is the person's */
  const history = () => [aiBulkUndoGate.pushed, topUndoElement(runtime)]
  let own = history()
  let edited = false
  try {
    // Structural and layout changes go through the same facade commands as
    // the ribbon, so BeforeCommandExecute gating and the edit journal apply.
    // Every operation routes to its own sheetId — the active sheet at
    // propose time has no special role.
    const sheetById = (id: string): UniverWorksheet => {
      const found = workbook.getSheetBySheetId(id)
      if (!found) throw new Error(`Unknown sheet: ${id}`)
      return found
    }
    // Range operations execute before cellChanges so structural inserts
    // establish the final coordinate space first. A fill source can itself
    // be one of those pending cell changes (for example CT2="north"
    // followed by fill CT2:CT88588), so make the previewed after-value
    // available before it has landed in Univer or the journal.
    const plannedCellContents = new Map<
      string,
      { value: string | number | boolean | null; formula: string | null }
    >()
    for (const change of plan.cellChanges) {
      const cell = parseRange(change.address)
      if (cell.startRow !== cell.endRow || cell.startColumn !== cell.endColumn) continue
      plannedCellContents.set(`${change.sheetId}:${cell.startRow}:${cell.startColumn}`, {
        value: change.after.value,
        formula: change.after.formula ?? null,
      })
    }
    const run: OpRun = {
      ctx,
      workbook,
      sheetById,
      plannedOps,
      plannedCellContents,
      imageData,
      notices,
      markApplied: () => {
        anyApplied = true
        own = history()
      },
      assertCurrent() {
        if (!options.agentGuard) return
        edited ||= history().some((part, index) => part !== own[index])
        if (edited) throw new Error('The user edited the workbook while this change was waiting.')
        options.agentGuard.assertCurrent()
      },
      userFacing: options.userFacing ?? false,
    }
    // Checked for the whole batch BEFORE anything applies — a mid-loop
    // throw would leave earlier ops committed.
    if (workbookStructureLocked(state) && plannedOps.some((op) => SHEET_LIFECYCLE_OPS.has(op.op))) {
      throw new Error(t('appWorkbookStructureLocked'))
    }
    for (const op of plannedOps) {
      run.assertCurrent()
      await executeOp(op, run)
    }
    setPendingEdits(journalSize(state.editJournal))
    // Streaming mode: formulas in this batch may reference file cells the
    // engine does not hold — load & pin them first so the formulas compute
    // correctly and survive eviction (propose checked the session budget).
    if (!state.formulaMode) {
      const streamedNeeds = new Map<string, Set<number>>()
      let refSheets: StreamedRefSheet[] | undefined
      for (const change of plan.cellChanges) {
        if (!change.after.formula) continue
        refSheets ??= streamedRefSheetList(state, workbook)
        collectStreamedFormulaPrecedents(
          change.after.formula,
          change.sheetId,
          refSheets,
          streamedNeeds,
          state.closure.pinned,
        )
      }
      if (
        streamedNeeds.size > 0 &&
        !(await pinStreamedPrecedents(runtime, lazyWorkbookRef, streamedNeeds))
      ) {
        throw new Error(
          'The cells referenced by the formulas could not be loaded from the streamed workbook — ' +
            'the formulas were not written; retry in a moment.',
        )
      }
    }
    for (const change of plan.cellChanges) {
      run.assertCurrent()
      const sheet = sheetById(change.sheetId)
      const range = sheet.getRange(change.address)
      if (change.after.formula) range.setFormula(change.after.formula)
      else if (change.after.value === null) range.clearContent()
      else {
        // Explicit f/si null mirrors the cell editor: overwriting a formula
        // cell with a value must clear the formula (in Univer and journal).
        // A rich-text target also needs p cleared, or setValues merges and
        // the old document keeps rendering over the new value.
        const wasRich = range.getCellDatas()[0]?.[0]?.p != null
        const { value } = change.after
        const cell =
          change.typed && typeof value === 'string'
            ? typedCellAt(
                sheet,
                range.getRow(),
                range.getColumn(),
                value,
                state.file.date1904 === true,
              )
            : { v: value }
        range.setValues([[{ ...cell, f: null, si: null, ...(wasRich && { p: null }) }]])
      }
      run.markApplied()
    }
    // Same facade setters as the ribbon, so the edit journal records them
    // (indent included — it lands as a pd patch in set-range-values).
    for (const formatChange of plan.formatChanges) {
      run.assertCurrent()
      const range = sheetById(formatChange.sheetId).getRange(formatChange.range)
      applyFormatPatchToRange(range, formatChange.format)
      journalCellProtection(ctx, formatChange)
      run.markApplied()
    }
    for (const rename of plan.sheetRenames) {
      run.assertCurrent()
      sheetById(rename.sheetId).setName(rename.after)
      run.markApplied()
    }
    if (options.successMessage !== null) {
      setMessage(options.successMessage ?? t('appAppliedJournaled'))
    }
    undoBatch.settle()
    if (aiBulkUndoGate.dropped) {
      notices.push(
        'this change is too large for the undo history — the [Undo] button and ⌘Z will not revert it',
      )
    }
    return notices.length > 0 ? { ok: true, notices } : { ok: true }
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : t('appApplyTxFailed')
    setMessage(reason)
    // Settle here, not just in finally: the return value is computed first,
    // and a budget-dropped batch must not advertise the ⌘Z rollback.
    undoBatch.settle()
    // An AI plan is all or nothing: undo the part that landed, so the model never
    // works on a half-applied batch (docs/spec/sheets-agent.md, Edits and undo); not over an
    // edit of the person's, which joined the batch.
    if (anyApplied && options.agentGuard && !edited && undoBatch.step()) {
      try {
        runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit(workbook.getId())
        await runtime.univerAPI.undo()
        setPendingEdits(journalSize(state.editJournal))
        if (!undoBatch.step()) return { ok: false, reason }
      } catch {
        // fall through: report the partial apply
      }
    }
    return anyApplied
      ? { ok: false, reason, partiallyApplied: true, undoDropped: aiBulkUndoGate.dropped }
      : { ok: false, reason }
  } finally {
    undoBatch.settle()
    if (!edited) options.agentGuard?.landed(undoBatch.step())
  }
}

export type { LoadedImage, OpExecutorContext } from './op-executor/types'
