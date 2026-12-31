// SPDX-License-Identifier: Apache-2.0
// The journal when cells move (docs/spec/editors/spreadsheet.md, Moved references): the move
// is one operation, and what the user wrote goes along with it, formulas rewritten as in the
// file. The file's own cells never go from the journal into the file.
import { mergeGrowth, shrinking } from '@gladoffice/xlsx-gateway/glad/grow-references'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  cellMover,
  moveFormula,
  offsetFormula,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf, type CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { formatAddress, parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookStructuralOp, WorkbookTableAdd } from '../shared/desktop-api'
import type { SparklineAddEntry, SparklineCell } from './edit-journal-visuals'
import {
  bulkConstantFillValueAt,
  isSheetRemoved,
  updateTableAdd,
  type EditJournal,
  type JournalBulkConstantFill,
  type JournalEntry,
  type StructuralJournalOp,
} from './edit-journal'
import { targetAfter } from './moved-file-state'

/** The workbook's sheets, id to name, as they are when the operation is recorded. */
export type SheetNames = ReadonlyMap<string, string>

type Placed<T> = readonly [sheetId: string, key: string, item: T]
type BySheet<T> = Map<string, Map<string, T>>

/** What a move took out of the journal and which formulas it rewrote, for its Undo. */
export interface MovedEntries {
  readonly cells: readonly Placed<JournalEntry>[]
  readonly links: readonly Placed<string | null>[]
  readonly fileLinks: readonly Placed<string>[]
  /** by place after the move, what the formulas and links were that the move back does not make
   *  again: a deleted reference, one to cells a block covered */
  readonly texts: ReadonlyMap<string, ReadonlyMap<string, string>>
  /** the sparklines added in the session, by id, before the move and after it */
  readonly sparklines: ReadonlyMap<string, Record<'had' | 'left', SparklineAddEntry>>
}

/** Whether something is as a move left it: a sheet's new name and its Undo leave the references
 *  without the quotes they had. */
export const isStill = (left: unknown, now: unknown): boolean =>
  JSON.stringify(left)?.replaceAll("'", '') === JSON.stringify(now)?.replaceAll("'", '')

/** One that loses all its cells stays in the list for the Undo; nobody shows or saves it. */
function moveSparklines(
  { sparklineAdds }: EditJournal,
  names: SheetNames,
  move: Move | undefined,
  undone?: MovedEntries,
): MovedEntries['sparklines'] {
  const ids = new Map([...names].map(([id, name]) => [name, id]))
  const moved = (cell: SparklineCell, home: string): SparklineCell[] => {
    const sheet = names.get(cell.sheetId ?? home)
    if (!move || sheet === undefined) return [cell]
    const { row, column } = parseAddress(cell.cell)
    // a sort leaves those of the file in their cells too, where they draw the row beside them
    const to = move.kind === 'sort' ? { sheet, row, column } : cellMover(sheet, move)(row, column)
    const sourceRef = moveFormula(cell.sourceRef, sheet, move)
    return to
      ? [{ cell: formatAddress(to.row, to.column), sourceRef, sheetId: ids.get(to.sheet) ?? home }]
      : []
  }
  return new Map(
    sparklineAdds.map((had, index) => {
      const past = undone?.sparklines.get(had.id)
      const left =
        past && isStill(past.left, had)
          ? past.had
          : { ...had, cells: had.cells.flatMap((cell) => moved(cell, had.sheetId)) }
      sparklineAdds[index] = left
      return [had.id, { had, left }]
    }),
  )
}

const placeKey = (row: number, column: number) => `${row}:${column}`

function put<T>(sheets: BySheet<T>, [sheetId, key, item]: Placed<T>): void {
  sheets.set(sheetId, (sheets.get(sheetId) ?? new Map<string, T>()).set(key, item))
}

interface Place {
  readonly sheetId: string
  readonly sheet: string
  readonly row: number
  readonly column: number
}

