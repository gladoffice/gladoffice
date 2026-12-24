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
import {
  EffectRefRangId,
  FormulaRefRangeService,
  getVisibleRanges,
  SheetInterceptorService,
} from '@univerjs/preset-sheets-core'
import {
  AddDataValidationMutation,
  RemoveDataValidationMutation,
  UpdateDataValidationMutation,
  UpdateRuleType,
} from '@univerjs/data-validation'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import type { Move, MoveAxis } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  CF_MUTATIONS,
  DEFINED_NAME_MUTATIONS,
  DV_MUTATIONS,
  FILTER_MUTATIONS,
  NOTE_MUTATIONS,
} from './app-constants'
import { movedFormat } from './format-rules'
import { movedRule } from './moved-file-state'
import type { UniverRuntime } from './univer-state'

/** The parameters of the mutations that only follow rows or columns: Undo and Redo run the
 *  same objects again. */
const followers = new WeakSet<object>()
/** A silent one is the note plugin's second pass over notes that have moved. */
export const onlyFollows = (params: unknown): boolean =>
  followers.has(params as object) || (params as { silent?: boolean }).silent === true

type Mutations = { redos: IMutationInfo[]; undos: IMutationInfo[] }

const RANGE_SHIFTS: Record<string, readonly ['insert-cells' | 'delete-cells', MoveAxis]> = {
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

/** The changes a command makes; none when it moves cells but no rule (a sort), undefined when it
 *  moves nothing. `here`: the sheet of a command that does not name one. */
function movesOfCommand(
  { id, params }: ICommandInfo,
  here: string,
  nameOf: (sheetId: string | undefined) => string,
  visible: (rows: IRange, sheetId: string) => IRange[],
): Move[] | undefined {
  if (id === EffectRefRangId.ReorderRangeCommandId) return []
  const { range, fromRange, toRange, subUnitId, fromSubUnitId, toSubUnitId } = (params ?? {}) as {
    range?: IRange
    fromRange?: IRange
    toRange?: IRange
    subUnitId?: string
    fromSubUnitId?: string
    toSubUnitId?: string
  }
  const lines = LINE_SHIFTS[id]
  if (lines && range) {
    const [kind, axis] = lines
    // rows a filter hides are not deleted; the last go first
    const hides = kind === 'delete' && axis === 'row'
    const spans = hides ? visible(range, subUnitId ?? here).reverse() : [range]
    return spans.map(({ startRow, endRow, startColumn, endColumn }) => {
      const [at, end] = axis === 'row' ? [startRow, endRow] : [startColumn, endColumn]
      return { kind, axis, sheet: nameOf(subUnitId ?? here), at, count: end - at + 1 }
    })
  }
  const cells = RANGE_SHIFTS[id]
  if (cells && range)
    return [{ kind: cells[0], axis: cells[1], sheet: nameOf(subUnitId ?? here), area: range }]
  if (id === EffectRefRangId.MoveRowsCommandId && fromRange && toRange)
    return [
      {
        kind: 'reorder',
        axis: 'row',
        sheet: nameOf(subUnitId ?? here),
        from: fromRange.startRow,
        count: fromRange.endRow - fromRange.startRow + 1,
        before: toRange.startRow,
      },
    ]
  if (id === EffectRefRangId.MoveRangeCommandId && fromRange && toRange)
    return [
      {
        kind: 'block',
        sheet: nameOf(fromSubUnitId ?? here),
        from: fromRange,
        toSheet: nameOf(toSubUnitId ?? fromSubUnitId ?? here),
        toRow: toRange.startRow,
        toColumn: toRange.startColumn,
      },
    ]
  return undefined
}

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

const isRule = ({ id }: IMutationInfo): boolean => CF_MUTATIONS.has(id) || DV_MUTATIONS.has(id)
const isMark = (info: IMutationInfo): boolean =>
  isRule(info) ||
  [FILTER_MUTATIONS, NOTE_MUTATIONS, DEFINED_NAME_MUTATIONS].some((marks) => marks.has(info.id))

export function installLineMoves(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const interceptors = injector.get(SheetInterceptorService)
  const own = interceptors.onCommandExecute.bind(interceptors)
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
    const result = own(info)
    const workbook = instances.getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
    if (!workbook) return result
    const sheets = workbook.getSheets()
    const nameOf = (sheetId: string | undefined) =>
      sheets.find((sheet) => sheet.getSheetId() === sheetId)?.getName() ?? ''
    const unitId = workbook.getUnitId()
    const here = asked ?? workbook.getActiveSheet().getSheetId()
    const moves = movesOfCommand(info, here, nameOf, (rows, sheetId) =>
      getVisibleRanges([rows], injector, unitId, sheetId),
    )
    if (moves === undefined) return result
    const rules: Mutations = { redos: [], undos: [] }
    const add = ({ redos, undos }: Mutations) => {
      rules.redos.push(...redos)
      rules.undos.push(...undos)
    }
    const formats =
      injector.has(ConditionalFormattingRuleModel) && injector.get(ConditionalFormattingRuleModel)
    const validations =
      injector.has(SheetDataValidationModel) && injector.get(SheetDataValidationModel)
    for (const sheet of moves.length > 0 ? sheets : []) {
      if (formats)
        add(
          moveFormats(formats, unitId, sheet, moves, (params) =>
            DeleteConditionalRuleMutationUndoFactory(injector, params),
          ),
        )
      if (validations) add(moveValidations(validations, unitId, sheet, moves))
    }
    const others = (list: IMutationInfo[] | undefined) =>
      (list ?? []).filter((mutation) => !isRule(mutation))
    const all = {
      preRedos: others(result.preRedos),
      redos: [...others(result.redos), ...rules.redos],
      preUndos: others(result.preUndos),
      undos: [...others(result.undos), ...rules.undos],
    }
    // the save knows no sort, no inserted or deleted cells and no block that goes to another
    // sheet: what those move is written
    const [move] = moves
    const saved =
      move?.kind === 'block'
        ? move.toSheet === move.sheet
        : move && ['insert', 'delete', 'reorder'].includes(move.kind)
    if (saved)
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
