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
  LocaleService,
  Rectangle,
  UniverInstanceType,
  type IDataValidationRule,
  type ICommandInfo,
  type IMutation,
  type IMutationInfo,
  type Injector,
  type IRange,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  SHEET_CONDITIONAL_FORMATTING_PLUGIN,
  AddConditionalRuleMutation,
  ConditionalFormattingRuleModel,
  DeleteConditionalRuleMutation,
  DeleteConditionalRuleMutationUndoFactory,
  MoveConditionalRuleMutation,
  SetConditionalRuleMutation,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import {
  CopySheetCommand,
  FormulaRefRangeService,
  SheetInterceptorService,
} from '@univerjs/preset-sheets-core'
import {
  SetRangeValuesCommand,
  type ISetRangeValuesCommandParams,
  SetRangeValuesMutation,
  discreteRangeToRange,
  type IDiscreteRange,
  rangeToDiscreteRange,
} from '@univerjs/sheets'
import {
  COPY_TYPE,
  ISheetClipboardService,
  PREDEFINED_HOOK_NAME_COPY,
  PREDEFINED_HOOK_NAME_PASTE,
} from '@univerjs/sheets-ui'
import {
  AddDataValidationMutation,
  RemoveDataValidationMutation,
  UpdateDataValidationMutation,
  UpdateRuleType,
} from '@univerjs/data-validation'
import type {
  IUpdateNoteMutationParams,
  IRemoveNoteMutationParams,
} from '@univerjs/preset-sheets-note'
import {
  DATA_VALIDATION_PLUGIN_NAME,
  SheetDataValidationModel,
} from '@univerjs/sheets-data-validation'
import {
  AddSheetTableMutation,
  DeleteSheetTableMutation,
  SetSheetTableMutation,
  type ISetSheetTableMutationParams,
  TableManager,
} from '@univerjs/preset-sheets-table'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  areasOf,
  areaText,
  moveRule,
  needsSheetReference,
  offsetInRule,
  moveRange,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import type { CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  CF_MUTATIONS,
  DEFINED_NAME_MUTATIONS,
  DV_MUTATIONS,
  FILTER_MUTATIONS,
  MOVE_RANGE_COMMAND,
  NOTE_MUTATIONS,
} from './app-constants'
import { edgeGrowth, tableColumn } from './table-growth'
import { takeColumnName } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { calculatedCells, sessionColumns } from './calculated-columns'
import { inverseOf } from './edit-journal-moves'
import { KeepFilteredRows, keepFilteredRows } from './filter-moves'
import { movedFormat, splitFormatId } from './format-rules'
import { sheetFilterOn } from './univer-sync/grid-filters'
import { follows, installFormulaMoves } from './formula-moves'
import { gridMoveOf, type GridMove } from './grid-moves'
import { t, type StringKey } from './i18n/locale'
import { movedRule, type RuleStep } from './moved-file-state'
import { tablesOn } from './table-references'
import { restripe, restripeMutation, restripeRows } from './table-stripes'
import { nameFilter, type LazyWorkbookState, type UniverRuntime } from './univer-state'

type Mutations = { redos: IMutationInfo[]; undos: IMutationInfo[] }

const isFormula = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('=')

type Arrival = { source: string; step: RuleStep }