/** Takes what stands in cells where `move` takes them; returns what was covered or deleted. */
function relocate<T>(
  sheets: BySheet<T>,
  names: SheetNames,
  move: Move | undefined,
  back: readonly Placed<T>[] = [],
  carry: (item: T, from: Place, to: Place) => T = (item) => item,
): Placed<T>[] {
  const ids = new Map([...names].map(([id, name]) => [name, id]))
  const gone: Placed<T>[] = []
  const placed = [...back]
  for (const [sheetId, items] of sheets) {
    const sheet = names.get(sheetId)
    if (sheet === undefined) continue
    const go = move && cellMover(sheet, move)
    for (const [key, item] of items) {
      const [row, column] = key.split(':').map(Number) as [number, number]
      const to = go ? go(row, column) : { sheet, row, column }
      if (!to) {
        items.delete(key)
        gone.push([sheetId, key, item])
        continue
      }
      const target = to.sheet === sheet ? sheetId : (ids.get(to.sheet) ?? sheetId)
      const at = placeKey(to.row, to.column)
      const moved = carry(item, { sheetId, sheet, row, column }, { sheetId: target, ...to })
      if (target === sheetId && at === key) items.set(key, moved)
      else {
        items.delete(key)
        placed.push([target, at, moved])
      }
    }
  }
  for (const item of placed) put(sheets, item)
  return gone
}

/** The move that takes `move` back, as far as one does. */
export function inverseOf(move: Move): Move | undefined {
  switch (move.kind) {
    case 'insert':
    case 'delete':
      return { ...move, kind: move.kind === 'insert' ? 'delete' : 'insert' }
    case 'insert-cells':
    case 'delete-cells':
      return { ...move, kind: move.kind === 'insert-cells' ? 'delete-cells' : 'insert-cells' }
    case 'reorder': {
      const { from, count, before } = move
      return before > from
        ? { ...move, from: before - count, before: from }
        : { ...move, from: before, before: from + count }
    }
    case 'block': {
      const { sheet, from, toSheet, toRow, toColumn } = move
      const to = {
        startRow: toRow,
        endRow: toRow + from.endRow - from.startRow,
        startColumn: toColumn,
        endColumn: toColumn + from.endColumn - from.startColumn,
      }
      const back = { toRow: from.startRow, toColumn: from.startColumn }
      return { kind: 'block', sheet: toSheet, from: to, toSheet: sheet, ...back }
    }
    case 'sort': {
      const rows = [...move.rows]
      const { startRow } = move.area
      move.rows.forEach((row, index) => (rows[row - startRow] = startRow + index))
      return { ...move, rows }
    }
    case 'grow':
      return shrinking(move)
  }
  return undefined
}

/** Takes the journal's cells and links where `move` takes them, and the formulas with them;
 *  `undone` is what the move this one takes back returned, all there is to do without a move. */
export function moveEntries(
  journal: EditJournal,
  names: SheetNames,
  move: Move | undefined,
  undone?: MovedEntries,
): MovedEntries {
  const texts = new Map<string, Map<string, string>>()
  const back = undone || !move ? undefined : inverseOf(move)
  const textKey = (kind: string, { sheetId, row, column }: Place) =>
    `${kind}:${sheetId}:${placeKey(row, column)}`
  type Rewrite = (text: string, step: Move, from: Place, to: Place) => string
  /** the text the move makes, or on Undo the one from before it */
  const textAfter = (kind: string, text: string, from: Place, to: Place, rewrite: Rewrite) => {
    const lefts = undone?.texts.get(textKey(kind, from)) ?? []
    const was = [...lefts].find(([left]) => isStill(left, text))?.[1]
    if (was !== undefined || !move) return was ?? text
    const left = rewrite(text, move, from, to)
    const key = textKey(kind, to)
    if (!undone && (back ? rewrite(left, back, to, from) : left) !== text)
      texts.set(key, (texts.get(key) ?? new Map<string, string>()).set(left, text))
    return left
  }
  const cells = relocate(journal.cells, names, move, undone?.cells, (entry, from, to) => {
    const { row, column } = to
    if (entry.formula === undefined) return { ...entry, row, column }
    const formula = textAfter('cell', entry.formula, from, to, (text, step, at, goes) =>
      step.kind === 'sort'
        ? offsetFormula(text, goes.row - at.row, 0)
        : moveFormula(text, at.sheet, step, goes.sheet),
    )
    return { ...entry, row, column, formula }
  })
  /** a link opens the cells it opened, wherever they went */
  const opens =
    (kind: string) =>
    <Target extends string | null>(target: Target, from: Place, to: Place): Target =>
      target &&
      (textAfter(kind, target, from, to, (text, step, at) =>
        targetAfter(text, at.sheet, step),
      ) as Target)
  // a link of the file does not leave its sheet part: on another sheet it is a new one
  const crossed: Placed<string>[] = []
  const follow = opens('file')
  const fileLinks = relocate(
    journal.fileLinks,
    names,
    move,
    undone?.fileLinks,
    (target, from, to) => {
      const left = follow(target, from, to)
      if (to.sheetId !== from.sheetId) crossed.push([to.sheetId, placeKey(to.row, to.column), left])
      return left
    },
  )
  const links = relocate(journal.hyperlinks, names, move, undone?.links, opens('link'))
  for (const link of crossed) {
    const [sheetId, key, target] = link
    const edited = journal.hyperlinks.get(sheetId)
    if (!undone && !edited?.has(key)) put<string | null>(journal.hyperlinks, link)
    if (undone && edited?.get(key) === target) edited.delete(key)
  }
  const sparklines = moveSparklines(journal, names, move, undone)
  return { cells, links, fileLinks, texts, sparklines }
}

