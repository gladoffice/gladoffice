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
  CommandType,
  ICommandService,
  UniverInstanceType,
  type ICommandInfo,
  type IMutation,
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
import {
  EffectRefRangId,
  FormulaRefRangeService,
  SheetInterceptorService,
} from '@univerjs/preset-sheets-core'
import {
  AddDataValidationMutation,
  RemoveDataValidationMutation,
  UpdateDataValidationMutation,
  UpdateRuleType,
} from '@univerjs/data-validation'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { TableManager } from '@univerjs/preset-sheets-table'
import {
  moveRange,
  moveRule,
  type Move,
  type MoveAxis,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { areaText } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import {
  CF_MUTATIONS,
  DEFINED_NAME_MUTATIONS,
  DV_MUTATIONS,
  FILTER_MUTATIONS,
  NOTE_MUTATIONS,
} from './app-constants'
import type { UniverRuntime } from './univer-state'
import { learnFileCriteria } from './univer-sync/filters'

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

/** The change a command makes; null when it moves cells but no rule (a sort), undefined when it
 *  moves nothing. `here`: the sheet of a command that does not name one. */
function moveOfCommand(
  { id, params }: ICommandInfo,
  here: string,
  nameOf: (sheetId: string | undefined) => string,
): Move | null | undefined {
  if (id === EffectRefRangId.ReorderRangeCommandId) return null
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
    const [at, end] =
      axis === 'row' ? [range.startRow, range.endRow] : [range.startColumn, range.endColumn]
    return { kind, axis, sheet: nameOf(subUnitId ?? here), at, count: end - at + 1 }
  }
  const cells = RANGE_SHIFTS[id]
  if (cells && range)
    return { kind: cells[0], axis: cells[1], sheet: nameOf(subUnitId ?? here), area: range }
  if (id === EffectRefRangId.MoveRowsCommandId && fromRange && toRange)
    return {
      kind: 'reorder',
      axis: 'row',
      sheet: nameOf(subUnitId ?? here),
      from: fromRange.startRow,
      count: fromRange.endRow - fromRange.startRow + 1,
      before: toRange.startRow,
    }
  if (id === EffectRefRangId.MoveRangeCommandId && fromRange && toRange)
    return {
      kind: 'block',
      sheet: nameOf(fromSubUnitId ?? here),
      from: fromRange,
      toSheet: nameOf(toSubUnitId ?? fromSubUnitId ?? here),
      toRow: toRange.startRow,
      toColumn: toRange.startColumn,
    }
  return undefined
}

/** Where a conditional format holds formulas. */
function formulaSlots({ rule }: IConditionFormattingRule): { value?: unknown }[] {
  const { type, subType, config } = rule as {
    type: string
    subType?: string
    config?: { min: object; max: object } | { value: object }[]
  }
  const slots: { value?: unknown }[] =
    type === 'highlightCell'
      ? subType === 'formula'
        ? [rule as { value?: unknown }]
        : []
      : Array.isArray(config)
        ? config.map((stop) => stop.value)
        : config
          ? [config.min, config.max]
          : []
  return slots.filter(({ value }) => isFormula(value))
}
const isFormula = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('=')

/** A rule of the grid after `move`: null when it stays as it is, else the rules it becomes.
 *  Univer counts the formulas of formats too from the first cell of the first range. */
function moved(ranges: readonly IRange[], formulas: readonly string[], sheet: string, move: Move) {
  const before = { kind: 'validation' as const, ranges: ranges.map(areaText).join(' '), formulas }
  const after = moveRule(before, sheet, move)
  const [only] = after
  if (
    after.length === 1 &&
    only!.ranges === before.ranges &&
    only!.formulas.every((formula, at) => formula === formulas[at])
  )
    return null
  return after.map((rule) => ({
    ranges: rule.ranges.split(' ').map((ref): IRange => ({ ...parseRange(ref) })),
    formulas: rule.formulas,
  }))
}