function moveFormats(
  model: ConditionalFormattingRuleModel,
  unitId: string,
  sheet: Worksheet,
  moves: RuleStep[],
  undoOfDelete: (params: { unitId: string; subUnitId: string; cfId: string }) => IMutationInfo[],
  arrival?: Arrival,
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
  let last: string | undefined
  const visit = (rule: IConditionFormattingRule, incoming?: Arrival) => {
    const { cfId } = rule
    const after =
      movedFormat(rule, sheet.getName(), incoming ? [incoming.step] : moves) ?? (incoming && [rule])
    if (!after) {
      last = cfId
      return
    }
    if (incoming && !after.length) return
    if (after.length === 0) {
      redos.push({ id: DeleteConditionalRuleMutation.id, params: { ...at, cfId } })
      undos.deleted.push(...undoOfDelete({ ...at, cfId }))
      return
    }
    let previous = incoming ? last : cfId
    after.forEach((part, index) => {
      const next: IConditionFormattingRule = { ...part }
      if (!incoming && index === 0) {
        redos.push({ id: SetConditionalRuleMutation.id, params: { ...at, cfId, rule: next } })
        undos.old.push({
          id: SetConditionalRuleMutation.id,
          params: { ...at, cfId, rule: { ...rule } },
        })
        return
      }
      const id = model.createCfId(unitId, subUnitId)
      next.cfId = incoming ? id : splitFormatId(cfId, id)
      // a new rule comes to the front, where it would win over the others
      redos.push({ id: AddConditionalRuleMutation.id, params: { ...at, rule: next } })
      if (previous)
        redos.push({
          id: MoveConditionalRuleMutation.id,
          params: {
            ...at,
            start: { id: next.cfId, type: 'self' },
            end: { id: previous, type: 'after' },
          },
        })
      undos.copies.push({
        id: DeleteConditionalRuleMutation.id,
        params: { ...at, cfId: next.cfId },
      })
      previous = next.cfId
    })
    last = previous
  }
  for (const rule of model.getSubunitRules(unitId, subUnitId) ?? []) visit(rule)
  if (arrival)
    for (const rule of model.getSubunitRules(unitId, arrival.source) ?? []) visit(rule, arrival)
  return { redos, undos: [...undos.copies, ...undos.old, ...undos.deleted] }
}

function moveValidations(
  model: SheetDataValidationModel,
  unitId: string,
  sheet: Worksheet,
  moves: RuleStep[],
  arrival?: Arrival,
): Mutations {
  const subUnitId = sheet.getSheetId()
  // a move of rules by the program, which Univer does not check as a rule typed in
  const at = { unitId, subUnitId, source: 'patched' }
  const redos: IMutationInfo[] = []
  const undos: IMutationInfo[] = []
  type Validation = ReturnType<typeof model.getRules>[number]
  const visit = (rule: Validation, index: number, incoming?: Arrival) => {
    const { uid: ruleId, ranges, formula1, formula2 } = rule
    const formulas = [formula1, formula2].filter(isFormula)
    const after =
      movedRule(ranges, formulas, sheet.getName(), incoming ? [incoming.step] : moves) ??
      (incoming && [{ ranges, formulas }])
    if (!after || (incoming && !after.length)) return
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
      if (!incoming && copy === 0) {
        redos.push(update(next))
        undos.push(update({ ranges, formula1, formula2 }))
        return
      }
      const uid = generateRandomId()
      redos.push({
        id: AddDataValidationMutation.id,
        params: { ...at, rule: { ...Tools.deepClone(rule), ...next, uid } },
      })
      undos.unshift({ id: RemoveDataValidationMutation.id, params: { ...at, ruleId: uid } })
    })
  }
  model.getRules(unitId, subUnitId).forEach((rule, i) => visit(rule, i))
  if (arrival) model.getRules(unitId, arrival.source).forEach((rule, i) => visit(rule, i, arrival))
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
    // one made in this session went with its header row
    if (!table) return true
    const at = { unitId, subUnitId: table.getSubunitId(), tableId }
    const oldRange = table.getRange()
    table.setRange(range)
    manager['_tableRangeChanged$'].next({ ...at, range, oldRange })
    return true
  },
}

/** Univer's tables stay where they are when cells or whole rows are dragged, and end wrong after a
 *  deletion of rows across their end: they are put where the save puts them, a table with a block
 *  when all its cells go. On a sheet that is not open Univer's plugin sees no deletion at all. A table
 *  made in this session that lost its header or all its data goes, as it does in the journal. */