/** A fill is one area; before its cells can part ways each gets an entry of its own. Returns
 *  what takes that back. */
function spreadFills(journal: EditJournal, sheetId: string): () => void {
  const fills = journal.bulkConstantFills.get(sheetId)
  if (!fills) return () => {}
  const entries = journal.cells.get(sheetId) ?? new Map<string, JournalEntry>()
  const before = new Map<string, JournalEntry | undefined>()
  const spread = new Map<string, JournalEntry>()
  for (const fill of fills)
    for (let row = fill.startRow; row <= fill.endRow; row += 1)
      for (let column = fill.startColumn; column <= fill.endColumn; column += 1) {
        const key = placeKey(row, column)
        const filled = bulkConstantFillValueAt(journal, sheetId, row, column)
        if (!filled.found || spread.has(key)) continue
        const { value } = filled
        const entry = entries.get(key)
        before.set(key, entry)
        spread.set(key, { ...entry, row, column, hasValue: true, value })
      }
  for (const [key, entry] of spread) entries.set(key, entry)
  journal.cells.set(sheetId, entries)
  journal.bulkConstantFills.delete(sheetId)
  return () => {
    const now = journal.cells.get(sheetId)
    for (const [key, entry] of before) {
      if (entry) now?.set(key, entry)
      else now?.delete(key)
    }
    journal.bulkConstantFills.set(sheetId, fills as JournalBulkConstantFill[])
  }
}

/** When each operation was recorded: each sheet has its own list, but a formula that went from
 *  one sheet to another needs the order between them. A copied sheet shares the operations. */
const recordedAt = new WeakMap<StructuralJournalOp, number>()
let recorded = 0
export const timeOf = (op: StructuralJournalOp): number => recordedAt.get(op) ?? 0

/** Operations without a history item: no Undo takes them back. */
const lasting = new WeakSet<StructuralJournalOp>()
export const lasts = (op: StructuralJournalOp): boolean => lasting.has(op)
export const asLasting = (op: StructuralJournalOp) => (lasting.add(op), op)
export const lastOperation = (): number => recorded
/** Marks what was recorded after `since` as lasting: the history dropped its batch. */
export function keepOperations({ structuralOps }: EditJournal, since: number): void {
  for (const ops of structuralOps.values())
    for (const op of ops) if (timeOf(op) > since) asLasting(op)
}

/** Takes one operation out of the list, by identity. */
export function removeStructuralOp(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
): void {
  const ops = journal.structuralOps.get(sheetId)
  const index = ops?.lastIndexOf(op) ?? -1
  if (!ops || index === -1) return
  ops.splice(index, 1)
  if (ops.length === 0) journal.structuralOps.delete(sheetId)
}

export function pushOperation(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
): void {
  // a Redo of moved cells brings the same operation again, after others that are new ones
  recordedAt.set(op, (recorded += 1))
  const ops = journal.structuralOps.get(sheetId) ?? []
  ops.push(op)
  journal.structuralOps.set(sheetId, ops)
}

/** what recording an operation did, for its Undo */
interface Recorded {
  readonly entries: MovedEntries
  /** the tables made in this session that went along, where they were */
  readonly tables: readonly WorkbookTableAdd[]
  readonly unspread: () => void
}
const recordedMoves = new WeakMap<CellMoveOp, Recorded>()

