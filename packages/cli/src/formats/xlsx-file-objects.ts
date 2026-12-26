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
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  workbookOperationSchema,
  type AddTableOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type {
  StructuralChange,
  WorkbookSnapshot,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { SheetTableGrowth } from '@gladoffice/xlsx-gateway/glad/table-growth'
import { renameColumnsInFormula } from '@gladoffice/xlsx-gateway/glad/table-headers'
import { withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'
import { shiftCellArea, type StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { WorkbookVisualEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import {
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
  removed: boolean
}

/** What a calculated column gets in the rows added before sheet row `index`: the formula of the
 *  nearest data row that has one, as a data row may hold a typed value instead. */
function calculatedFills(
  table: LiveTable,
  cells: WorkbookSnapshot['sheets'][number]['cells'],
  { index, count }: TableEdit,
) {
  const first = table.area.startRow + table.headerRows
  const last = table.area.endRow - table.totalsRows
  return table.calculated.flatMap((column) => {
    const hasFormula = (row: number) => cells[formatAddress(row, column)]?.formula !== undefined
    let row = index - 1
    while (row >= first && !hasFormula(row)) row--
    if (row < first) {
      row = index
      while (row <= last && !hasFormula(row)) row++
      if (row > last) return []
    }
    const at = columnLabel(column)
    return {
      op: 'fillRange',
      source: `${at}${(row < index ? row : row + count) + 1}`,
      target: `${at}${index + 1}:${at}${index + count}`,
    }
  })
}

/** The cells outside the deleted columns whose formula names one of them (`T[Price]`), where they
 *  stand after the delete. The in-memory workbook warns of the A1 references itself. */
function namingDeletedColumns(
  table: LiveTable,
  sheets: WorkbookSnapshot['sheets'],
  { index, count }: TableEdit,
): string[] {
  const { startRow, endRow, startColumn, endColumn } = table.area
  // a header cell is the column's name, also after the batch's own column changes
  const headers = table.headerRows ? sheets.find((s) => s.id === table.sheetId)?.cells : undefined
  const gone = Array.from({ length: count }, (_, i) =>
    String(
      headers?.[formatAddress(startRow, index + i)]?.value ??
        table.columns[index + i - startColumn],
    ).toLowerCase(),
  )
  const renames = new Map([[table.name.toLowerCase(), new Map(gone.map((name) => [name, null]))]])
  return sheets.flatMap((sheet) =>
    Object.entries(sheet.cells).flatMap(([address, { formula }]) => {
      if (!formula) return []
      const { row, column } = parseAddress(address)
      const beside = sheet.id === table.sheetId
      if (beside && column >= index && column < index + count) return []
      const inside =
        beside && row >= startRow && row <= endRow && column >= startColumn && column <= endColumn
      const named = inside ? withTableName(formula, table.name) : formula
      if (renameColumnsInFormula(named, renames) === named) return []
      return `${sheet.name}!${formatAddress(row, beside && column > index ? column - count : column)}`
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
      : [{ ...table, sheetId, columns: [...table.columns], removed: false }]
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
  const produced = new WeakSet<object>()
  /** sheets an append grew a table on: no other row or column change may follow there */
  const appended = new Set<string>()

  const shift = (sheetId: string, op: StructuralOp) => {
    for (const table of live) {
      if (table.sheetId !== sheetId || table.removed) continue
      const moved = shiftCellArea(table.area, [op])
      table.calculated = table.calculated.flatMap(
        (column) =>
          shiftCellArea({ ...table.area, startColumn: column, endColumn: column }, [op])
            ?.startColumn ?? [],
      )
      if (moved) table.area = moved
      else table.removed = true
    }
  }

  return {
    added,
    on: (sheetId: string) =>
      live
        .filter((t) => !t.removed && t.sheetId === sheetId)
        .map((t) => ({ ...t, headers: t.headerRows, totals: t.totalsRows })),
    /** `sheets`: the workbook as the ops before this one left it */
    expand(op: Op, sheets: WorkbookSnapshot['sheets'], warnings: string[]): Op[] {
      const parsed = workbookOperationSchema.safeParse(toEngineSheetOp(op))
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'invalid op')
      const typed = parsed.data as { tableName: string } & Record<string, unknown>
      const wanted = typed.tableName.toLowerCase()
      const table = live.find((t) => !t.removed && t.name.toLowerCase() === wanted)
      if (!table) {
        throw new Error(
          added.some((t) => t.name?.toLowerCase() === wanted)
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
        const broken = namingDeletedColumns(table, sheets, edit)
        if (broken.length)
          warnings.push(
            `Formulas reference deleted targets and will break (#REF!): ${broken.join(', ')}`,
          )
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

/** A visual of the file by its id (visual-3) or, for a chart, its part. */
export function findFileVisual(
  visuals: ReadonlyMap<string, FileVisual>,
  idOrPath: string,
): FileVisual | undefined {
  return visuals.get(idOrPath) ?? [...visuals.values()].find((v) => v.chartPath === idOrPath)
}

/**
 * editShape or deleteVisual on a file visual, merged into the batch's edit of that visual
 * (one per anchor); returns the message for the agent when it cannot apply.
 */
export function addVisualEdit(
  edits: Map<string, WorkbookVisualEdit>,
  visual: FileVisual,
  op: { op: string; text?: string; fillColor?: string; anchorCell?: string },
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
