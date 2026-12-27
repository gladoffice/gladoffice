// SPDX-License-Identifier: Apache-2.0
// Cells of a worksheet that go elsewhere by themselves, which a file has no word for: a block
// cut and pasted, a sort, cells inserted or deleted (docs/spec/editors/spreadsheet.md, Moved
// cells). The <c> elements go as they are, so nothing the file keeps on a cell is lost.
import { setAttribute } from '@gladoffice/ooxml-repair/opc'
import { formatAddress, parseAddress } from '../domain/cell-address'
import { expandWorksheetDimensionToCells, transformWorksheetCells } from '../gateway/xlsx-gateway'
import { insertSparklineGroups } from '../gateway/xlsx-sparkline'
import { inferWorksheetAddresses } from '../gateway/xlsx-structure'
import { copySourceOffset } from './copy-range'
import { editFormulaLocations, moveFormulaLocations } from './formula-locations'
import { cellMover, moveFormula, offsetFormula, type Area, type Move } from './move-references'
import { moveSheetParts, transferRules } from './move-sheet'
import { leavingTable } from './table-references'
import { moveOf, shiftCellArea, type CellMoveOp } from './sheet-positions'
import { editSheetData } from './structure'
import { withTornGroupsWritten } from './torn-groups'
import { worksheetCells } from './xlsx-worksheet-cells'

type Tables = readonly { name: string; range: Area }[]

interface Place {
  readonly sheet: string
  readonly row: number
  readonly column: number
}

/** A cell's element at its new place, its formula and array range with it. */
function carried(
  cell: string,
  move: Move,
  from: Place,
  to: Place,
  before: Tables,
  after: Tables,
): string {
  const rows = to.row - from.row
  const columns = to.column - from.column
  const moved = editFormulaLocations(
    cell,
    (text) => {
      const shifted =
        move.kind === 'sort'
          ? offsetFormula(text, rows, columns)
          : moveFormula(text, from.sheet, move, to.sheet)
      return leavingTable(shifted, from, to, before, from.sheet === to.sheet ? after : [])
    },
    { fragment: true, anchor: (ref) => offsetFormula(ref, rows, columns) },
  )
  const body = moved.indexOf('>') + 1
  return (
    setAttribute(moved.slice(0, body), 'r', formatAddress(to.row, to.column)) + moved.slice(body)
  )
}

/**
 * `op` on `sheet`, in the worksheets `xmls` holds by name: the sheet's own and those that get
 * its cells. Their other formulas and what stands beside the cells follow; returns their names.
 */
export function moveCells(
  xmls: Map<string, string>,
  sheet: string,
  op: CellMoveOp,
  tables: Tables = [],
): string[] {
  const source = xmls.get(sheet)!
  if (op.kind === 'copy-rules') {
    const dest = transferRules(source, xmls.get(op.toSheet)!, op, sheet === op.toSheet)
    const styles = new Map<number, Map<number, string | null>>()
    for (let row = op.to.startRow; row <= op.to.endRow; row++) {
      const cells = new Map<number, string | null>()
      for (let col = op.to.startColumn; col <= op.to.endColumn; col++) cells.set(col, null)
      styles.set(row + 1, cells)
    }
    for (const { address, style } of worksheetCells(inferWorksheetAddresses(source))) {
      if (!address || style === undefined) continue
      const cell = parseAddress(address)
      if (!inside(op.from, cell)) continue
      const offset = copySourceOffset(
        op,
        cell.row - op.from.startRow,
        cell.column - op.from.startColumn,
      )
      styles.get(op.to.startRow + offset.row + 1)!.set(op.to.startColumn + offset.column, style)
    }
    const styled = transformWorksheetCells(
      dest,
      styles,
      (cell, row, column, style) => {
        if (!cell && style === null) return ''
        return setAttribute(
          cell || `<c r="${formatAddress(row - 1, column)}"/>`,
          's',
          style ?? undefined,
        )
      },
      true,
    )
    xmls.set(op.toSheet, expandWorksheetDimensionToCells(styled))
    return [sheet, op.toSheet]
  }
  const after = tables.flatMap((table) => {
    const range = shiftCellArea(table.range, [op])
    return range ? [{ name: table.name, range }] : []
  })
  const move = moveOf(op, sheet)!
  const receivers = op.kind === 'move-range' ? (op.into ?? [op.toSheet ?? sheet]) : [sheet]
  const involved = [...new Set([sheet, ...receivers])]
  const groups: string[] = []
  const placed: { readonly to: Place; readonly cell: string }[] = []
  /** what is written where, '' for no cell: by sheet, row (from 1) and column */
  const written = new Map<string, Map<number, Map<number, string>>>()
  const write = (name: string, row: number, column: number, cell: string) => {
    const rows = written.get(name)!
    rows.set(row + 1, (rows.get(row + 1) ?? new Map<number, string>()).set(column, cell))
  }
  for (const name of involved) {
    const xml = xmls.get(name)
    if (xml === undefined) throw new Error(`"${name}" was not read before its cells move.`)
    written.set(name, new Map())
    // a copy of the receiving sheet is covered where that one is
    const here = move.kind === 'block' && name !== sheet ? { ...move, toSheet: name } : move
    const go = cellMover(name, here)
    const plain = withTornGroupsWritten(inferWorksheetAddresses(xml), name, here)
    for (const { address, style, start, end } of worksheetCells(plain)) {
      if (address === undefined) continue
      const from = parseAddress(address)
      const { row, column } = from
      const to = go(row, column)
      if (to?.row === row && to.column === column && to.sheet === name) continue
      // the blank cells inserted look like the ones they push away
      const styled = op.kind === 'insert-cells' && style !== undefined && inside(op.area, from)
      write(name, row, column, styled ? `<c r="${address}" s="${style}"/>` : '')
      if (to)
        placed.push({
          to,
          cell: carried(plain.slice(start, end), move, { sheet: name, ...from }, to, tables, after),
        })
    }
    // the formulas read the sheets as the move names them, the ranges what is covered here
    const moved = editSheetData(plain, (cells) => moveFormulaLocations(cells, name, move, true))
    const sends = name === sheet && move.kind === 'block' && move.toSheet !== sheet
    xmls.set(name, moveSheetParts(moved, name, here, sends ? groups : undefined))
  }
  for (const name of receivers) {
    if (move.kind === 'block' && move.toSheet !== sheet)
      xmls.set(name, transferRules(source, xmls.get(name)!, move))
    for (const { to, cell } of placed) write(name, to.row, to.column, cell)
    // Excel's id of a group: its prefix may be unknown to this sheet, and the group left has it too
    const arrived = groups.join('').replace(/\sxr2:uid="[^"]*"/g, '')
    if (arrived) xmls.set(name, insertSparklineGroups(xmls.get(name)!, arrived))
  }
  for (const name of involved)
    xmls.set(
      name,
      expandWorksheetDimensionToCells(
        transformWorksheetCells(
          xmls.get(name)!,
          written.get(name)!,
          (_was, _row, _column, cell) => cell,
          true,
        ),
      ),
    )
  return involved
}

const inside = (area: Area, { row, column }: { row: number; column: number }) =>
  row >= area.startRow &&
  row <= area.endRow &&
  column >= area.startColumn &&
  column <= area.endColumn