/** Cells moved by themselves, or that taken back; returns what it means for references. */
export function recordMovedCells(
  journal: EditJournal,
  names: SheetNames,
  sheetId: string,
  op: CellMoveOp,
  undoing = false,
): Move {
  const named =
    op.kind === 'move-range' && op.toSheet !== undefined
      ? { ...op, toSheet: names.get(op.toSheet) }
      : op
  const move = moveOf(named, names.get(sheetId) ?? '')!
  const receiver = (op.kind === 'move-range' && op.toSheet) || sheetId
  if (undoing) {
    const past = recordedMoves.get(op)
    const back = inverseOf(move)!
    moveEntries(journal, names, back, past?.entries)
    past?.unspread()
    for (const { name, area } of past?.tables ?? [])
      updateTableAdd(journal, sheetId, name, { area })
    // a copy of either sheet, itself undone by now, keeps it for its Redo
    removeStructuralOp(journal, sheetId, op)
    const arrived = journal.arrivals.get(receiver) ?? []
    if (arrived.includes(op))
      journal.arrivals.set(
        receiver,
        arrived.filter((arrival) => arrival !== op),
      )
    return back
  }
  const spread = op.kind === 'grow' ? [] : new Set([sheetId, receiver])
  const unspread = [...spread].map((id) => spreadFills(journal, id))
  const entries = moveEntries(journal, names, move)
  const tables = journal.tableAdds.filter((table) => table.sheetId === sheetId)
  for (const { name, area } of tables)
    updateTableAdd(journal, sheetId, name, { area: shiftCellArea(area, [op])! })
  recordedMoves.set(op, { entries, tables, unspread: () => unspread.forEach((back) => back()) })
  pushOperation(journal, sheetId, op)
  if (receiver !== sheetId)
    journal.arrivals.set(receiver, [...(journal.arrivals.get(receiver) ?? []), op])
  return move
}

/** The sheet each block was cut out of. A copy made of it afterwards has the operation too: it
 *  loses the cells, but nobody gets them twice. */
export function givers(journal: EditJournal): ReadonlyMap<StructuralJournalOp, string> {
  const from = new Map<StructuralJournalOp, string>()
  for (const [sheetId, ops] of journal.structuralOps)
    for (const op of ops) if (!from.has(op)) from.set(op, sheetId)
  return from
}

/** The sheets whose operations the save replays: those of the workbook, and the deleted ones
 *  their blocks came from or went to, however many sheets a block went through. */
export function replayedSheets(
  journal: EditJournal,
  dirty?: ReadonlySet<string>,
): ReadonlySet<string> {
  const from = givers(journal)
  const sheets = new Set(
    dirty ??
      [...journal.structuralOps.keys(), ...journal.arrivals.keys()].filter(
        (sheetId) => !isSheetRemoved(journal, sheetId),
      ),
  )
  // a Set also visits what is added on the way
  for (const sheetId of sheets) {
    for (const op of journal.arrivals.get(sheetId) ?? []) sheets.add(from.get(op) ?? sheetId)
    for (const op of journal.structuralOps.get(sheetId) ?? [])
      if (op.kind === 'move-range' && op.toSheet !== undefined) sheets.add(op.toSheet)
  }
  return sheets
}

/** The operations on `sheets` in the order they happened. */
export const operationsOf = (journal: EditJournal, sheets: Iterable<string>) =>
  [...sheets]
    .flatMap((sheetId) => (journal.structuralOps.get(sheetId) ?? []).map((op) => ({ sheetId, op })))
    .sort((a, b) => timeOf(a.op) - timeOf(b.op))

/** What the save replays: the same with the sheets that get the cells of a block. */
export function toSaveStructuralOps(journal: EditJournal): WorkbookStructuralOp[] {
  const from = givers(journal)
  const sheets = [...replayedSheets(journal)]
  const receivers = (move: CellMoveOp) =>
    sheets.filter((sheetId) => journal.arrivals.get(sheetId)?.includes(move))
  const ops = operationsOf(journal, sheets).map(({ sheetId, op }) => {
    if (op.kind !== 'move-range' || op.toSheet === undefined)
      return { sheetId, ...op } as WorkbookStructuralOp
    return { sheetId, ...op, into: from.get(op) === sheetId ? receivers(op) : [] }
  })
  return mergeGrowth(ops)
}