function moveTables(injector: Injector, unitId: string, known: GridMove | undefined) {
  const { op, moves = [], sheetId = '' } = known ?? {}
  const workbook = injector.get(IUniverInstanceService).getUnit<Workbook>(unitId)
  const open = workbook?.getActiveSheet().getSheetId() === sheetId
  const rows = moves.filter(
    (move) => (move.kind === 'delete' && (move.axis === 'row' || !open)) || move.kind === 'reorder',
  )
  if (op ? op.kind === 'remove-sheet' : rows.length === 0) return []
  if (!injector.has(TableManager)) return []
  const tables = injector.get(TableManager).getTablesBySubunitId(unitId, sheetId)
  return tables.map((table) => {
    const was = table.getRange()
    const after = (area: string | null, move: Move) => area && moveRange(area, move.sheet, move)
    const ref = op ? null : rows.reduce(after, areaText(was) as string | null)
    const header = rows.reduce(after, areaText({ ...was, endRow: was.startRow }) as string | null)
    const area = op ? shiftCellArea(was, [op as CellMoveOp])! : ref ? areasOf(ref)[0]! : was
    const at = { unitId, tableId: table.getId() }
    const lost = !op && (header === null ? !open : header === ref && was.endRow > was.startRow)
    if (lost && at.tableId.startsWith('ai-table-')) {
      const { name, range, columns, filters, options } = table.toJSON()
      const own = { ...at, subUnitId: sheetId }
      const all = { ...options, columns, filters: filters.tableColumnFilterList }
      const header = columns.map(({ displayName }) => displayName)
      const back = { ...own, name, range, header, options: all }
      return {
        was,
        area: was,
        redos: [{ id: DeleteSheetTableMutation.id, params: own }],
        undos: [{ id: AddSheetTableMutation.id, params: back }],
      }
    }
    const put = (range: IRange): IMutationInfo[] =>
      areaText(area) === areaText(was)
        ? []
        : [{ id: MoveTableMutation.id, params: { ...at, range } }]
    return { was, area, redos: put(area), undos: put(was) }
  })
}

/** Univer's own text for it. */
export const TABLE_ON_TABLE = 'sheets-table-ui.tableRangeWithOtherTableError'

export function tableMoveRefusal(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  info: ICommandInfo,
) {
  const workbook = runtime.univerAPI.getActiveWorkbook()!
  const injector = runtime.univer.__getInjector()
  const known = gridMoveOf(info, undefined, runtime, state)
  if (known?.op?.kind !== 'move-range') return
  if (known.op.toSheet && state) {
    const { from } = known.op
    for (const { area, headers, totals } of tablesOn(state, known.sheetId)) {
      if (!area || !areasOverlap(from, area)) continue
      const header = headers && from.startRow < area.startRow + headers
      const total = totals && from.endRow > area.endRow - totals
      if (header || total || Rectangle.contains(from, area)) return t('appTableMoveAcrossSheets')
    }
    return
  }
  const places = moveTables(injector, workbook.getId(), known)
  if (!places.length) return
  const was = state && sheetFilterOn(runtime, state, known.sheetId)?.range
  if (was) places.push({ was, area: shiftCellArea(was, [known.op])!, redos: [], undos: [] })
  const overlap = places.some((a, at) =>
    places.slice(at + 1).some((b) => areasOverlap(a.area, b.area) && !areasOverlap(a.was, b.was)),
  )
  if (overlap) return injector.get(LocaleService).t(TABLE_ON_TABLE)
}

export function ruleMutations(
  injector: Injector,
  unit: string,
  sheet: Worksheet,
  moves: RuleStep[],
  arrival?: Arrival,
  all = true,
): Mutations {
  const formats =
    injector.has(ConditionalFormattingRuleModel) && injector.get(ConditionalFormattingRuleModel)
  const undo = (params: Parameters<typeof DeleteConditionalRuleMutationUndoFactory>[1]) =>
    DeleteConditionalRuleMutationUndoFactory(injector, params)
  const result: Mutations = formats
    ? moveFormats(formats, unit, sheet, moves, undo, arrival)
    : { redos: [], undos: [] }
  if (all && injector.has(SheetDataValidationModel)) {
    const dv = moveValidations(injector.get(SheetDataValidationModel), unit, sheet, moves, arrival)
    result.redos.push(...dv.redos)
    result.undos.push(...dv.undos)
  }
  return result
}

