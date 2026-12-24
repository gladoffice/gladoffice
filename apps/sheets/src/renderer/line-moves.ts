// SPDX-License-Identifier: Apache-2.0
// What follows the cells when rows, columns or blocks move on the screen
// (docs/spec/editors/spreadsheet.md, What moves with the cells). Conditional formats and
// validations go by the function the save uses (move-references.ts), in place of Univer's own
// movers, which keep a rule's formulas as they were and split its ranges. And what only
// follows rows or columns is no edit: the save moves the file's own rules, notes and filter.
import {
  generateRandomId,
  IUniverInstanceService,
  toDisposable,
  Tools,
  UniverInstanceType,
  type ICommandInfo,
  type IMutationInfo,
  type Injector,
  type IRange,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  AddConditionalRuleMutation,
  ConditionalFormattingRuleModel,
  DeleteConditionalRuleMutation,
  DeleteConditionalRuleMutationUndoFactory,
  MoveConditionalRuleMutation,
  SetConditionalRuleMutation,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import { FormulaRefRangeService, SheetInterceptorService } from '@univerjs/preset-sheets-core'
import {
  AddDataValidationMutation,
  RemoveDataValidationMutation,
  UpdateDataValidationMutation,
  UpdateRuleType,
} from '@univerjs/data-validation'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import {
  AddSheetTableMutation,
  DeleteSheetTableMutation,
  TableManager,
} from '@univerjs/preset-sheets-table'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  CF_MUTATIONS,
  DEFINED_NAME_MUTATIONS,
  DV_MUTATIONS,
  FILTER_MUTATIONS,
  NOTE_MUTATIONS,
} from './app-constants'
import { movedFormat } from './format-rules'
import { installFormulaMoves } from './formula-moves'
import { gridMoveOf, type GridMove } from './grid-moves'
import { movedRule } from './moved-file-state'
import type { UniverRuntime } from './univer-state'

/** The parameters of the mutations that only follow rows or columns: Undo and Redo run the
 *  same objects again. */
const followers = new WeakSet<object>()
/** A silent one is the note plugin's second pass over notes that have moved. */
export const onlyFollows = (params: unknown): boolean =>
  followers.has(params as object) || (params as { silent?: boolean }).silent === true

type Mutations = { redos: IMutationInfo[]; undos: IMutationInfo[] }

const isFormula = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('=')

function moveFormats(
  model: ConditionalFormattingRuleModel,
  unitId: string,
  sheet: Worksheet,
  moves: Move[],
  undoOfDelete: (params: { unitId: string; subUnitId: string; cfId: string }) => IMutationInfo[],
): Mutations {
  const subUnitId = sheet.getSheetId()
  const at = { unitId, subUnitId }
  const redos: IMutationInfo[] = []
  // copies go first and deleted rules come back last, each behind the rule it stood behind
  const undos: { copies: IMutationInfo[]; old: IMutationInfo[]; deleted: IMutationInfo[] } = {
    copies: [],
    old: [],
    deleted: [],
  }
  for (const rule of model.getSubunitRules(unitId, subUnitId) ?? []) {
    const { cfId } = rule
    const after = movedFormat(rule, sheet.getName(), moves)
    if (!after) continue
    if (after.length === 0) {
      redos.push({ id: DeleteConditionalRuleMutation.id, params: { ...at, cfId } })
      undos.deleted.push(...undoOfDelete({ ...at, cfId }))
      continue
    }
    let previous = cfId
    after.forEach((part, index) => {
      const next: IConditionFormattingRule = { ...part }
      if (index === 0) {
        redos.push({ id: SetConditionalRuleMutation.id, params: { ...at, cfId, rule: next } })
        undos.old.push({
          id: SetConditionalRuleMutation.id,
          params: { ...at, cfId, rule: { ...rule } },
        })
        return
      }
      next.cfId = model.createCfId(unitId, subUnitId)
      // a new rule comes to the front, where it would win over the others
      redos.push(
        { id: AddConditionalRuleMutation.id, params: { ...at, rule: next } },
        {
          id: MoveConditionalRuleMutation.id,
          params: {
            ...at,
            start: { id: next.cfId, type: 'self' },
            end: { id: previous, type: 'after' },
          },
        },
      )
      undos.copies.push({
        id: DeleteConditionalRuleMutation.id,
        params: { ...at, cfId: next.cfId },
      })
      previous = next.cfId
    })
  }
  return { redos, undos: [...undos.copies, ...undos.old, ...undos.deleted] }
}

