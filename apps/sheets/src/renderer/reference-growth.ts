// SPDX-License-Identifier: Apache-2.0
// Formulas, names, rules and charts that read a whole column of a table, when it gets rows at its
// end (docs/spec/editors/spreadsheet.md, Tables that grow).
import { ICommandService, type ICellData, type IMutationInfo } from '@univerjs/core'
import {
  FormulaDataModel,
  IDefinedNamesService,
  SetDefinedNameMutation,
} from '@univerjs/engine-formula'
import { SetRangeValuesMutation, SetRangeValuesUndoMutationFactory } from '@univerjs/sheets'
import { shrinking, type Growth } from '@gladoffice/xlsx-gateway/glad/grow-references'
import {
  moveFormula,
  offsetFormula,
  type Area,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { CELLS_MOVED_MUTATION, follows, type SheetFormulas } from './formula-moves'
import type { ruleMutations } from './line-moves'
import type { RuleStep } from './moved-file-state'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type CellValues = Record<number, Record<number, ICellData>>

const placeKey = (...place: string[]) => place.join('|')

/** The formulas of a sheet that grow, without the `known` ones. The cells of a shared formula get
 *  one each when any does. */
function grownFormulas(
  rows: SheetFormulas,
  home: string,
  move: Move,
  known?: ReadonlySet<string>,
): CellValues {
  const changed: CellValues = {}
  const shared = new Map<string, { row: number; column: number; f: string }[]>()
  const torn = new Set<string>()
  const put = (row: number, column: number, f: string) => {
    ;(changed[row] ??= {})[column] = { f, si: null }
  }
  for (const [row, columns] of Object.entries(rows))
    for (const [column, { f, si, x = 0, y = 0 }] of Object.entries(columns)) {
      // only a range grows
      if (!f.includes(':') || known?.has(placeKey(home, row, column))) continue
      const original = offsetFormula(f, y, x)
      const text = moveFormula(original, home, move)
      const at = { row: Number(row), column: Number(column), f: text }
      if (text !== original) put(at.row, at.column, text)
      if (!si) continue
      if (text !== original) torn.add(si)
      const cells = shared.get(si) ?? []
      cells.push(at)
      shared.set(si, cells)
    }
  for (const si of torn) for (const { row, column, f } of shared.get(si)!) put(row, column, f)
  return changed
}

export const dataOf = (area: Area, headers: number): Area => ({
  startRow: area.startRow + headers,
  endRow: area.endRow,
  startColumn: area.startColumn,
  endColumn: area.endColumn,
})

/** Lengthens what reads the table on `subUnitId`, and back; `steps` first change the rules of its
 *  own sheet. The save does the same to the file by the operation in the journal. */
export function referenceGrowth(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  rulesFor: typeof ruleMutations,
  subUnitId: string,
  op: Growth,
  steps: RuleStep[] = [],
): (undo: boolean) => void {
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const book = runtime.univerAPI.getActiveWorkbook()!
  const unitId = book.getId()
  const move = moveOf(op, book.getSheetBySheetId(subUnitId)!.getSheetName())!
  const redos: IMutationInfo[] = []
  const undos: IMutationInfo[] = []
  const formulasOf = (id: string) =>
    (injector.get(FormulaDataModel).getFormulaData()[unitId]?.[id] ?? {}) as SheetFormulas
  const known = state.flags.preloadComplete ? undefined : new Set<string>()
  for (const sheet of book.getSheets()) {
    const id = sheet.getSheetId()
    const name = sheet.getSheetName()
    const formulas = formulasOf(id)
    if (known)
      for (const [row, columns] of Object.entries(formulas))
        for (const column of Object.keys(columns)) known.add(placeKey(name, row, column))
    const cellValue = grownFormulas(formulas, name, move)
    if (Object.keys(cellValue).length > 0) {
      const write = { unitId, subUnitId: id, cellValue }
      const restore = injector.invoke(SetRangeValuesUndoMutationFactory, write)
      redos.push({ id: SetRangeValuesMutation.id, params: follows(write) })
      undos.push({ id: SetRangeValuesMutation.id, params: follows(restore) })
    }
    const own = id === subUnitId ? steps : []
    const rules = rulesFor(injector, unitId, sheet.getSheet(), [...own, move])
    if (own.length === 0)
      for (const { params } of [...rules.redos, ...rules.undos]) follows(params!)
    redos.push(...rules.redos)
    undos.push(...rules.undos)
  }
  for (const name of Object.values(
    injector.get(IDefinedNamesService).getDefinedNameMap(unitId) ?? {},
  )) {
    const { formulaOrRefString: was } = name
    const now = moveFormula(was, '', move)
    // the print area and titles stay, as with cells that move
    if (now === was || name.name.startsWith('_xlnm')) continue
    const set = (formulaOrRefString: string) => ({
      id: SetDefinedNameMutation.id,
      params: follows({ unitId, ...name, formulaOrRefString }),
    })
    redos.push(set(now))
    undos.push(set(was))
  }
  /** Formulas that load after the growth come grown (moved-file-state.ts), so no step has them. */
  const loadedSince = (step: Move) => {
    for (const sheet of book.getSheets()) {
      const id = sheet.getSheetId()
      const cellValue = grownFormulas(formulasOf(id), sheet.getSheetName(), step, known)
      if (Object.keys(cellValue).length > 0)
        commands.syncExecuteCommand(
          SetRangeValuesMutation.id,
          follows({ unitId, subUnitId: id, cellValue }),
        )
    }
  }
  let first = true
  return (undo) => {
    if (known && !first) loadedSince(undo ? { ...move, ...shrinking(op) } : move)
    first = false
    for (const { id, params } of undo ? undos : redos) commands.syncExecuteCommand(id, params)
    commands.syncExecuteCommand(CELLS_MOVED_MUTATION, { unitId, subUnitId, op, undo })
  }
}
