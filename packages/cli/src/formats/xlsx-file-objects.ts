// SPDX-License-Identifier: Apache-2.0
// A workbook's own tables, shapes and visuals in sheet apply (docs/spec/sheets-agent.md, A
// file's own tables, shapes and visuals). Table row and column ops become whole-row and
// -column inserts and deletes placed by @gladoffice/sheets-core/table-edits, with the header
// names written as cells; what the structural pass cannot do (grow a table past its end or
// before its start, remove it) becomes a table edit of the save. Shape and visual ops become visual edits.
import {
  columnIndex,
  columnLabel,
  formatAddress,
  parseAddress,
  parseRange,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { calculatedColumns } from '@gladoffice/xlsx-gateway/glad/calculated-columns'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import {
  copySourceOffset,
  type WorkbookOperation,
  workbookOperationSchema,
  type AddTableOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type {
  ChangePlan,
  StructuralChange,
  WorkbookSnapshot,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { SheetTableGrowth } from '@gladoffice/xlsx-gateway/glad/table-growth'
import { renameColumnsInFormula } from '@gladoffice/xlsx-gateway/glad/table-headers'
import { isMoved, type GrownOp, type SortedOp } from './xlsx-sort'
import { leavingTable, withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'
import { shiftCellArea, type StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { WorkbookVisualEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import {
  calculatedSource,
  newColumnNames,
  tableColumnsDelete,
  tableColumnsInsert,
  tableRowsDelete,
  tableRowsInsert,
  type TableEdit,
} from '@gladoffice/sheets-core/table-edits'
import type { FileVisual } from './xlsx-csv'
import type { FileTable } from './xlsx-gateway-payloads'

/** Ops that edit one of the file's tables by name. */
export const TABLE_OPS = new Set([
  'addTableRow',
  'addTableColumn',
  'deleteTableRow',
  'deleteTableColumn',
  'deleteTable',
])

type Op = Record<string, unknown> & { op: string; __index: number }

/** One structural change of the in-memory workbook as the save's row/column op. */
export function rowColumnOp(change: StructuralChange['op']): StructuralOp | undefined {
  switch (change.op) {
    case 'insert_rows':
      return { kind: 'insert-rows', index: change.row - 1, count: change.count }
    case 'delete_rows':
      return { kind: 'remove-rows', index: change.row - 1, count: change.count }
    case 'insert_cols':
      return { kind: 'insert-cols', index: columnIndex(change.column), count: change.count }
    case 'delete_cols':
      return { kind: 'remove-cols', index: columnIndex(change.column), count: change.count }
    default:
      return undefined
  }
}

interface LiveTable {
  sheetId: string
  name: string
  area: RangeBounds
  headerRows: number
  totalsRows: number
  columns: string[]
  calculated: number[]
  /** the file's columns that are still there, by sheet column, and the names of those deleted */
  fileColumns: { name: string; at: number }[]
  deleted: string[]
  removed: boolean
}

function calculatedFills(
  table: Pick<LiveTable, 'area' | 'headerRows' | 'totalsRows' | 'calculated'>,
  cells: WorkbookSnapshot['sheets'][number]['cells'],
  { index, count }: Pick<TableEdit, 'index' | 'count'>,
) {
  const { area, headerRows, totalsRows } = table
  return table.calculated.flatMap((column) => {
    const row = calculatedSource(
      { ...area, headerRows, totalsRows },
      index,
      (r) => cells[formatAddress(r, column)]?.formula !== undefined,
    )
    if (row === undefined) return []
    const at = columnLabel(column)
    return {
      op: 'fillRange',
      source: `${at}${(row < index ? row : row + count) + 1}`,
      target: `${at}${index + 1}:${at}${index + count}`,
    }
  })
}

/** Rows put in after the last row of data, also above a totals row, make the column longer. */
function growthOf(
  { area, headerRows, totalsRows }: Pick<LiveTable, 'area' | 'headerRows' | 'totalsRows'>,
  { index, count }: TableEdit,
  sheetId: string,
  __index: number,
): GrownOp[] {
  const { startRow, startColumn, endColumn } = area
  const endRow = area.endRow - totalsRows
  if (index !== endRow + 1) return []
  const data = { startRow: startRow + headerRows, endRow, startColumn, endColumn }
  const __grow = { kind: 'grow', area: data, headers: headerRows, rows: [count] } as const
  return [{ op: 'growReferences', sheetId, __index, __grow }]
}

/** The cells whose formula names a deleted column (`T[Price]`), in the workbook the batch ends with:
 *  as in the save, formulas have the file's column names, and a name a header has now is not gone.
 *  The in-memory workbook warns of the A1 references itself. */
function namingDeletedColumns(
  tables: readonly LiveTable[],
  sheets: WorkbookSnapshot['sheets'],
): string[] {
  const renames = new Map(
    tables.flatMap(({ name, sheetId, area, headerRows, deleted }) => {
      const cells = sheets.find((s) => s.id === sheetId)?.cells
      if (!cells || deleted.length === 0) return []
      const headers = new Set<string>()
      for (let column = area.startColumn; headerRows && column <= area.endColumn; column++)
        headers.add(String(cells[formatAddress(area.startRow, column)]?.value).toLowerCase())
      const gone = deleted.map((column) => column.toLowerCase()).filter((c) => !headers.has(c))
      return [[name.toLowerCase(), new Map(gone.map((column) => [column, null]))] as const]
    }),
  )
  if (renames.size === 0) return []
  return sheets.flatMap((sheet) =>
    Object.entries(sheet.cells).flatMap(([address, { formula }]) => {
      if (!formula) return []
      const cell = parseRange(address)
      const home = tables.find((t) => t.sheetId === sheet.id && areasOverlap(t.area, cell))
      const named = home ? withTableName(formula, home.name) : formula
      return renameColumnsInFormula(named, renames) === named ? [] : `${sheet.name}!${address}`
    }),
  )
}

/**
 * The batch's view of the file's tables: each table op is expanded against it, and every
 * row or column change of the batch moves it, as the save's structural pass moves the parts.
 */
export function fileTables(tables: readonly FileTable[], idByName: ReadonlyMap<string, string>) {
  const live: LiveTable[] = tables.flatMap((table) => {
    const sheetId = idByName.get(table.sheetName)
    return sheetId === undefined
      ? []
      : [
          {
            ...table,
            sheetId,
            columns: [...table.columns],
            fileColumns: table.columns.map((name, i) => ({ name, at: table.area.startColumn + i })),
            deleted: [],
            removed: false,
          },
        ]
  })
  const noEdit = () => ({
    remove: undefined as true | undefined,
    appendRows: 0,
    appendColumns: [] as string[],
    prependRows: 0,
    prependColumns: [] as string[],
  })
  const edits = new Map<LiveTable, ReturnType<typeof noEdit>>()
  const added: AddTableOperation[] = []
  const additions = new Map<AddTableOperation, Op>()
  const rowsFor = new Map<Op, Op>()
  const produced = new WeakSet<object>()
  /** sheets an append grew a table on: no other row or column change may follow there */
  const appended = new Set<string>()

  const shift = (sheetId: string, op: StructuralOp) => {
    for (const table of live) {
      if (table.sheetId !== sheetId || table.removed) continue
      const moved = shiftCellArea(table.area, [op])
      const follow = (column: number) =>
        shiftCellArea({ ...table.area, startColumn: column, endColumn: column }, [op])?.startColumn
      table.calculated = table.calculated.flatMap((column) => follow(column) ?? [])
      table.fileColumns = table.fileColumns.flatMap(({ name, at }) => {
        const now = follow(at)
        if (now !== undefined) return { name, at: now }
        table.deleted.push(name)
        return []
      })
      if (moved) table.area = moved
      else table.removed = true
    }
  }

  return {
    added,
    rowsFor,
    calculatedFills,
    carry(
      plan: ChangePlan,
      op: Extract<WorkbookOperation, { op: 'copy_range' | 'move_range' | 'fill_range' }> | SortedOp,
    ): ChangePlan {
      const sorted = '__sorted' in op ? op.__sorted : undefined
      const sheet = ('sourceSheetId' in op && op.sourceSheetId) || op.sheetId
      const locations = () =>
        live
          .filter((t) => t.sheetId === sheet && !t.removed)
          .map(({ name, area }) => ({ name, range: area }))
      const tables = locations()
      if (!tables.length) return plan
      const step = plan.structuralChanges[0]?.op
      const move = step && isMoved(step) ? step.__move : undefined
      if (move && sheet === op.sheetId) shift(sheet, move)
      const after = sheet === op.sheetId ? locations() : []
      const source = '__sorted' in op ? op.__sorted.area : parseRange(op.source)
      const target = '__sorted' in op ? source : parseRange(op.target)
      const transpose = 'transpose' in op && op.transpose
      const cellChanges = plan.cellChanges.map((change) => {
        const text = change.after.formula
        if (!text?.includes('[')) return change
        const to = parseAddress(change.address)
        if (
          move &&
          (change.sheetId !== op.sheetId || !areasOverlap(move.to, parseRange(change.address)))
        )
          return change
        const offset = copySourceOffset(
          { transpose },
          to.row - target.startRow,
          to.column - target.startColumn,
        )
        const from = {
          row: sorted
            ? sorted.rows[offset.row]!
            : source.startRow + (offset.row % (source.endRow - source.startRow + 1)),
          column:
            source.startColumn + (offset.column % (source.endColumn - source.startColumn + 1)),
        }
        const formula = leavingTable(text, from, to, tables, after)
        return { ...change, after: { ...change.after, formula } }
      })
      return { ...plan, cellChanges }
    },
    add(table: AddTableOperation, op: Op) {
      added.push(table)
      additions.set(table, op)
    },
    on: (sheetId: string) =>
      live
        .filter((t) => !t.removed && t.sheetId === sheetId)
        .map((t) => ({ ...t, headers: t.headerRows, totals: t.totalsRows })),
    /** `sheets`: the workbook as the ops before this one left it */
    expand(op: Op, sheets: WorkbookSnapshot['sheets']): Op[] {
      const parsed = workbookOperationSchema.safeParse(toEngineSheetOp(op))
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'invalid op')
      const typed = parsed.data as { tableName: string } & Record<string, unknown>
      const wanted = typed.tableName.toLowerCase()
      const table = live.find((t) => !t.removed && t.name.toLowerCase() === wanted)
      const fresh = added.find((t) => t.name?.toLowerCase() === wanted)
      if (!table && fresh && op.op === 'addTableRow') {
        const { sheetId } = fresh
        const area = parseRange(fresh.range)
        const bounds = { ...area, headerRows: 1, totalsRows: 0 }
        const edit = tableRowsInsert(bounds, typed.row as number | undefined, typed.count as number)
        const cells = sheets.find((s) => s.id === sheetId)!.cells
        const scan = calculatedColumns(area)
        for (let c = area.startColumn; c <= area.endColumn; c++) {
          for (let r = area.startRow + 1; r <= area.endRow; r++) {
            const formula = cells[formatAddress(r, c)]?.formula
            if (!formula) break
            scan.add(r, c, formula)
          }
        }
        const calculated = [...scan.formulas().keys()]
        const insert = {
          op: 'insertRows',
          row: edit.index + 1,
          count: edit.count,
          sheetId,
          __index: op.__index,
        }
        const addition = additions.get(fresh)!
        rowsFor.set(insert, addition)
        addition.range = fresh.range = areaText(edit.area)
        return [
          insert,
          ...calculatedFills({ area, ...bounds, calculated }, cells, edit).map((fill) => ({
            ...fill,
            sheetId,
            __index: op.__index,
          })),
          ...growthOf({ area, ...bounds }, edit, sheetId, op.__index),
        ]
      }
      if (!table) {
        throw new Error(
          fresh
            ? `table "${typed.tableName}" is added in this batch; edit it in a second sheet apply`
            : `no table "${typed.tableName}" in the workbook (sheet read lists features.tables)`,
        )
      }
      const sheetId = table.sheetId
      const at = (fields: Record<string, unknown> & { op: string }): Op => {
        const out: Op = { ...fields, sheetId, __index: op.__index }
        produced.add(out)
        return out
      }
      const pending = edits.get(table) ?? noEdit()
      if (op.op === 'deleteTable') {
        table.removed = true
        edits.set(table, { ...noEdit(), remove: true })
        return []
      }
      const count = typed.count as number
      const bounds = { ...table.area, headerRows: table.headerRows, totalsRows: table.totalsRows }
      let edit: TableEdit
      let out: Op[]
      let names: string[] = []
      if (op.op === 'addTableRow') {
        edit = tableRowsInsert(bounds, typed.row as number | undefined, count)
        const cells = sheets.find((s) => s.id === sheetId)?.cells ?? {}
        out = [
          at({ op: 'insertRows', row: edit.index + 1, count }),
          ...calculatedFills(table, cells, edit).map(at),
          ...growthOf(table, edit, sheetId, op.__index),
        ]
      } else if (op.op === 'deleteTableRow') {
        edit = tableRowsDelete(bounds, typed.row as number, count)
        out = [at({ op: 'deleteRows', row: edit.index + 1, count })]
      } else if (op.op === 'addTableColumn') {
        edit = tableColumnsInsert(bounds, typed.column as number | undefined, count)
        names = newColumnNames(typed.columnName as string, count)
        const taken = new Set(table.columns.map((c) => c.toLowerCase()))
        const clash = names.find((name) => taken.has(name.toLowerCase()))
        if (clash !== undefined)
          throw new Error(`table "${table.name}" already has a column "${clash}"`)
        out = [at({ op: 'insertCols', column: columnLabel(edit.index), count })]
        if (table.headerRows > 0)
          names.forEach((name, i) =>
            out.push(
              at({
                op: 'setCell',
                address: `${columnLabel(edit.index + i)}${table.area.startRow + 1}`,
                value: name,
              }),
            ),
          )
      } else {
        edit = tableColumnsDelete(bounds, typed.column as number, count)
        out = [at({ op: 'deleteCols', column: columnLabel(edit.index), count })]
      }
      if (!edit.append && appended.has(sheetId)) throw new Error(AFTER_APPEND)
      const offset = edit.index - table.area.startColumn
      if (op.op === 'addTableColumn') table.columns.splice(offset, 0, ...names)
      if (op.op === 'deleteTableColumn') table.columns.splice(offset, count)
      const axis = op.op === 'addTableRow' || op.op === 'deleteTableRow' ? 'rows' : 'cols'
      const kind = op.op.startsWith('add') ? 'insert' : 'remove'
      // an insert at the table's first row or column moves the table on the sheet: the save
      // grows it back over the new cells
      const prepend =
        kind === 'insert' &&
        edit.index === (axis === 'rows' ? table.area.startRow : table.area.startColumn)
      shift(sheetId, { kind: `${kind}-${axis}`, index: edit.index, count } as StructuralOp)
      table.area = edit.area
      if (edit.append || prepend) {
        appended.add(sheetId)
        const side = edit.append ? 'append' : 'prepend'
        if (axis === 'rows') pending[`${side}Rows`] += count
        else pending[`${side}Columns`].push(...names)
        edits.set(table, pending)
      }
      return out
    },

    /** Moves the tables along an op's row and column changes (ops a table op made are done). */
    observe(op: object, sheetId: string | undefined, changes: readonly StructuralChange[]): void {
      if (produced.has(op)) return
      for (const { op: change } of changes) {
        const shiftOp = rowColumnOp(change)
        const sheet = 'sheetId' in change ? change.sheetId : sheetId
        if (!shiftOp || typeof sheet !== 'string') continue
        if (appended.has(sheet)) throw new Error(AFTER_APPEND)
        shift(sheet, shiftOp)
      }
    },

    /** `sheets`: the workbook the batch ends with */
    warnings(sheets: WorkbookSnapshot['sheets']): string[] {
      const broken = namingDeletedColumns(
        live.filter((t) => !t.removed),
        sheets,
      )
      return broken.length
        ? [`Formulas reference deleted targets and will break (#REF!): ${broken.join(', ')}`]
        : []
    },

    /** The save's table edits, by the sheets' final names. */
    edits(namesById: ReadonlyMap<string, string>): SheetTableGrowth[] {
      return [...edits].flatMap(([table, edit]) => {
        const sheetName = namesById.get(table.sheetId)
        if (sheetName === undefined) return []
        return [
          {
            sheetName,
            name: table.name,
            ...(edit.remove
              ? { remove: true as const }
              : {
                  ...(edit.appendRows ? { appendRows: edit.appendRows } : {}),
                  ...(edit.appendColumns.length ? { appendColumns: edit.appendColumns } : {}),
                  ...(edit.prependRows ? { prependRows: edit.prependRows } : {}),
                  ...(edit.prependColumns.length ? { prependColumns: edit.prependColumns } : {}),
                }),
          },
        ]
      })
    },
  }
}

const AFTER_APPEND =
  'rows or columns were added at the edge of a table on this sheet earlier in the batch; run later row/column changes of the sheet in a second sheet apply'

export function findFileVisual(
  visuals: ReadonlyMap<string, FileVisual>,
  idOrPath: string,
): FileVisual | undefined {
  return visuals.get(idOrPath) ?? [...visuals.values()].find((v) => v.chartPath === idOrPath)
}

/**
 * editShape, setAltText or deleteVisual on a file visual, merged into the batch's edit of that visual
 * (one per anchor); returns the message for the agent when it cannot apply.
 */
export function addVisualEdit(
  edits: Map<string, WorkbookVisualEdit>,
  visual: FileVisual,
  op: { op: string; text?: string; decorative?: true; fillColor?: string; anchorCell?: string },
): string | undefined {
  if (visual.drawingPath === undefined || visual.drawingIndex === undefined)
    return `${visual.id} is not in a drawing part of the file`
  const prior = edits.get(visual.id)
  if (prior?.remove) return `${visual.id} is deleted earlier in the batch`
  const at = { drawingPath: visual.drawingPath, drawingIndex: visual.drawingIndex }
  if (op.op === 'deleteVisual') {
    edits.set(visual.id, { ...at, remove: true })
    return undefined
  }
  if (op.op === 'setAltText') {
    const { altText: _, decorative: __, ...rest }: Partial<WorkbookVisualEdit> = prior ?? {}
    edits.set(visual.id, {
      ...rest,
      ...at,
      ...(op.text ? { altText: op.text } : { decorative: true }),
    })
    return undefined
  }
  if (visual.kind !== 'shape') return `${visual.id} is a ${visual.kind}, not a shape`
  if (op.text === undefined && op.fillColor === undefined && op.anchorCell === undefined)
    return 'set text, fillColor or anchorCell'
  let anchor: WorkbookVisualEdit['anchor']
  if (op.anchorCell !== undefined) {
    // the editor's move: the corner goes to the cell, the size stays
    const base = parseAddress(op.anchorCell)
    const from = visual.anchor
    anchor = {
      ...from,
      fromRow: base.row,
      fromColumn: base.column,
      toRow: base.row + (from.toRow - from.fromRow),
      toColumn: base.column + (from.toColumn - from.fromColumn),
    }
  }
  edits.set(visual.id, {
    ...prior,
    ...at,
    ...(op.text === undefined ? {} : { text: op.text }),
    ...(op.fillColor === undefined ? {} : { fillColor: op.fillColor }),
    ...(anchor === undefined ? {} : { anchor }),
  })
  return undefined
}