function moveValidations(
  model: SheetDataValidationModel,
  unitId: string,
  sheet: Worksheet,
  moves: Move[],
): Mutations {
  const subUnitId = sheet.getSheetId()
  // a move of rules by the program, which Univer does not check as a rule typed in
  const at = { unitId, subUnitId, source: 'patched' }
  const redos: IMutationInfo[] = []
  const undos: IMutationInfo[] = []
  model.getRules(unitId, subUnitId).forEach((rule, index) => {
    const { uid: ruleId, ranges, formula1, formula2 } = rule
    const formulas = [formula1, formula2].filter(isFormula)
    const after = movedRule(ranges, formulas, sheet.getName(), moves)
    if (!after) return
    if (after.length === 0) {
      redos.push({ id: RemoveDataValidationMutation.id, params: { ...at, ruleId } })
      undos.push({
        id: AddDataValidationMutation.id,
        params: { ...at, rule: Tools.deepClone(rule), index },
      })
      return
    }
    after.forEach((part, copy) => {
      const left = [...part.formulas]
      const next = {
        ranges: part.ranges,
        formula1: isFormula(formula1) ? left.shift() : formula1,
        formula2: isFormula(formula2) ? left.shift() : formula2,
      }
      const update = (payload: object) => ({
        id: UpdateDataValidationMutation.id,
        params: { ...at, ruleId, payload: { type: UpdateRuleType.ALL, payload } },
      })
      if (copy === 0) {
        redos.push(update(next))
        undos.push(update({ ranges, formula1, formula2 }))
        return
      }
      const uid = generateRandomId()
      redos.push({
        id: AddDataValidationMutation.id,
        params: { ...at, rule: { ...Tools.deepClone(rule), ...next, uid } },
      })
      undos.push({ id: RemoveDataValidationMutation.id, params: { ...at, ruleId: uid } })
    })
  })
  return { redos, undos }
}

/** Rows deleted around rows a filter hides: Univer takes the notes of these for deleted too. What
 *  is not deleted is left to the note plugin's second pass. */
function onlyDeletedNotes(undos: readonly IMutationInfo[], hidden: (row: number) => boolean) {
  type Params = { note?: { id: string }; noteId?: string; row?: number }
  const deleted = undos.flatMap(({ params }) => {
    const { note, row } = params as Params
    return note && row !== undefined && !hidden(row) ? note.id : []
  })
  return ({ id, params }: IMutationInfo) => {
    const { note, noteId = note?.id } = params as Params
    return !NOTE_MUTATIONS.has(id) || (!('newPosition' in params!) && deleted.includes(noteId!))
  }
}

/** Univer's tables stay where they are when cells move by themselves; in the file one goes along
 *  whose cells all go, on its sheet. */
function moveTables(injector: Injector, unitId: string, known: GridMove | undefined) {
  const { op, sheetId: subUnitId = '' } = known ?? {}
  if (!op || op.kind === 'remove-sheet' || !injector.has(TableManager)) return []
  const tables = injector.get(TableManager).getTablesBySubunitId(unitId, subUnitId)
  return tables.map((table) => {
    const { id: tableId, name, range, columns, options: more, filters } = table.toJSON()
    const header = columns.map((column) => column.displayName)
    const options = { ...more, columns, filters: filters.tableColumnFilterList }
    const at = { unitId, subUnitId, tableId }
    const area = shiftCellArea(range, [op])!
    const stays = area.startRow === range.startRow && area.startColumn === range.startColumn
    const put = (range: IRange): IMutationInfo[] => [
      { id: DeleteSheetTableMutation.id, params: at },
      { id: AddSheetTableMutation.id, params: { ...at, name, header, range, options } },
    ]
    return { area, redos: stays ? [] : put(area), undos: stays ? [] : put(range) }
  })
}

