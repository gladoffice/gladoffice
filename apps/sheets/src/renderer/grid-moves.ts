// SPDX-License-Identifier: Apache-2.0
// What a command of the grid moves, in the words the save has for it
// (docs/spec/editors/spreadsheet.md, Moved cells).
import {
  IUniverInstanceService,
  UniverInstanceType,
  type ICommandInfo,
  type IRange,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { IDefinedNamesService } from '@univerjs/engine-formula'
import { EffectRefRangId, getVisibleRanges } from '@univerjs/preset-sheets-core'
import {
  LIMIT,
  type Area,
  type Move,
  type MoveAxis,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf, type CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { definedNames } from './workbook-names'

type RemoveSheet = Extract<Move, { kind: 'remove-sheet' }>

export interface GridMove {
  readonly sheetId: string
  /** what the journal records, naming sheets by id; whole lines and new names reach it by their
   *  own mutations */
  readonly op?: CellMoveOp | RemoveSheet
  /** the same with the names the sheets had before */
  readonly moves: readonly Move[]
}

const CELL_SHIFTS: Record<string, readonly ['insert-cells' | 'delete-cells', MoveAxis]> = {
  [EffectRefRangId.InsertRangeMoveDownCommandId]: ['insert-cells', 'row'],
  [EffectRefRangId.InsertRangeMoveRightCommandId]: ['insert-cells', 'column'],
  [EffectRefRangId.DeleteRangeMoveUpCommandId]: ['delete-cells', 'row'],
  [EffectRefRangId.DeleteRangeMoveLeftCommandId]: ['delete-cells', 'column'],
}
const LINE_SHIFTS: Record<string, readonly ['insert' | 'delete', MoveAxis]> = {
  [EffectRefRangId.InsertRowCommandId]: ['insert', 'row'],
  [EffectRefRangId.InsertColCommandId]: ['insert', 'column'],
  [EffectRefRangId.RemoveRowCommandId]: ['delete', 'row'],
  [EffectRefRangId.RemoveColCommandId]: ['delete', 'column'],
}

/** A range as cells; whole columns or rows reach the end of Excel's grid, not only this one's. */
function areaOf(range: IRange, sheet: Worksheet): Area {
  const span = (start: number, end: number, count: number, limit: number) => {
    const from = Number.isFinite(start) ? start : 0
    const to = Number.isFinite(end) ? end : count - 1
    return [from, from === 0 && to >= count - 1 ? limit - 1 : to] as const
  }
  const { startRow, endRow, startColumn, endColumn } = range
  const rows = span(startRow, endRow, sheet.getRowCount(), LIMIT.row)
  const columns = span(startColumn, endColumn, sheet.getColumnCount(), LIMIT.column)
  return { startRow: rows[0], endRow: rows[1], startColumn: columns[0], endColumn: columns[1] }
}

interface Params {
  readonly range?: IRange
  readonly fromRange?: IRange
  readonly toRange?: IRange
  readonly subUnitId?: string
  readonly fromSubUnitId?: string
  readonly toSubUnitId?: string
  readonly order?: Readonly<Record<number, number>>
  readonly name?: string
  readonly id?: string
}

/** `info` as a move, undefined when it is none. `asked`: the sheet of a command that names none. */
export function gridMoveOf(
  { id, params }: ICommandInfo,
  asked: string | undefined,
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
): GridMove | undefined {
  const injector = runtime.univer.__getInjector()
  const workbook = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
  if (!workbook) return undefined
  const { range, fromRange, toRange, subUnitId, fromSubUnitId, toSubUnitId, order, name, ...rest } =
    (params ?? {}) as Params
  const sheetId = subUnitId ?? fromSubUnitId ?? asked ?? workbook.getActiveSheet().getSheetId()
  const grid = workbook.getSheetBySheetId(sheetId)
  if (!grid) return undefined
  const sheet = grid.getName()
  const nameOf = (other: string) => workbook.getSheetBySheetId(other)?.getName() ?? ''
  const cells = (op: CellMoveOp): GridMove => {
    const named =
      op.kind === 'move-range' && op.toSheet ? { ...op, toSheet: nameOf(op.toSheet) } : op
    return { sheetId, op, moves: [moveOf(named, sheet)!] }
  }

  const lines = LINE_SHIFTS[id]
  if (lines && range) {
    const [kind, axis] = lines
    // rows a filter hides are not deleted; the last go first
    const spans =
      kind === 'delete' && axis === 'row'
        ? getVisibleRanges([range], injector, workbook.getUnitId(), sheetId).reverse()
        : [range]
    const moves = spans.map(({ startRow, endRow, startColumn, endColumn }): Move => {
      const [at, end] = axis === 'row' ? [startRow, endRow] : [startColumn, endColumn]
      return { kind, axis, sheet, at, count: end - at + 1 }
    })
    return { sheetId, moves }
  }
  const shift = CELL_SHIFTS[id]
  if (shift && range) return cells({ kind: shift[0], axis: shift[1], area: areaOf(range, grid) })
  switch (id) {
    case EffectRefRangId.MoveRowsCommandId: {
      if (!fromRange || !toRange) return undefined
      const { startRow: from, endRow } = fromRange
      const lines = { from, count: endRow - from + 1, before: toRange.startRow }
      return { sheetId, moves: [{ kind: 'reorder', axis: 'row', sheet, ...lines }] }
    }
    case EffectRefRangId.MoveRangeCommandId: {
      if (!fromRange || !toRange) return undefined
      const from = areaOf(fromRange, grid)
      const [startRow, startColumn] = [toRange.startRow || 0, toRange.startColumn || 0]
      const to = {
        startRow,
        endRow: startRow + from.endRow - from.startRow,
        startColumn,
        endColumn: startColumn + from.endColumn - from.startColumn,
      }
      const crosses = toSubUnitId !== undefined && toSubUnitId !== sheetId
      if (!crosses) return cells({ kind: 'move-range', from, to })
      const locals = definedNames(runtime, state!)
        .filter(({ scope }) => scope === sheetId)
        .map(({ name }) => name.toLowerCase())
      return cells({ kind: 'move-range', from, to, toSheet: toSubUnitId, locals })
    }
    case EffectRefRangId.ReorderRangeCommandId: {
      if (!range || !order) return undefined
      const { startRow, endRow } = range
      const rows = Array.from({ length: endRow - startRow + 1 }, (_, at) => {
        const row = startRow + at
        return order[row] ?? row
      })
      return cells({ kind: 'sort-rows', area: { ...areaOf(range, grid), startRow, endRow }, rows })
    }
    case 'sheet.command.set-worksheet-name':
      return name === undefined
        ? undefined
        : { sheetId, moves: [{ kind: 'rename', sheet, newName: name }] }
    case 'sheet.command.remove-sheet': {
      const gone: RemoveSheet = {
        kind: 'remove-sheet',
        sheet,
        sheets: workbook.getSheetOrders().map(nameOf),
      }
      return { sheetId, op: gone, moves: [gone] }
    }
    case 'sheet.command.set-defined-name': {
      const old = injector
        .get(IDefinedNamesService)
        .getValueById(workbook.getUnitId(), rest.id ?? '')
      if (!old || name === undefined || old.name === name) return { sheetId, moves: [] }
      const scope = nameOf(old.localSheetId ?? '')
      return {
        sheetId,
        moves: [{ kind: 'rename-name', sheet: scope, name: old.name, newName: name }],
      }
    }
    // a formula keeps the word of a name that is gone, as in Excel
    case 'sheet.command.remove-defined-name':
      return { sheetId, moves: [] }
  }
  return undefined
}