/** Univer pastes a cut as a move without running the command. */
export function refuseTablePaste(
  runtime: UniverRuntime,
  state: { readonly current: LazyWorkbookState | null },
  setMessage: (text: string) => void,
): void {
  const injector = runtime.univer.__getInjector()
  type Place = { subUnitId: string }
  type Source = Place & {
    unitId: string
    copyId: string
    copyType: string
    range: IDiscreteRange & { bounds: IRange }
  }
  const clipboard = injector.get(ISheetClipboardService) as ISheetClipboardService & {
    _pasteUSM(
      data: unknown,
      target: Place & { pastedRange: IDiscreteRange },
      type: string,
      source?: Source,
    ): boolean
  }
  // The cached rows omit filtered rows, even at the ends of the cut.
  const generate = clipboard.generateCopyContent.bind(clipboard)
  clipboard.generateCopyContent = (book, sheet, range, options) => {
    const content = generate(book, sheet, range, options)
    if (options?.copyType === 'CUT') Object.assign(content!.discreteRange, { bounds: range })
    // Copy Formula Only runs no other hook
    const all = options?.copyHookType !== PREDEFINED_HOOK_NAME_COPY.SPECIAL_COPY_FORMULA_ONLY
    collected = all ? content?.copyId : undefined
    return content
  }
  // The rule hooks hold the rules of the newest copy only, and an older one can be pasted.
  let collected: string | undefined
  const ids = [SHEET_CONDITIONAL_FORMATTING_PLUGIN, DATA_VALIDATION_PLUGIN_NAME]
  const ruleHooks = () => clipboard.getClipboardHooks().filter(({ id }) => ids.includes(id))
  const collectRules = ({ copyId, unitId, subUnitId, range }: Source) => {
    if (copyId === collected) return
    collected = copyId
    const area = discreteRangeToRange(range)
    const shown = injector.invoke((get) => rangeToDiscreteRange(area, get, unitId, subUnitId))
    // rules are collected by shown row: after a filter they would land on other cells, so none
    const sheet = shown?.rows.join() === range.rows.join() ? subUnitId : 'none'
    for (const hook of ruleHooks()) hook.onBeforeCopy?.(unitId, sheet, area, COPY_TYPE.COPY)
  }
  // The plugins register after render. Cuts already run the move interceptor.
  let wrapped = false
  const paste = clipboard._pasteUSM
  clipboard._pasteUSM = function (data, target, type, source) {
    if (!wrapped && source && type === PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE) {
      for (const hook of ruleHooks()) {
        const original = hook.onPasteCells!
        hook.onPasteCells = (...args) => {
          if (args[3].copyType === 'CUT') return { redos: [], undos: [] }
          const result = original(...args)
          const [from] = args
          if (!from) return result
          if (hook.id !== DATA_VALIDATION_PLUGIN_NAME)
            return { ...result, redos: pastedFormats(injector, from, result.redos) }
          for (const { id, params } of result.redos) {
            if (id !== AddDataValidationMutation.id) continue
            // Univer rebases updates, but a new rule keeps the source bounds and prefixes its ID with the sheet ID.
            const { rule } = params as { rule: IDataValidationRule }
            const uid = rule.uid.slice(from.subUnitId.length + 1)
            const sourceRule = injector
              .get(SheetDataValidationModel)
              .getRuleById(from.unitId, from.subUnitId, uid)!
            const base = sourceRule.ranges[0]!
            const origin = rule.ranges[0]!
            const rows = origin.startRow - base.startRow
            const columns = origin.startColumn - base.startColumn
            for (const key of ['formula1', 'formula2'] as const) {
              const value = rule[key]
              if (isFormula(value)) rule[key] = offsetInRule(value, rows, columns)
            }
          }
          return result
        }
      }
      wrapped = true
    }
    if (source?.copyType === 'CUT' && type === PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE) {
      const { subUnitId, range } = source
      const params = {
        subUnitId,
        toSubUnitId: target.subUnitId,
        fromRange: subUnitId === target.subUnitId ? discreteRangeToRange(range) : range.bounds,
        toRange: discreteRangeToRange(target.pastedRange),
      }
      const refusal = tableMoveRefusal(runtime, state.current, { id: MOVE_RANGE_COMMAND, params })
      if (refusal) {
        setMessage(refusal)
        return false
      }
    }
    const grow =
      source?.copyType !== 'CUT' &&
      edgeGrowth(
        runtime,
        state.current,
        ruleMutations,
        target.subUnitId,
        discreteRangeToRange(target.pastedRange),
      )
    if (source?.copyType === 'COPY') collectRules(source)
    const ok = paste.call(this, data, target, type, source)
    if (ok && grow) grow()
    return ok
  }
}

