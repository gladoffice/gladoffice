// SPDX-License-Identifier: Apache-2.0
// move_range as the grid's own Cut and Paste (docs/spec/sheets-agent.md, Editor operations).
import {
  ICommandService,
  IUndoRedoService,
  Rectangle,
  sequenceExecute,
  type IMutationInfo,
  type IRange,
} from '@univerjs/core'
import {
  AddWorksheetMergeMutation,
  getMoveRangeCommandMutations,
  RemoveWorksheetMergeMutation,
} from '@univerjs/sheets'
import { tableMoveError } from '@gladoffice/sheets-core/table-edits'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { copyTargetBounds } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { areaText, holds } from '@gladoffice/xlsx-gateway/glad/move-references'
import { MOVE_RANGE_COMMAND } from '../app-constants'
import { arrayAreas } from '../held-formulas'
import { tableMoveRefusal } from '../line-moves'
import { tablesOn } from '../table-references'
import type { UniverWorksheet } from '../univer-state'
import type { OpRun, PlannedOp } from './types'

const mergesOf = (sheet: UniverWorksheet) => sheet.getMergedRanges().map((one) => one.getRange())

/** The command itself answers late, after the step of the batch is closed, and Univer moves merges
 *  on one sheet only: so its mutations run here, with the merges around them. */
export function executeMoveRange(op: Extract<PlannedOp, { op: 'move_range' }>, run: OpRun): void {
  const { runtime, state } = run.ctx
  const { sheetId, sourceSheetId = sheetId } = op
  const [source, target] = [run.sheetById(sourceSheetId), run.sheetById(sheetId)]
  const [from, to] = [parseRange(op.source), copyTargetBounds(op)]
  const unitId = run.workbook.getId()
  const refuse = (what: string): never => {
    throw new Error(`move_range ${op.source} to ${op.target} would ${what}`)
  }
  /** what goes along and what it lands on, each of them whole */
  const met = (there: IRange[], here: IRange[], cells: string, orElse = '') => {
    const moving = there.filter((area) => areasOverlap(area, from))
    const covered = here.filter(
      (area) => areasOverlap(area, to) && !(sourceSheetId === sheetId && areasOverlap(area, from)),
    )
    const split =
      moving.find((area) => !holds(from, area)) ?? covered.find((area) => !holds(to, area))
    if (split)
      refuse(
        `split the ${cells} ${areaText(split)}. ` +
          `Take all of them along or choose a target clear of them${orElse}.`,
      )
    return { moving, covered }
  }
  const { moving, covered } = met(
    mergesOf(source),
    mergesOf(target),
    'merged cells',
    ', or unmerge them first',
  )
  const arraysOf = (subUnitId: string) => arrayAreas(runtime, state, { unitId, subUnitId })
  met(arraysOf(sourceSheetId), arraysOf(sheetId), 'cells of an array formula')
  const params = {
    fromUnitId: unitId,
    fromSubUnitId: sourceSheetId,
    fromRange: from,
    toUnitId: unitId,
    toSubUnitId: sheetId,
    toRange: to,
  }
  const left = tableMoveError(op, (id) => tablesOn(state, id), [], [])
  if (left) throw new Error(left)
  if (tableMoveRefusal(runtime, state, { id: MOVE_RANGE_COMMAND, params }))
    refuse('lay a table over another table or a filter. Choose a target clear of them.')

  const [rows, columns] = [to.startRow - from.startRow, to.startColumn - from.startColumn]
  const carried = moving.map((area) => Rectangle.moveOffset(area, columns, rows))
  const merges = (id: string, subUnitId: string, ranges: IRange[]) =>
    ranges.length ? [{ id, params: { unitId, subUnitId, ranges } }] : []
  const each = (id: string) => [
    ...merges(id, sourceSheetId, moving),
    ...merges(id, sheetId, covered),
  ]
  const injector = runtime.univer.__getInjector()
  const apply = rangeMutations(run, op.source, op.target)
  // first: Univer refuses a target that cuts a merge, though that merge moves away
  apply(each(RemoveWorksheetMergeMutation.id), each(AddWorksheetMergeMutation.id))
  const moved = getMoveRangeCommandMutations(injector, params, { includeSelection: false })!
  apply(
    [...moved.redos, ...merges(AddWorksheetMergeMutation.id, sheetId, carried)],
    [...merges(RemoveWorksheetMergeMutation.id, sheetId, carried), ...moved.undos],
  )
}

export function rangeMutations(run: OpRun, source: string, target: string) {
  const injector = run.ctx.runtime.univer.__getInjector()
  const unitId = run.workbook.getId()
  return (redoMutations: IMutationInfo[], undoMutations: IMutationInfo[]) => {
    if (!redoMutations.length) return
    injector.get(IUndoRedoService).pushUndoRedo({ unitID: unitId, undoMutations, redoMutations })
    // before the outcome is known: what a failure leaves is taken back with the batch
    run.markApplied()
    if (!sequenceExecute(redoMutations, injector.get(ICommandService)).result)
      throw new Error(`Range operation from ${source} to ${target} failed.`)
  }
}