function moveFormats(
  model: ConditionalFormattingRuleModel,
  unitId: string,
  sheet: Worksheet,
  move: Move,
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
    const formulas = formulaSlots(rule).map(({ value }) => value as string)
    const after = moved(rule.ranges, formulas, sheet.getName(), move)
    if (after === null) continue
    if (after.length === 0) {
      redos.push({ id: DeleteConditionalRuleMutation.id, params: { ...at, cfId } })
      undos.deleted.push(...undoOfDelete({ ...at, cfId }))
      continue
    }
    let previous = cfId
    after.forEach((part, index) => {
      const next: IConditionFormattingRule = { ...Tools.deepClone(rule), ranges: part.ranges }
      formulaSlots(next).forEach((slot, n) => (slot.value = part.formulas[n]))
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
  move: Move,
): Mutations {
  const subUnitId = sheet.getSheetId()
  // a move of rules by the program, which Univer does not check as a rule typed in
  const at = { unitId, subUnitId, source: 'patched' }
  const redos: IMutationInfo[] = []
  const undos: IMutationInfo[] = []
  model.getRules(unitId, subUnitId).forEach((rule, index) => {
    const { uid: ruleId, ranges, formula1, formula2 } = rule
    const formulas = [formula1, formula2].filter(isFormula)
    const after = moved(ranges, formulas, sheet.getName(), move)
    if (after === null) return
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

/** Moves a table with everything it holds. Univer's own range change takes a shift to the side for
 *  columns added and removed. */
const MoveTableMutation: IMutation<{ unitId: string; tableId: string; range: IRange }> = {
  id: 'sheet.mutation.move-table',
  type: CommandType.MUTATION,
  handler: (accessor, { unitId, tableId, range }) => {
    const manager = accessor.get(TableManager)
    const table = manager.getTableById(unitId, tableId)
    if (!table) return false
    const at = { unitId, subUnitId: table.getSubunitId(), tableId }
    const oldRange = table.getRange()
    table.setRange(range)
    manager['_tableRangeChanged$'].next({ ...at, range, oldRange })
    return true
  },
}

/** Univer's tables stay where a dragged block left them; from another sheet the save writes the
 *  cells, and its table stays. */
function moveTables(injector: Injector, unitId: string, subUnitId: string, move?: Move | null) {
  if (move?.kind !== 'block' || move.toSheet !== move.sheet || !injector.has(TableManager))
    return []
  const tables = injector.get(TableManager).getTablesBySubunitId(unitId, subUnitId)
  return tables.map((table) => {
    const range = table.getRange()
    const from = areaText(range)
    const to = moveRange(from, move.sheet, move) ?? from
    const at = { unitId, tableId: table.getId() }
    const put = (range: IRange): IMutationInfo[] =>
      to === from ? [] : [{ id: MoveTableMutation.id, params: { ...at, range } }]
    const area = parseRange(to)
    return { was: range, area, redos: put(area), undos: put(range) }
  })
}

/** Whether a dragged block would lay a table over another or the sheet's filter, which no file can
 *  hold; one that already stands there, as a filter does in its table, may. */
export function laysTableOnTable(
  { univer, univerAPI }: UniverRuntime,
  info: ICommandInfo,
  sheetId: string,
) {
  const workbook = univerAPI.getActiveWorkbook()!
  const move = moveOfCommand(info, sheetId, String)
  const tables = moveTables(univer.__getInjector(), workbook.getId(), sheetId, move)
  if (!move || tables.length === 0) return false
  const places = tables.map(({ was, area }) => [was, area] as const)
  const filter = workbook.getSheetBySheetId(sheetId)?.getFilter()?.getRange().getA1Notation()
  if (filter)
    places.push([parseRange(filter), parseRange(moveRange(filter, sheetId, move) ?? filter)])
  return places.some(([was, is], at) =>
    places.slice(at + 1).some(([b, now]) => areasOverlap(is, now) && !areasOverlap(was, b)),
  )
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
  // Univer hands the deletes on without the sheet they were asked for
  let asked: string | undefined
  const listener = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.BeforeCommandExecute,
    ({ id, params }) => {
      if (/^sheet\.command\.(?:remove-(?:row|col)|(?:insert|delete)-range)/.test(id))
        asked = (params as { subUnitId?: string } | undefined)?.subUnitId
    },
  )

  interceptors.onCommandExecute = (info) => {
    const workbook = instances.getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
    if (!workbook) return own(info)
    const sheets = workbook.getSheets()
    const nameOf = (sheetId: string | undefined) =>
      sheets.find((sheet) => sheet.getSheetId() === sheetId)?.getName() ?? ''
    const move = moveOfCommand(info, asked ?? workbook.getActiveSheet().getSheetId(), nameOf)
    if (move !== undefined) for (const sheet of sheets) learnFileCriteria(injector, sheet)
    const result = own(info)
    if (move === undefined) return result
    const rules: Mutations = { redos: [], undos: [] }
    const add = ({ redos, undos }: Mutations) => {
      rules.redos.push(...redos)
      rules.undos.push(...undos)
    }
    const unitId = workbook.getUnitId()
    const formats =
      injector.has(ConditionalFormattingRuleModel) && injector.get(ConditionalFormattingRuleModel)
    const validations =
      injector.has(SheetDataValidationModel) && injector.get(SheetDataValidationModel)
    for (const sheet of move ? sheets : []) {
      if (sheet.getName() === move!.sheet)
        moveTables(injector, unitId, sheet.getSheetId(), move).forEach(add)
      if (formats)
        add(
          moveFormats(formats, unitId, sheet, move!, (params) =>
            DeleteConditionalRuleMutationUndoFactory(injector, params),
          ),
        )
      if (validations) add(moveValidations(validations, unitId, sheet, move!))
    }
    const losesRows = move?.kind === 'delete' && move.axis === 'row'
    const sheet = losesRows && sheets.find((one) => one.getName() === move.sheet)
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
    // the save knows no sort, no inserted or deleted cells and no block that goes to another
    // sheet: what those move is written, and so is a filter after any block, for the rows it hides
    const saved =
      move?.kind === 'block'
        ? move.toSheet === move.sheet
        : move && ['insert', 'delete', 'reorder'].includes(move.kind)
    if (saved)
      for (const mutation of Object.values(all).flat())
        if (isMark(mutation) && !(move?.kind === 'block' && FILTER_MUTATIONS.has(mutation.id)))
          followers.add(mutation.params as object)
    return all
  }

  // Univer registers every formula of a rule for its own movers, and throws at one that reads
  // a sheet that is gone
  const references = injector.has(FormulaRefRangeService) && injector.get(FormulaRefRangeService)
  if (references) {
    references.registerRangeFormula = () => toDisposable(() => {})
    references.registerFormula = () => toDisposable(() => {})
  }
  const command = injector.get(ICommandService).registerCommand(MoveTableMutation)
  return toDisposable(() => {
    command.dispose()
    listener.dispose()
    interceptors.onCommandExecute = own
  })
}