/** The rows or columns a command inserts or deletes, without the rows a filter hides. */
export function commandLines(runtime: UniverRuntime, command: ICommandInfo) {
  const asked = { ...command, id: command.id.replace(/-by-range$/, '') }
  const moves = gridMoveOf(asked, undefined, runtime, null)?.moves ?? []
  return moves.flatMap((move) => (move.kind === 'delete' || move.kind === 'insert' ? [move] : []))
}

/** The message for dragged rows that would part a table from its header or totals row, which the
 *  save refuses. */
export function partedTable(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  info: ICommandInfo,
): StringKey | undefined {
  const { sheetId = '', moves: [move] = [] } = gridMoveOf(info, undefined, runtime, state) ?? {}
  if (move?.kind !== 'reorder') return undefined
  const { from, count, before } = move
  // the dragged rows and those they pass change places
  const first = Math.min(from, before)
  const second = before < from ? from : from + count
  const end = Math.max(from + count, before)
  for (const { area, headers, totals } of tablesOn(state, sheetId)) {
    if (!area) continue
    const { startRow, endRow } = area
    const whole = startRow >= first && endRow < end && (endRow < second || startRow >= second)
    const moves = (from: number, count: number) => count > 0 && from < end && from + count > first
    if (whole) continue
    if (moves(startRow, headers)) return 'appTableNeedsRows'
    if (moves(endRow - totals + 1, totals)) return 'appTableTotalsRow'
  }
  return undefined
}

/** Gives the rules of a copied sheet the ids by which the save knows the file's. Univer has the
 *  first one added first, and what is added last comes first. */
function copyFormats(
  formats: ConditionalFormattingRuleModel,
  { params }: ICommandInfo,
  redos: IMutationInfo[],
): IMutationInfo[] {
  const { unitId, subUnitId } = params as { unitId: string; subUnitId: string }
  const source = formats.getSubunitRules(unitId, subUnitId) ?? []
  const added = redos.filter(({ id }) => id === AddConditionalRuleMutation.id)
  added.forEach(({ params }, at) => {
    ;(params as { rule: IConditionFormattingRule }).rule.cfId = source[at]!.cfId
  })
  return [...redos.filter((redo) => !added.includes(redo)), ...added.reverse()]
}

/** Univer adds each new rule of a paste on top of the last one and without its stop: here the first
 *  rule of the source is the first one of the copies too. */
function pastedFormats(
  injector: Injector,
  { unitId, subUnitId }: { unitId: string; subUnitId: string },
  redos: IMutationInfo[],
): IMutationInfo[] {
  const source = injector.get(ConditionalFormattingRuleModel).getSubunitRules(unitId, subUnitId)
  const places = new Map<IMutationInfo, number>()
  for (const redo of redos) {
    if (redo.id !== AddConditionalRuleMutation.id) continue
    const { rule } = redo.params as { rule: IConditionFormattingRule }
    const at = source?.findIndex((one) => one.rule === rule.rule) ?? -1
    if (at >= 0) rule.stopIfTrue = source![at]!.stopIfTrue
    places.set(redo, at)
  }
  const added = [...places.keys()].sort((a, b) => places.get(b)! - places.get(a)!)
  return redos.map((redo) => (places.has(redo) ? added.shift()! : redo))
}

