// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  formatAddress,
  parseAddress,
  parseRange,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  shiftIndex,
  shiftSpecForOp,
  type ShiftSpec,
} from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import {
  formatSheetQualifier,
  renameSheetInFormula,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { shiftAddress } from '@gladoffice/xlsx-gateway/glad/formula-shift'
import type { CellEdit } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { copySourceOffset, copyTargetBounds } from '@gladoffice/xlsx-gateway/glad/copy-range'
import { cellMover } from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  sameSheetName,
  scanSheetReferences,
  splitSheetLocation,
} from '@gladoffice/xlsx-gateway/glad/sheet-references'
import type { StructuralOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import { CliError, EXIT, type ErrorHints } from '../result'
import {
  growPlan,
  isGrown,
  isMoved,
  movePlan,
  isSorted,
  sortPlan,
  type SortedOp,
} from './xlsx-sort'

export type BatchOp = Record<string, unknown> & { op: string; __index?: number }

/**
 * A batch's renames rewrite the formulas already in the workbook, as Excel and the grid
 * do: a formula follows the renames made after it was entered and keeps the names it was
 * given for those made before, so the save receives every formula in final names.
 */
export const BATCH_WORKBOOK = { renameInFormula: renameSheetInFormula, forgets: true } as const

/**
 * The references a batch op carries for the save (a link target, a rule or validation
 * formula, a threshold) follow a later rename like the formulas in the workbook do, so
 * the save receives them in final names and a new tab that takes the old name is not
 * what they read. Rewrites the ops in place.
 */
export function renamePendingReferences(ops: BatchOp[], before: string, after: string): void {
  const formula = (value: unknown) =>
    typeof value === 'string' ? renameSheetInFormula(value, before, after) : value
  const threshold = (value: unknown) => {
    if (typeof value !== 'object' || value === null) return value
    const entry = value as Record<string, unknown>
    return entry.type === 'formula' ? { ...entry, value: formula(entry.value) } : entry
  }
  for (const op of ops) {
    if (op.op === 'addConditionalFormat' && typeof op.rule === 'object' && op.rule) {
      const rule = op.rule as Record<string, unknown>
      op.rule = {
        ...rule,
        ...(rule.formula === undefined ? {} : { formula: formula(rule.formula) }),
        ...(rule.min === undefined ? {} : { min: threshold(rule.min) }),
        ...(rule.mid === undefined ? {} : { mid: threshold(rule.mid) }),
        ...(rule.max === undefined ? {} : { max: threshold(rule.max) }),
        ...(Array.isArray(rule.thresholds) ? { thresholds: rule.thresholds.map(threshold) } : {}),
      }
    } else if (
      op.op === 'setDataValidation' &&
      typeof op.validation === 'object' &&
      op.validation
    ) {
      const validation = op.validation as Record<string, unknown>
      for (const field of ['formula', 'range'])
        if (validation[field] !== undefined)
          op.validation = { ...validation, [field]: formula(validation[field]) }
    }
  }
}

const LINK_SHEET = '__linkSheetId'
const LINK_PENDING = '__linkSheetName'
const LINK_CELL = '__linkCell'
/** the batch position the link was bound at: only the shifts after it move its destination */
const LINK_FROM = '__linkFrom'

/**
 * A link into the workbook is bound to its tab by identity when the op is read, so a
 * later rename, or a tab deleted and recreated under the name, never changes which tab
 * it opens (resolveLinkTargets writes the final target). A link to a tab the batch has
 * not made yet binds when a tab of that name first appears (bindPendingLinks).
 */
export function bindLinkTarget(
  op: BatchOp,
  idsByName: ReadonlyMap<string, string>,
  position: number,
): void {
  if (op.op !== 'setHyperlink' || typeof op.target !== 'string') return
  if (/^[a-z][a-z0-9+.-]*:/i.test(op.target)) return
  const split = splitSheetLocation(op.target.replace(/^#/, ''))
  if (split === undefined) return
  op[LINK_CELL] = split.target
  op[LINK_PENDING] = split.sheet
  bindPendingLinks([op], idsByName, position)
}

/** Links whose tab did not exist yet bind to a tab of that name now there. */
export function bindPendingLinks(
  ops: readonly BatchOp[],
  idsByName: ReadonlyMap<string, string>,
  position: number,
): void {
  for (const op of ops) {
    const pending = op[LINK_PENDING]
    if (typeof pending !== 'string') continue
    const id = [...idsByName].find(([name]) => sameSheetName(name, pending))?.[1]
    if (id === undefined) continue
    op[LINK_SHEET] = id
    op[LINK_FROM] = position
    delete op[LINK_PENDING]
  }
}

/**
 * Each bound link's target in its tab's final name. Its destination is read as formulas
 * read an address (cell, range, whole columns or rows, within the grid) and moves with
 * the row/column ops after it on that tab like a formula would; a name never moves. A
 * link whose tab or address the batch deletes is refused.
 */
export function resolveLinkTargets(ops: BatchOp[], namesById: ReadonlyMap<string, string>): void {
  ops.forEach((op, position) => {
    const id = op[LINK_SHEET]
    if (typeof id !== 'string' || typeof op[LINK_CELL] !== 'string') return
    const cell = op[LINK_CELL]
    const refuse = (why: string): never => {
      throw new CliError(
        EXIT.usage,
        `ops[${op.__index ?? position}] (setHyperlink) rejected: ${why}`,
        undefined,
        AFTER_SHIFT,
      )
    }
    const name = namesById.get(id) ?? refuse('the tab it links to is deleted later in the batch')
    const hash = String(op.target).startsWith('#') ? '#' : ''
    const [only, ...rest] = scanSheetReferences(cell)
    const isAddress =
      only !== undefined &&
      rest.length === 0 &&
      only.qualifier === undefined &&
      only.start === 0 &&
      only.end === cell.length &&
      only.address !== ''
    let target = cell
    if (isAddress) {
      const from = typeof op[LINK_FROM] === 'number' ? op[LINK_FROM] : position
      for (const spec of shiftsAfter(ops, from, id)) {
        target =
          shiftAddress(target, spec) ??
          refuse('the cells it links to are deleted later in the batch')
      }
    }
    op.target = `${hash}${formatSheetQualifier(name)}!${target}`
  })
}

/** Row/column ops move every address after them; the batch is read in post-shift coordinates. */
export const SHIFTING_OPS = new Set(['insertRows', 'deleteRows', 'insertCols', 'deleteCols'])
/** Ops the in-memory workbook replays to reproduce the gateway's structural pass. */
export const REPLAYED_OPS = new Set([...SHIFTING_OPS, 'addSheet', 'deleteSheet'])

const AFTER_SHIFT: ErrorHints = {
  reason: 'op_rejected',
  suggestion:
    'place the op after the row/column op it follows and address the shifted cells, or send it in a later batch',
}
const TWO_BATCHES: ErrorHints = {
  reason: 'op_rejected',
  suggestion: 'split the ops into two `sheet apply` calls',
}

/**
 * The gateway replays the structural ops first and then writes the cell
 * edits, which are therefore expressed in final coordinates. Running only
 * the structural ops on a second in-memory workbook gives the state the
 * gateway's replay produces, so the difference to the fully applied batch
 * is exactly the content that was written, already at its shifted address.
 */
export function replayStructure(
  before: WorkbookSnapshot,
  ops: readonly BatchOp[],
): WorkbookSnapshot {
  const adapter = new InMemoryWorkbookAdapter(before, BATCH_WORKBOOK)
  for (const [index, op] of ops.entries()) {
    if (isMoved(op)) adapter.apply(movePlan(adapter.getSnapshot(), op, true))
    if (isSorted(op)) adapter.apply(sortPlan(adapter.getSnapshot(), op))
    if (isGrown(op)) adapter.apply(growPlan(adapter.getSnapshot(), op))
    // renames keep the replay's name space in step so addSheet may take a freed name
    if (!REPLAYED_OPS.has(op.op) && op.op !== 'renameSheet') continue
    const plan = adapter.plan({
      dslVersion: 1,
      transactionId: `gladoffice-structure-${index}`,
      baseRevision: adapter.revision,
      summary: 'structural replay',
      operations: [toEngineSheetOp(op)],
    })
    adapter.apply(plan)
  }
  return adapter.getSnapshot()
}

/** Shift specs of the row/column ops after `index` on `sheetId`, in batch order. */
export function shiftsAfter(ops: readonly BatchOp[], index: number, sheetId: unknown): ShiftSpec[] {
  const specs: ShiftSpec[] = []
  for (let i = index + 1; i < ops.length; i++) {
    const op = ops[i]!
    if (!SHIFTING_OPS.has(op.op) || op.sheetId !== sheetId) continue
    const spec = shiftSpecForOp(toEngineSheetOp(op) as StructuralOperation)
    if (spec) specs.push(spec)
  }
  return specs
}

/** A range after the shifts, or null when it fell entirely inside deleted rows/columns. */
export function shiftBounds(bounds: RangeBounds, specs: readonly ShiftSpec[]): RangeBounds | null {
  let current: RangeBounds | null = bounds
  for (const spec of specs) {
    if (!current) return null
    const row = spec.axis === 'row'
    let start = shiftIndex(row ? current.startRow : current.startColumn, spec)
    let end = shiftIndex(row ? current.endRow : current.endColumn, spec)
    if (start === null && end === null) return null
    if (start === null) start = spec.start
    if (end === null) end = spec.start - 1
    if (end < start) return null
    current = row
      ? { ...current, startRow: start, endRow: end }
      : { ...current, startColumn: start, endColumn: end }
  }
  return current
}

/** Where the ops after `index` put a cell of `sheetId`, sorts among them; null when it is deleted. */
export function cellAfter(ops: readonly BatchOp[], index: number, sheetId: unknown) {
  type Cell = { row: number; column: number }
  const steps = ops.slice(index + 1).flatMap((op): ((at: Cell) => Cell | null)[] => {
    if (op.sheetId === sheetId && isSorted(op)) {
      const go = cellMover('', moveOf(op.__sorted, '')!)
      return [
        (at) => {
          const to = go(at.row, at.column)
          return to && { row: to.row, column: to.column }
        },
      ]
    }
    return shiftsAfter([op], -1, sheetId).map((spec) => (at) => {
      const to = shiftIndex(at[spec.axis], spec)
      return to === null ? null : { ...at, [spec.axis]: to }
    })
  })
  return (row: number, column: number) =>
    steps.reduce<Cell | null>((at, step) => at && step(at), { row, column })
}

/** Where a cell of `sheetId` stood before the ops after `index`; null when one of them made it. */
export function cellBefore(ops: readonly BatchOp[], index: number, sheetId: unknown) {
  type Cell = { row: number; column: number }
  const steps = ops.slice(index + 1).flatMap((op): ((at: Cell) => Cell | null)[] => {
    if (op.sheetId === sheetId && isSorted(op)) {
      const { area, rows } = op.__sorted
      return [
        ({ row, column }) => {
          const sorted = column >= area.startColumn && column <= area.endColumn
          return { row: (sorted ? rows[row - area.startRow] : undefined) ?? row, column }
        },
      ]
    }
    return shiftsAfter([op], -1, sheetId).map(({ axis, start, delta }) => (at) => {
      if (at[axis] < start) return at
      return at[axis] < start + delta ? null : { ...at, [axis]: at[axis] - delta }
    })
  })
  return (row: number, column: number) =>
    steps.reduceRight<Cell | null>((at, step) => at && step(at), { row, column })
}

/** The notes and links the batch gave before a sort go with their cells, as those of the file do. */
export function moveGiven(ops: readonly BatchOp[], sorted: SortedOp): void {
  const go = cellAfter([sorted], -1, sorted.sheetId)
  for (const op of ops) {
    if (!['setNote', 'setHyperlink'].includes(op.op) || op.sheetId !== sorted.sheetId) continue
    const { row, column } = parseAddress(String(op.address))
    const to = go(row, column)!
    op.address = formatAddress(to.row, to.column)
  }
}

/**
 * Declarative payloads (rules, links, notes, filters, visuals, hidden rows)
 * are saved after the structural pass with the addresses they were given, so
 * one that precedes a row/column op on its sheet would land pre-shift.
 */
export function assertPayloadsFollowShifts(
  ops: readonly BatchOp[],
  isPayload: (op: BatchOp) => boolean,
  sheetNameOf: (op: BatchOp) => string,
): void {
  for (const [index, op] of ops.entries()) {
    if (!isPayload(op) || op.sheetId === undefined) continue
    const later = ops.findIndex(
      (other, j) => j > index && SHIFTING_OPS.has(other.op) && other.sheetId === op.sheetId,
    )
    if (later < 0) continue
    const at = op.__index ?? index
    const laterAt = ops[later]!.__index ?? later
    throw new CliError(
      EXIT.usage,
      `ops[${at}] (${op.op}) addresses ${sheetNameOf(op)} before ops[${laterAt}] (${ops[later]!.op}) shifts its rows/columns`,
      {
        failures: [
          { index: at, op: op.op, code: 'op_rejected', message: `must follow ops[${laterAt}]` },
        ],
      },
      AFTER_SHIFT,
    )
  }
}

/** The copy is cloned from the file's part, so edits to the source sheet in the same batch would be missing from it. */
export function assertDuplicateSourceUntouched(
  ops: readonly BatchOp[],
  contentOp: (op: BatchOp) => boolean,
  sheetNameOf: (op: BatchOp) => string,
): void {
  for (const dup of ops.filter((op) => op.op === 'duplicateSheet')) {
    const edit = ops.find((op) => contentOp(op) && op.sheetId === dup.sheetId)
    if (!edit) continue
    throw new CliError(
      EXIT.usage,
      `ops rejected: duplicateSheet of ${sheetNameOf(dup)} cannot share a batch with content ops on that sheet (${edit.op}); the copy is cloned from the file`,
      undefined,
      TWO_BATCHES,
    )
  }
}

/**
 * The save copies the formats of the file, before it writes those the batch gave. So a Paste All
 * takes along the formats given to its source before it, and drops those given to its target:
 * the returned function does this for the copies before a position in the batch.
 */
export function pendingFormatCopies(
  ops: readonly BatchOp[],
  edits: Map<string, CellEdit>,
  sheetName: (id: string) => string | undefined,
) {
  let next = 0
  return (position: number): void => {
    for (; next < position; next++) {
      const op = ops[next]!
      if (op.op !== 'copyRange' || op.filterColumn || (op.paste ?? 'all') !== 'all') continue
      const copy = { ...op, op: 'copy_range' } as unknown as Parameters<typeof copyTargetBounds>[0]
      const ids = [op.sourceSheetId ?? op.sheetId, op.sheetId] as [string, string]
      const [from, to] = [parseRange(copy.source), copyTargetBounds(copy)]
      const [source, target] = ids.map((id) => {
        const go = cellAfter(ops, next, id)
        return (row: number, column: number) => {
          const at = go(row, column)
          return at && { ...at, sheetName: sheetName(id) ?? id }
        }
      })
      const key = (at: Pick<CellEdit, 'sheetName' | 'row' | 'column'>) =>
        `${at.sheetName}|${at.row}|${at.column}`
      for (let row = to.startRow; row <= to.endRow; row++)
        for (let column = to.startColumn; column <= to.endColumn; column++) {
          const at = target!(row, column)
          if (!at) continue
          const offset = copySourceOffset(copy, row - to.startRow, column - to.startColumn)
          const given = source!(from.startRow + offset.row, from.startColumn + offset.column)
          const style = given && edits.get(key(given))?.style
          const { style: _old, ...edit } = edits.get(key(at)) ?? {
            ...at,
            writeValue: false,
            cell: { value: null },
          }
          if (style) edits.set(key(at), { ...edit, style })
          else if (edit.writeValue) edits.set(key(at), edit)
          else edits.delete(key(at))
        }
    }
  }
}
