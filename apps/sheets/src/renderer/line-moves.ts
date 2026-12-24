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
  type IMutationInfo,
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

/** moves of names, which take no cell along */
const NAMING = new Set<Move['kind']>(['rename', 'rename-name', 'remove-sheet'])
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
    const cellsGo = known?.moves.some(({ kind }) => !NAMING.has(kind))
    if (!workbook || !known || !cellsGo) return result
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
    for (const sheet of workbook.getSheets()) {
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