const isRule = ({ id }: IMutationInfo): boolean => CF_MUTATIONS.has(id) || DV_MUTATIONS.has(id)
const isMark = (info: IMutationInfo): boolean =>
  isRule(info) ||
  [FILTER_MUTATIONS, NOTE_MUTATIONS, DEFINED_NAME_MUTATIONS].some((marks) => marks.has(info.id))

export function installLineMoves(
  runtime: UniverRuntime,
  state: { readonly current: LazyWorkbookState | null },
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const interceptors = injector.get(SheetInterceptorService)
  const own = interceptors.onCommandExecute.bind(interceptors)
  /** the command the plugins are asked about */
  let current: (GridMove & { session: ReturnType<typeof sessionColumns> }) | undefined
  installFormulaMoves(runtime, () => current)
  let grow: (() => void) | undefined
  const after = injector.get(ICommandService).onCommandExecuted(({ id }) => {
    if (id === SetRangeValuesCommand.id) grow?.()
  })
  // Univer hands the deletes on without the sheet they were asked for; a dragged row has none
  let asked: string | undefined
  const listener = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.BeforeCommandExecute,
    ({ id, params }) => {
      if (id === SetRangeValuesCommand.id) {
        const { redoUndoId, range, subUnitId } = params as ISetRangeValuesCommandParams
        grow =
          redoUndoId && range
            ? edgeGrowth(runtime, state.current, ruleMutations, subUnitId!, range)
            : undefined
      }
      if (id.startsWith('sheet.command.'))
        asked = (params as { subUnitId?: string } | undefined)?.subUnitId
    },
  )

  interceptors.onCommandExecute = (info) => {
    // the tables ask again within a deleted column: their columns keep their names in formulas
    if (current) return { redos: [], undos: [] }
    const known = gridMoveOf(info, asked, runtime, state.current)
    const session = known ? sessionColumns(state.current, known.sheetId, known.moves[0]) : []
    current = known && { ...known, session }
    let result: ReturnType<typeof own>
    try {
      result = own(info)
    } finally {
      current = undefined
    }
    if (info.id === CopySheetCommand.id) {
      const formats =
        injector.has(ConditionalFormattingRuleModel) && injector.get(ConditionalFormattingRuleModel)
      if (formats) result.redos = copyFormats(formats, info, result.redos)
      // Univer copies notes in source order but gives them new ids. Ids are local to a sheet.
      const isNote = ({ id }: IMutationInfo) => NOTE_MUTATIONS.has(id)
      const added = result.redos.filter(isNote)
      if (added.length) {
        const { subUnitId } = info.params as { subUnitId: string }
        const book = runtime.univerAPI.getActiveWorkbook()!
        const source = book.getSheetBySheetId(subUnitId)!.getNotes()
        const removed = result.undos.filter(isNote)
        added.forEach(({ params }, at) => {
          const { id } = source[at]!
          ;(params as IUpdateNoteMutationParams).note.id = id
          ;(removed[at]!.params as IRemoveNoteMutationParams).noteId = id
        })
      }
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
    // Univer overlays the table name on the raw header. Both must match the saved column.
    for (const { id, params } of result.redos) {
      if (id !== SetSheetTableMutation.id) continue
      const { subUnitId, tableId, config } = params as ISetSheetTableMutationParams
      const op = config.rowColOperation
      if (op?.operationType !== 'insert' || op.rowColType !== 'column') continue
      const table = injector.get(TableManager).getTableById(unitId, tableId)!
      const { startRow, startColumn } = table.getRange()
      const sheet = workbook.getSheetBySheetId(subUnitId)!
      const taken = new Set(
        Array.from({ length: table.getColumnsCount() }, (_, i) =>
          String(sheet.getCell(startRow, startColumn + i)?.v).toLowerCase(),
        ),
      )
      const header: Record<number, { v: string }> = {}
      op.columnsJson = Array.from({ length: op.count }, (_, i) => {
        const displayName = takeColumnName('', taken)
        header[op.index + i] = { v: displayName }
        return tableColumn(displayName)
      })
      rules.redos.push({
        id: SetRangeValuesMutation.id,
        params: { unitId, subUnitId, cellValue: { [startRow]: header } },
      })
    }
    moveTables(injector, unitId, known).forEach(add)
    const at = { unitId, subUnitId: known.sheetId }
    const steps: RuleStep[] = []
    const fills = calculatedCells(runtime, state.current, at, moves[0], steps, session)
    const block = moves[0]
    for (const sheet of workbook.getSheets()) {
      const arrival: Arrival | undefined =
        block?.kind === 'block' &&
        block.sheet !== block.toSheet &&
        block.toSheet === sheet.getName()
          ? {
              source: known.sheetId,
              step: (rule, format) =>
                moveRule(rule, block.sheet, block, true).filter(
                  (part) => !format || !needsSheetReference(rule, part),
                ),
            }
          : undefined
      const changes = sheet.getSheetId() === known.sheetId ? [...moves, ...steps] : moves
      add(ruleMutations(injector, unitId, sheet, changes, arrival))
    }
    const losesRows = moves.some((move) => move.kind === 'delete' && move.axis === 'row')
    const sheet = losesRows && workbook.getSheetBySheetId(known.sheetId)
    const counts = sheet
      ? onlyDeletedNotes(result.undos, (row) => sheet.getRowFiltered(row))
      : () => true
    // Univer takes the tables of the open sheet for those of the one whose rows are deleted
    const elsewhere = ({ id, params }: IMutationInfo) =>
      /-table$/.test(id) && (params as { subUnitId?: string }).subUnitId !== known.sheetId
    // a filter stays with its table when the block goes to another sheet; Univer lays it on its own
    // sheet, over the cells that have the block's new place there
    const leaves = known.op?.kind === 'move-range' && known.op.toSheet !== undefined
    const wrong = (mutation: IMutationInfo) =>
      isRule(mutation) || elsewhere(mutation) || (leaves && FILTER_MUTATIONS.has(mutation.id))
    const others = (list: IMutationInfo[] | undefined) =>
      (list ?? []).filter((mutation) => !wrong(mutation) && counts(mutation))
    rules.redos.push(...fills)
    const found = {
      preRedos: [...others(result.preRedos), ...restripe(at, moves[0])],
      redos: [...others(result.redos), ...rules.redos, ...restripeRows(at, moves)],
      preUndos: [...others(result.preUndos), ...restripe(at, inverseOf(moves[0]!))],
      undos: [...others(result.undos), ...rules.undos, ...restripeRows(at, moves, true)],
    }
    // a filter after a drag is an edit of it: other rows may be hidden
    const dragged = moves.some(({ kind }) => kind === 'block')
    const all = dragged ? found : keepFilteredRows(injector, found, at)
    const lostCriterion =
      all === found && moves.some((move) => move.kind === 'delete' && move.axis === 'column')
    for (const mutation of Object.values(all).flat()) {
      // named now: the command itself may select cells that have another filter
      if (FILTER_MUTATIONS.has(mutation.id)) nameFilter(mutation.params)
      if (steps.length && isRule(mutation)) continue
      if (isMark(mutation) && !((dragged || lostCriterion) && FILTER_MUTATIONS.has(mutation.id)))
        follows(mutation.params as object)
    }
    return all
  }

  // Univer registers every formula of a rule for its own movers, and throws at one that reads
  // a sheet that is gone
  const references = injector.has(FormulaRefRangeService) && injector.get(FormulaRefRangeService)
  if (references) {
    references.registerRangeFormula = () => toDisposable(() => {})
    references.registerFormula = () => toDisposable(() => {})
  }
  const commands = [MoveTableMutation, KeepFilteredRows, restripeMutation(state)].map((one) =>
    injector.get(ICommandService).registerCommand(one),
  )
  return toDisposable(() => {
    for (const command of commands) command.dispose()
    after.dispose()
    listener.dispose()
    interceptors.onCommandExecute = own
  })
}