/** Whether a dragged block would lay a table over another, which no file can hold. */
export function laysTableOnTable(runtime: UniverRuntime, info: ICommandInfo) {
  const unitId = runtime.univerAPI.getActiveWorkbook()!.getId()
  const injector = runtime.univer.__getInjector()
  const tables = moveTables(injector, unitId, gridMoveOf(info, undefined, injector))
  return tables.some((a, at) => tables.slice(at + 1).some((b) => areasOverlap(a.area, b.area)))
}

const isRule = ({ id }: IMutationInfo): boolean => CF_MUTATIONS.has(id) || DV_MUTATIONS.has(id)
const isMark = (info: IMutationInfo): boolean =>
  isRule(info) ||
  [FILTER_MUTATIONS, NOTE_MUTATIONS, DEFINED_NAME_MUTATIONS].some((marks) => marks.has(info.id))

export function installLineMoves(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const interceptors = injector.get(SheetInterceptorService)
  const own = interceptors.onCommandExecute.bind(interceptors)
  /** the command the plugins are asked about */
  let current: GridMove | undefined
  installFormulaMoves(
    runtime,
    () => current,
    (params) => followers.add(params),
  )
  // Univer hands the deletes on without the sheet they were asked for; a dragged row has none
  let asked: string | undefined
  const listener = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.BeforeCommandExecute,
    ({ id, params }) => {
      if (id.startsWith('sheet.command.'))
        asked = (params as { subUnitId?: string } | undefined)?.subUnitId
    },
  )

  interceptors.onCommandExecute = (info) => {
    // the tables ask again within a deleted column: their columns keep their names in formulas
    if (current) return { redos: [], undos: [] }
    const known = gridMoveOf(info, asked, injector)
    current = known
    let result: ReturnType<typeof own>
    try {
      result = own(info)
    } finally {
      current = undefined
    }
    const workbook = instances.getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
    // the save has no operation for a new name of cells, so the rules that say it keep the old
    if (!workbook || !known?.moves.some(({ kind }) => kind !== 'rename-name')) return result
    const unitId = workbook.getUnitId()
    const moves = [...known.moves]
    const rules: Mutations = { redos: [], undos: [] }
    const add = ({ redos, undos }: Mutations) => {
      rules.redos.push(...redos)
      rules.undos.push(...undos)
    }
    const formats =
      injector.has(ConditionalFormattingRuleModel) && injector.get(ConditionalFormattingRuleModel)
    const validations =
      injector.has(SheetDataValidationModel) && injector.get(SheetDataValidationModel)
    moveTables(injector, unitId, known).forEach(add)
    for (const sheet of workbook.getSheets()) {
      if (formats)
        add(
          moveFormats(formats, unitId, sheet, moves, (params) =>
            DeleteConditionalRuleMutationUndoFactory(injector, params),
          ),
        )
      if (validations) add(moveValidations(validations, unitId, sheet, moves))
    }
    const losesRows = moves.some((move) => move.kind === 'delete' && move.axis === 'row')
    const sheet = losesRows && workbook.getSheetBySheetId(known.sheetId)
    const counts = sheet
      ? onlyDeletedNotes(result.undos, (row) => sheet.getRowFiltered(row))
      : () => true
    const others = (list: IMutationInfo[] | undefined) =>
      (list ?? []).filter((mutation) => !isRule(mutation) && counts(mutation))
    const all = {
      preRedos: others(result.preRedos),
      redos: [...others(result.redos), ...rules.redos],
      preUndos: others(result.preUndos),
      undos: [...others(result.undos), ...rules.undos],
    }
    for (const mutation of Object.values(all).flat())
      if (isMark(mutation)) followers.add(mutation.params as object)
    return all
  }

  // Univer registers every formula of a rule for its own movers, and throws at one that reads
  // a sheet that is gone
  const references = injector.has(FormulaRefRangeService) && injector.get(FormulaRefRangeService)
  if (references) {
    references.registerRangeFormula = () => toDisposable(() => {})
    references.registerFormula = () => toDisposable(() => {})
  }
  return toDisposable(() => {
    listener.dispose()
    interceptors.onCommandExecute = own
  })
}
