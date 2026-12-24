// SPDX-License-Identifier: Apache-2.0
// What belongs to a block of cells moved on its sheet (a drag, a cut and paste, cells
// inserted or deleted): one rule for the editor's screen and for the file. The moved cells
// and their formulas are cell edits of the save.
import { columnIndex, columnLabel, parseRange } from '../domain/cell-address'
import { sameSheetName, scanSheetRanges, type SheetReference } from './sheet-references'

export interface MovedBlock {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

export interface RangeMove {
  readonly kind: 'move-range'
  readonly from: MovedBlock
  /** the same size as `from` */
  readonly to: MovedBlock
}

const holds = (block: MovedBlock, area: MovedBlock) =>
  area.startRow >= block.startRow &&
  area.endRow <= block.endRow &&
  area.startColumn >= block.startColumn &&
  area.endColumn <= block.endColumn

/** An area after the move: null when the block covered it; one only partly in it stays. */
export function moveArea(area: MovedBlock, { from, to }: RangeMove): MovedBlock | null {
  if (!holds(from, area)) return holds(to, area) ? null : area
  const rows = to.startRow - from.startRow
  const columns = to.startColumn - from.startColumn
  return {
    startRow: area.startRow + rows,
    endRow: area.endRow + rows,
    startColumn: area.startColumn + columns,
    endColumn: area.endColumn + columns,
  }
}

/** An address (`$B$4:$B$13`) after the move, its `$` marks kept; null when it was covered. */
export function moveAddress(address: string, move: RangeMove): string | null {
  if (!/^\$?[A-Z]{1,3}\$?[0-9]+(:\$?[A-Z]{1,3}\$?[0-9]+)?$/i.test(address)) return address
  const area = parseRange(address.replaceAll('$', '').toUpperCase())
  const moved = moveArea(area, move)
  if (moved === null || moved === area) return moved && address
  return address.replace(
    /([A-Z]+)(\$?)([0-9]+)/gi,
    (_cell, column: string, mark: string, row: string) =>
      columnLabel(columnIndex(column) + moved.startColumn - area.startColumn) +
      mark +
      String(Number(row) + moved.startRow - area.startRow),
  )
}

/** A chart range or a name's formula with its references to the block on `sheetName` moved. */
export function moveReferences(formula: string, sheetName: string, move: RangeMove): string {
  let result = ''
  let at = 0
  for (const { first, second, separator, start, end } of scanSheetRanges(formula)) {
    const { qualifier } = first
    if (!qualifier || qualifier.last !== undefined || !sameSheetName(qualifier.first, sheetName))
      continue
    const moved = moveAddress(second ? `${first.address}:${second.address}` : first.address, move)
    if (moved === null) continue
    const [from, to] = second ? moved.split(':') : [moved]
    const written = (reference: SheetReference, address: string) =>
      `${reference.qualifier!.text}!${address}`
    result += formula.slice(at, start) + written(first, from!)
    if (second) result += separator + written(second, to!)
    at = end
  }
  return result + formula.slice(at)
}
