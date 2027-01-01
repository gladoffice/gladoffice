// SPDX-License-Identifier: Apache-2.0
// The file's own cells where the session has put them. The journal has only what the user wrote,
// so whoever reads the file after something moved asks here, and gets what the save will write
// (docs/spec/editors/spreadsheet.md, Moved references).
import type { IRange } from '@univerjs/core'
import {
  areasOf,
  cellMover,
  moveFormula,
  offsetFormula,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { isCellMove, moveOf, type CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { spillsDynamicArray } from '@gladoffice/xlsx-gateway/gateway/future-functions'
import {
  journalCellContentAt,
  resolveDuplicateSource,
  type EditJournal,
  type StructuralJournalOp,
} from './edit-journal'
import { givers, inverseOf, lastOperation, timeOf } from './edit-journal-moves'
import { movesNow, nameNow } from './moved-file-state'
import { lazySheetMeta, type LazyWorkbookState } from './univer-state'
import { fileToScreen, type Place } from './view-transform'

/** A cell of the file: its sheet, or a copy of that sheet, its place there, and what its formula
 *  has to know of its way: the sheet a block took it to, the rows a sort took it down. */
interface FileCell {
  readonly sheetId: string
  readonly row: number
  readonly column: number
  readonly way: ReadonlyMap<
    StructuralJournalOp,
    { readonly sheetId: string; readonly rows: number }
  >
}

/** What moved the cells of a sheet, in order; sheets are named by id. */
function historyOf(
  journal: EditJournal,
  sheetId: string,
  before: number,
): { op: StructuralJournalOp; move: Move }[] {
  const from = givers(journal)
  return [
    ...(journal.structuralOps.get(sheetId) ?? []).map((op) => ({ op, move: moveOf(op, sheetId) })),
    // a copy of the sheet that got the block has its cells too
    ...(journal.arrivals.get(sheetId) ?? []).map((op) => ({
      op,
      move: moveOf({ ...op, toSheet: sheetId } as CellMoveOp, from.get(op) ?? sheetId),
    })),
  ]
    .filter((step): step is { op: StructuralJournalOp; move: Move } => step.move !== null)
    .filter(({ op }) => timeOf(op) < before)
    .sort((a, b) => timeOf(a.op) - timeOf(b.op))
}

type FindCell = (row: number, column: number) => FileCell | null
const finders = new WeakMap<EditJournal, { state: string; known: Map<string, FindCell> }>()

/** The cell of the file that stands at a place of the sheet now; null when the session made it.
 *  Made once for each state of the journal: a sort takes long to turn round, and the grid asks for
 *  every cell it draws. `lines`: only as whole rows and columns and sorts have moved them. */
export function fileCellFinder(journal: EditJournal, sheetId: string, lines = false): FindCell {
  const counts = [journal.structuralOps, journal.arrivals].map((lists) =>
    [...lists].map(([id, { length }]) => `${id}:${length}`).join(),
  )
  const state = `${lastOperation()} ${counts.join(' ')}`
  let made = finders.get(journal)
  if (made?.state !== state) finders.set(journal, (made = { state, known: new Map() }))
  const key = `${lines} ${sheetId}`
  const find = made.known.get(key) ?? finderBefore(journal, sheetId, Infinity, lines)
  made.known.set(key, find)
  return find
}

function finderBefore(
  journal: EditJournal,
  sheetId: string,
  before: number,
  lines = false,
): FindCell {
  const past = historyOf(journal, sheetId, before)
    .filter(({ op }) => !lines || 'index' in op || op.kind === 'sort-rows')
    .reverse()
    .map(({ op, move }) => ({
      op,
      back: cellMover(sheetId, inverseOf(move)!),
      there: undefined as FindCell | undefined,
    }))
  return (row, column) => {
    const way = new Map<StructuralJournalOp, { sheetId: string; rows: number }>()
    let at = { row, column }
    for (const step of past) {
      const { op } = step
      const was = step.back(at.row, at.column)
      if (!was) return null
      if (was.sheet !== sheetId) {
        step.there ??= finderBefore(journal, was.sheet, timeOf(op))
        const cell = step.there(was.row, was.column)
        return cell && { ...cell, way: new Map([...cell.way, [op, { sheetId, rows: 0 }], ...way]) }
      }
      if (op.kind === 'sort-rows') way.set(op, { sheetId, rows: at.row - was.row })
      at = was
    }
    return { sheetId, row: at.row, column: at.column, way }
  }
}

/** What a formula of the file says now. */
function formulaMover(
  state: LazyWorkbookState,
): (formula: string, cell: Pick<FileCell, 'sheetId' | 'way'>) => string {
  const moves = movesNow(state)
  return (formula, { sheetId, way }) => {
    let home = sheetId
    return moves.reduce((text, { op, sheetId: on, move }) => {
      const went = op && on === home ? way.get(op) : undefined
      if (move.kind === 'sort') return went ? offsetFormula(text, went.rows, 0) : text
      const own = nameNow(state, home)
      home = went?.sheetId ?? home
      return moveFormula(text, own, move, nameNow(state, home))
    }, formula)
  }
}

const hasMoved = ({ editJournal: { structuralOps, sheets } }: LazyWorkbookState): boolean =>
  structuralOps.size > 0 || sheets.renamed.size > 0 || sheets.removed.size > 0

/** Whether cells of the sheet left their rows and columns, or others came: only then does a place
 *  say nothing of the lines it had. */
export const hasMovedCells = ({ structuralOps, arrivals }: EditJournal, sheetId: string): boolean =>
  (arrivals.get(sheetId)?.length ?? 0) > 0 ||
  (structuralOps.get(sheetId)?.some((op) => isCellMove(op) && op.kind !== 'grow') ?? false)

/** Where the lines of the file put a cell now and what its formula says there; undefined when it
 *  is all as in the file. */
export function placeByLines(state: LazyWorkbookState, sheetId: string): Place | undefined {
  if (!hasMoved(state)) return undefined
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const mover = formulaMover(state)
  const cell = { sheetId, way: new Map() }
  const says = (formula: string) => mover(formula, cell)
  return (fileRow, fileColumn) => {
    const row = fileToScreen(ops, 'row', fileRow)
    const column = fileToScreen(ops, 'column', fileColumn)
    return row === null || column === null ? null : { row, column, says }
  }
}

/** The cells of the file that now stand in `range`: by sheet, the area they had and where each is. */
export function fileCellsIn(
  state: LazyWorkbookState,
  sheetId: string,
  range: IRange,
): Map<string, { area: IRange; place: Place }> {
  const find = fileCellFinder(state.editJournal, sheetId)
  const mover = formulaMover(state)
  const sheets = new Map<string, { area: IRange; found: Map<string, ReturnType<Place>> }>()
  for (let row = range.startRow; row <= range.endRow; row += 1)
    for (let column = range.startColumn; column <= range.endColumn; column += 1) {
      const cell = find(row, column)
      if (!cell) continue
      const at = { startRow: cell.row, endRow: cell.row }
      const from = { ...at, startColumn: cell.column, endColumn: cell.column }
      const sheet = sheets.get(cell.sheetId) ?? { area: from, found: new Map() }
      sheets.set(cell.sheetId, sheet)
      sheet.area = {
        startRow: Math.min(sheet.area.startRow, cell.row),
        endRow: Math.max(sheet.area.endRow, cell.row),
        startColumn: Math.min(sheet.area.startColumn, cell.column),
        endColumn: Math.max(sheet.area.endColumn, cell.column),
      }
      const says = (formula: string) => mover(formula, cell)
      sheet.found.set(`${cell.row}:${cell.column}`, { row, column, says })
    }
  return new Map(
    [...sheets].map(([id, { area, found }]) => [
      id,
      { area, place: (row, column) => found.get(`${row}:${column}`) ?? null },
    ]),
  )
}

/** The formula of the file that stands at a place now, as it reads there, if it was read. */
export function fileFormulaAt(
  state: LazyWorkbookState,
  sheetId: string,
  row: number,
  column: number,
  texts = state.formulaText,
): string | undefined {
  const moved = hasMoved(state)
  const cell = moved
    ? fileCellFinder(state.editJournal, sheetId)(row, column)
    : { sheetId, row, column, way: new Map() }
  if (!cell) return undefined
  const source = resolveDuplicateSource(state.editJournal, cell.sheetId)
  const text = source && texts.get(source)?.get(`${cell.row}:${cell.column}`)
  return text && moved ? formulaMover(state)(text, cell) : text
}

/** The value the file has for the formula that stands at a place now, if it was read. */
export function fileValueAt(
  state: LazyWorkbookState,
  sheetId: string,
  row: number,
  column: number,
): string | number | boolean | undefined {
  const cell = hasMoved(state)
    ? fileCellFinder(state.editJournal, sheetId)(row, column)
    : { sheetId, row, column }
  const source = cell && resolveDuplicateSource(state.editJournal, cell.sheetId)
  return source
    ? state.cachedFormulaValues.get(source)?.get(`${cell.row}:${cell.column}`)
    : undefined
}

/** The formula of the file at a place where nothing else was written; an undo writes it again. */
export function keptFormulaAt(
  state: LazyWorkbookState,
  ...at: readonly [sheetId: string, row: number, column: number]
): string | undefined {
  const text = fileFormulaAt(state, ...at)
  const written = text && journalCellContentAt(state.editJournal, ...at)
  return written && written.found && written.formula !== text ? undefined : text
}

/** Match in the file: a moved row can put another array's results among these. */
export function inArrayAt(state: LazyWorkbookState, sheetId: string, row: number, column: number) {
  const find = fileCellFinder(state.editJournal, sheetId)
  const first = find(row, column)
  if (!first) return
  const source = resolveDuplicateSource(state.editJournal, first.sheetId)
  const ref = source && state.arrayFormulas.get(source)?.get(`${first.row}:${first.column}`)
  if (!ref?.includes(':')) return
  const [area] = areasOf(ref)
  if (!area) return
  return (r: number, c: number) => {
    const cell = find(r, c)
    return (
      cell?.sheetId === first.sheetId &&
      cell.row >= area.startRow &&
      cell.row <= area.endRow &&
      cell.column >= area.startColumn &&
      cell.column <= area.endColumn
    )
  }
}

/** Whether the formula at a place is one the file has for a single cell, not for an array. */
export function isOrdinaryFormula(
  state: LazyWorkbookState,
  ...at: readonly [sheetId: string, row: number, column: number]
): boolean {
  const text = keptFormulaAt(state, ...at)
  return !!text && !spillsDynamicArray(text) && !fileFormulaAt(state, ...at, state.arrayFormulas)
}

/** The sheet to read for the cells the file has on one: a sheet this session made has none of its
 *  own there, but may have got cells of others. */
export function sheetToRead(
  state: LazyWorkbookState,
  sheetId: string,
): LazyWorkbookState['file']['sheets'][number] | undefined {
  const file = lazySheetMeta(state, sheetId)
  if (file || !state.editJournal.arrivals.has(sheetId)) return file
  return { ...state.file.sheets[0]!, rowCount: 0, columnCount: 0 }
}

/** How many rows and columns the file's cells reach on the sheet now; null when the sheet is
 *  unknown. */
export function lazySheetScreenExtent(
  state: LazyWorkbookState,
  sheetId: string,
  before = Infinity,
  file = lazySheetMeta(state, sheetId),
): { rows: number; columns: number } | null {
  if (!file) return null
  let { rowCount: rows, columnCount: columns } = file
  for (const { op, move } of historyOf(state.editJournal, sheetId, before)) {
    if (move.kind === 'insert' || move.kind === 'delete') {
      const { kind, at, count } = move
      // empty lines deleted past the last one take none of the file's
      const after = (reach: number) =>
        kind === 'insert' ? reach + count : Math.max(Math.min(reach, at), reach - count)
      if (move.axis === 'row') rows = after(rows)
      else columns = after(columns)
    } else if (move.kind === 'reorder') {
      if (Math.min(move.from, move.before) < rows)
        rows = Math.max(rows, move.before, move.from + move.count)
    } else if (move.kind === 'insert-cells') {
      const { startRow, endRow, startColumn, endColumn } = move.area
      if (move.axis === 'row') rows += endRow - startRow + 1
      else columns += endColumn - startColumn + 1
    } else if (move.kind === 'block' && move.toSheet === sheetId) {
      const { from, toRow, toColumn } = move
      const there =
        move.sheet === sheetId
          ? { rows, columns }
          : lazySheetScreenExtent(state, move.sheet, timeOf(op), sheetToRead(state, move.sheet))
      if (!there) continue
      const taken = {
        rows: Math.min(from.endRow + 1, there.rows) - from.startRow,
        columns: Math.min(from.endColumn + 1, there.columns) - from.startColumn,
      }
      if (taken.rows <= 0 || taken.columns <= 0) continue
      rows = Math.max(rows, toRow + taken.rows)
      columns = Math.max(columns, toColumn + taken.columns)
    }
  }
  return { rows, columns }
}
