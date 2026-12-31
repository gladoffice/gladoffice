// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Applies a planned batch of workbook operations to the live Univer workbook:
 * prechecks, one undo item per batch, per-op facade calls and journal
 * records. Extracted from App.tsx so ribbon actions can run the same ops the
 * AI proposes; every function receives its App-scope context explicitly.
 * The ops themselves live in op-executor/.
 */
import { keepOperations, lastOperation } from './edit-journal-moves'
import { beginUndoBatch, inOneStep, undoLastStep } from './undo-batch'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { ChangePlan, ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { journalSize, recordNeutralStyleRange } from './edit-journal'
import type { WorkbookStyleEdit } from '../shared/desktop-api'
import { formulaCheck } from './formula-cost'
import { textCuts } from './excel-limits'
import { buildLazyChangePlan } from './lazy-plan'
import { t } from './i18n/locale'
import { typedCellAt } from './text-to-columns'
import {
  type StreamedRefSheet,
  streamedRefSheetList,
  collectStreamedFormulaPrecedents,
} from './plan-operations'
import {
  type ActiveWorkbook,
  type LazyWorkbookState,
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
} from './univer-sync'
import type {
  PlannedOp,
  LoadedImage,
  OpExecutorContext,
  ApplyPlanOptions,
  OpRun,
} from './op-executor/types'
import { loadWorkbookVisuals } from './visuals-loader'
import { isOwnPicture } from './media-data-url'
import { imageKey, ownPictureUrl } from './workbook-picture'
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
  state: LazyWorkbookState,
  ops: readonly PlannedOp[],
  provided?: ReadonlyMap<string, LoadedImage>,
): Promise<Map<string, LoadedImage>> {
  const imageData = new Map<string, LoadedImage>(provided)
  for (const op of ops) {
    if (op.op !== 'add_image' || imageData.has(imageKey(op))) continue
    if (isOwnPicture(op.path)) {
      const dataUrl = await ownPictureUrl(state, op)
      const mediaType = /^data:([^;]+)/.exec(dataUrl)![1]!
      imageData.set(imageKey(op), {
        dataUrl,
        mediaType,
        name: 'image',
        ...(await measureImage(dataUrl)),
      })
      continue
    }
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
  const { state, runtime } = ctx
  const record = () => recordNeutralStyleRange(state.editJournal, change.sheetId, bounds, delta)
  pushVisualUndo(runtime, { undo: record(), redo: record })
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
    if (plannedOps.length && state.file.visuals.some(({ anchor }) => anchor.editAs))
      await loadWorkbookVisuals()
    imageData = await prefetchOpImages(state, plannedOps, options.images)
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
  const before = lastOperation()
  let anyApplied = false
  const { agentGuard } = options
  // inside the run's own check: a person's edit in a wait is no part of the step
  const commit = (write: () => void) => {
    // what it returns goes to the guard, which refuses a write that waits
    const own = () => undoBatch.own(write)
    if (agentGuard) agentGuard.commit(own)
    else own()
  }
  // what a part writes beside the grid has no other report than this
  let part: object = {}
  const cutsBefore = textCuts.count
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
    const check = formulaCheck(runtime)
    for (const { sheetId, address, after } of plan.cellChanges) {
      const { value, formula = null } = after
      const reason = formula && check(sheetId, [formula])
      if (reason) throw new Error(reason)
      const { row, column } = parseAddress(address)
      plannedCellContents.set(`${sheetId}:${row}:${column}`, { value, formula })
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
        setPendingEdits(journalSize(state.editJournal), JSON.stringify(part).slice(0, 200))
      },
      assertCurrent: () => agentGuard?.assertCurrent(),
      write: (apply) =>
        commit(() => {
          const result: unknown = apply()
          run.markApplied()
          return result
        }),
      takeBack: (write) => {
        const own = () => undoBatch.own(write, true)
        if (!agentGuard?.ifAlone(own)) own()
      },
      userFacing: options.userFacing ?? false,
    }
    // Checked for the whole batch BEFORE anything applies — a mid-loop
    // throw would leave earlier ops committed.
    if (workbookStructureLocked(state) && plannedOps.some((op) => SHEET_LIFECYCLE_OPS.has(op.op))) {
      throw new Error(t('appWorkbookStructureLocked'))
    }
    for (const op of plannedOps) {
      part = op
      let ended: Promise<void> | undefined
      commit(() => void (ended = inOneStep(runtime, state, () => executeOp(op, run))))
      await ended
    }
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
      part = change
      const sheet = sheetById(change.sheetId)
      const range = sheet.getRange(change.address)
      run.write(() => {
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
      })
    }
    // Same facade setters as the ribbon, so the edit journal records them
    // (indent included — it lands as a pd patch in set-range-values).
    for (const formatChange of plan.formatChanges) {
      part = formatChange
      const range = sheetById(formatChange.sheetId).getRange(formatChange.range)
      run.write(() => {
        applyFormatPatchToRange(range, formatChange.format)
        journalCellProtection(ctx, formatChange)
      })
    }
    for (const rename of plan.sheetRenames) {
      part = rename
      run.write(() => sheetById(rename.sheetId).setName(rename.after))
    }
    const cut = textCuts.count > cutsBefore
    if (cut) notices.push(textCuts.said)
    if (options.successMessage !== null) {
      setMessage(cut ? textCuts.said : (options.successMessage ?? t('appAppliedJournaled')))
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
    // works on a half-applied batch (docs/spec/sheets-agent.md, Edits and undo); not under a
    // newer edit of the person's.
    const step = undoBatch.step()
    if (anyApplied && agentGuard && step) {
      try {
        await undoLastStep(runtime, workbook.getId(), (undo) =>
          agentGuard.ifAlone(() => {
            // Univer only puts a step with redo mutations on the redo stack.
            step.redoMutations.length = 0
            undo()
          }),
        )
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
    if (aiBulkUndoGate.dropped) keepOperations(state.editJournal, before)
    agentGuard?.landed(undoBatch.step())
  }
}

export type { LoadedImage, OpExecutorContext } from './op-executor/types'
