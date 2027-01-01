// SPDX-License-Identifier: Apache-2.0
// What the grid's formulas say after cells moved, and the one word the journal gets for it
// (docs/spec/editors/spreadsheet.md, Moved references). Univer computes, but its two rewriters
// read a formula through its lexer and lose what that does not know, so both are ours here, and so
// are the names when lines come or go: the same functions that write the file.
import {
  CommandType,
  ICommandService,
  IUniverInstanceService,
  UniverInstanceType,
  type ICommandInfo,
  type IMutationInfo,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import {
  IDefinedNamesService,
  LexerTreeBuilder,
  SetDefinedNameMutation,
} from '@univerjs/engine-formula'
import { SetRangeValuesMutation } from '@univerjs/sheets'
import { UpdateDefinedNameController, UpdateFormulaController } from '@univerjs/sheets-formula'
import { FormulaReorderController } from '@univerjs/sheets-formula-ui'
import {
  cellMover,
  moveFormula,
  offsetFormula,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import type { sessionColumns } from './calculated-columns'
import type { GridMove } from './grid-moves'
import type { UniverRuntime } from './univer-state'

/**
 * Tells the journal that cells moved, in place of the mutations that move them, once the grid
 * has its new formulas. A mark without `op` comes before the many mutations that insert or
 * delete cells. `op` is the same object when undone and done again; it names sheets by id.
 */
export const CELLS_MOVED_MUTATION = 'gladoffice.mutation.cells-moved'
export interface CellsMovedParams {
  readonly unitId: string
  readonly subUnitId: string
  readonly op?: GridMove['op']
  readonly undo?: boolean
}

// Univer spreads formula mutation parameters when it merges a paste.
const follower = Symbol()
/** Marks what is no edit, as the journal has the move itself. */
export const follows = <Params extends object>(params: Params): Params =>
  Object.assign(params, { [follower]: true })
/** A silent one is the note plugin's second pass over notes that have moved. */
export const onlyFollows = (params: unknown): boolean =>
  follower in (params as object) || (params as { silent?: boolean }).silent === true

/** What Univer makes of a command (getReferenceMoveParams) and writes the formulas by. */
interface ReferenceMove {
  readonly unitId: string
  sheetId: string
  readonly targetSheetId?: string
  readonly range?: IRange
  rangeFilteredRows?: number[]
}

interface FormulaItem {
  readonly f: string
  readonly si?: string
  readonly x?: number
  readonly y?: number
}
export type SheetFormulas = Record<number, Record<number, FormulaItem>>
type FormulaData = Record<string, Record<string, SheetFormulas | undefined> | undefined>
interface Mutations {
  readonly undos: IMutationInfo[]
  readonly redos: IMutationInfo[]
  readonly preUndos?: IMutationInfo[]
  readonly preRedos?: IMutationInfo[]
}

interface Rewriter {
  _getUpdateFormula(command: ICommandInfo): Mutations
  _getFormulaReferenceMoveInfo(
    formulas: FormulaData,
    names: unknown,
    move: ReferenceMove,
  ): { newFormulaData: FormulaData }
}
interface NameRewriter {
  _getUpdateDefinedNameMutations(workbook: Workbook, move: ReferenceMove): Mutations
}
interface Reorderer {
  _reorderFormula(params: { readonly unitId: string; readonly subUnitId: string }): Mutations
}

/** Every formula the moves change, at the place it stood, or for one that goes to another sheet
 *  at the place it goes to: Univer writes the first where the cell went, the second as it is. */
function movedFormulas(
  formulas: FormulaData,
  move: ReferenceMove,
  moves: readonly Move[],
  workbook: Workbook,
  session: ReturnType<typeof sessionColumns>,
): FormulaData {
  const crosses = moves.find((step) => step.kind === 'block' && step.toSheet !== step.sheet)
  const changed: Record<string, SheetFormulas> = {}
  const put = (sheetId: string, row: number, column: number, f: string) => {
    const rows = (changed[sheetId] ??= {})
    ;(rows[row] ??= {})[column] = { f }
  }
  for (const [sheetId, rows] of Object.entries(formulas[move.unitId] ?? {})) {
    const home = workbook.getSheetBySheetId(sheetId)?.getName()
    if (home === undefined || !rows) continue
    const go = crosses && cellMover(home, crosses)
    for (const [row, columns] of Object.entries(rows))
      for (const [column, { f, si, x = 0, y = 0 }] of Object.entries(columns)) {
        const to = go?.(Number(row), Number(column))
        if (to === null) continue
        const other = to && to.sheet !== home ? to : undefined
        const original = offsetFormula(f, y, x)
        if (sheetId === move.sheetId)
          for (const { scan } of session) scan.add(Number(row), Number(column), original)
        const text = moves.reduce(
          (formula, step) => moveFormula(formula, home, step, other?.sheet),
          original,
        )
        if (other) put(move.targetSheetId!, other.row, other.column, text)
        // the cells of a shared formula part ways when their references do
        else if (text !== f || si) put(sheetId, Number(row), Number(column), text)
      }
  }
  return { [move.unitId]: changed }
}

const mark = (params: CellsMovedParams): IMutationInfo => ({ id: CELLS_MOVED_MUTATION, params })

/** Instance overrides, as Univer has no seam for either rewriter. `current` is the command they
 *  are asked about. */
export function installFormulaMoves(
  runtime: UniverRuntime,
  current: () => (GridMove & { session: ReturnType<typeof sessionColumns> }) | undefined,
): void {
  const injector = runtime.univer.__getInjector()
  if (!injector.has(UpdateFormulaController)) return
  const tagged = (mutations: IMutationInfo[]) => {
    for (const { id, params } of mutations) if (id === SetRangeValuesMutation.id) follows(params!)
    return mutations
  }
  injector
    .get(ICommandService)
    .registerCommand({ id: CELLS_MOVED_MUTATION, type: CommandType.MUTATION, handler: () => true })

  const lexer = injector.get(LexerTreeBuilder)
  lexer.moveFormulaRefOffset = (formula, columns, rows, ignoreAbsolute) =>
    offsetFormula(formula, rows, columns, ignoreAbsolute)

  const rewriter = injector.get(UpdateFormulaController) as unknown as Rewriter
  const update = rewriter._getUpdateFormula.bind(rewriter)
  const info = rewriter._getFormulaReferenceMoveInfo.bind(rewriter)
  rewriter._getFormulaReferenceMoveInfo = (formulas, names, move) => {
    const workbook = injector
      .get(IUniverInstanceService)
      .getUnit<Workbook>(move.unitId, UniverInstanceType.UNIVER_SHEET)
    const known = current()
    // what is left to Univer are the names of tables
    if (!known || !workbook) return info(formulas, names, move)
    // Univer takes the sheet on screen for that of the deletes and of dragged rows
    move.sheetId = known.sheetId
    if (move.rangeFilteredRows && move.range)
      move.rangeFilteredRows =
        workbook.getSheetBySheetId(known.sheetId)?.getRangeFilterRows(move.range) ?? []
    return { newFormulaData: movedFormulas(formulas, move, known.moves, workbook, known.session) }
  }
  rewriter._getUpdateFormula = (command) => {
    const mutations = update(command)
    const known = current()
    // a new name is no operation of the save: the formulas that say it are edits
    if (!known || known.moves.some(({ kind }) => kind === 'rename-name')) return mutations
    const { op, sheetId: subUnitId } = known
    const undos = tagged(mutations.undos)
    const redos = tagged(mutations.redos)
    if (!op || op.kind === 'sort-rows') return { undos, redos }
    const unitId = runtime.univerAPI.getActiveWorkbook()!.getId()
    const at = { unitId, subUnitId }
    const done = mark({ ...at, op })
    const undone = mark({ ...at, op, undo: true })
    if (op.kind === 'move-range' || op.kind === 'remove-sheet')
      return { redos: [...redos, done], undos: [...undos, undone] }
    // Univer runs the undos of these the other way round
    return {
      preRedos: [mark(at)],
      redos: [...redos, done],
      preUndos: [mark(at)],
      undos: [undone, ...undos],
    }
  }

  const namer = injector.get(UpdateDefinedNameController) as unknown as NameRewriter
  const updateNames = namer._getUpdateDefinedNameMutations.bind(namer)
  namer._getUpdateDefinedNameMutations = (workbook, move) => {
    const moves = current()?.moves ?? []
    // Univer leaves a name for whole lines, `$4:$4`, where it is when a line before them goes
    if (!moves.some(({ kind }) => kind === 'insert' || kind === 'delete'))
      return updateNames(workbook, move)
    const unitId = workbook.getUnitId()
    const names = Object.values(injector.get(IDefinedNamesService).getDefinedNameMap(unitId) ?? {})
    const changed = names.flatMap((name) => {
      const now = moves.reduce((text, step) => moveFormula(text, '', step), name.formulaOrRefString)
      return now === name.formulaOrRefString ? [] : [{ name, now }]
    })
    const set = (params: object) => ({ id: SetDefinedNameMutation.id, params })
    return {
      redos: changed.map(({ name, now }) => set({ unitId, ...name, formulaOrRefString: now })),
      undos: changed.map(({ name }) => set({ unitId, ...name })),
    }
  }

  if (!injector.has(FormulaReorderController)) return
  const reorderer = injector.get(FormulaReorderController) as unknown as Reorderer
  const reorder = reorderer._reorderFormula.bind(reorderer)
  reorderer._reorderFormula = (params) => {
    const { undos, redos } = reorder(params)
    const op = current()?.op
    if (!op) return { undos, redos }
    const at = { unitId: params.unitId, subUnitId: params.subUnitId, op }
    return {
      redos: [...tagged(redos), mark(at)],
      undos: [...tagged(undos), mark({ ...at, undo: true })],
    }
  }
}
