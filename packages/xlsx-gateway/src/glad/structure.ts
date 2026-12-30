// SPDX-License-Identifier: Apache-2.0
// What src/gateway/xlsx-structure.ts hands to ours: references and ranges that follow inserted,
// deleted and moved cells, read by move-references.ts and written by formula-locations.ts and
// move-sheet.ts (docs/spec/editors/spreadsheet.md, Moved references).
import { setAttribute, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import {
  assertSwapKeepsAnchorIntact,
  axisOf,
  materializeSharedGroupsTheShiftBreaks,
  setTableColumnsCount,
  shiftDrawingAnchors,
  StructuralShiftError,
  tableColumnsOrAbort,
  toShift,
  type CellArea,
  parseTablePart,
  type Shift,
  type StructuralOp,
} from '../gateway/xlsx-structure'
import { parseRange } from '../domain/cell-address'
import { moveFormulaLocations } from './formula-locations'
import { areaText, moveFormula, moveRange } from './move-references'
import { moveSheetParts } from './move-sheet'
import { isCellMove, moveOf, shiftCellArea, type CellMoveOp } from './sheet-positions'
import { withTornGroupsWritten } from './torn-groups'
import { editDefinedNameBodies, editOpenTag, workbookElements } from './xlsx-workbook-xml'

export { shiftCellArea }

type TablePart = ReturnType<typeof parseTablePart>

const TABLE_FILTER = /(<autoFilter\b[^>]*?\sref=")([^"]*)/

/// A table's filter ends above its totals row. A row inserted between them is below the filter's
/// range, which would leave it out: when the filter reached the totals before, it does after.
export function filterToTotals(tableXml: string, before: string): string {
  const reach = (xml: string) => {
    const ref = TABLE_FILTER.exec(xml)?.[2]
    const { endRow, totalsRows } = parseTablePart(xml)
    return { area: ref ? parseRange(ref) : undefined, last: endRow - totalsRows }
  }
  const [was, now] = [reach(before), reach(tableXml)]
  if (!now.area || was.area?.endRow !== was.last || now.area.endRow === now.last) return tableXml
  const ref = areaText({ ...now.area, endRow: now.last })
  return tableXml.replace(TABLE_FILTER, (_, open: string) => open + ref)
}

/// Embedded objects follow the cells, and a form control's anchor in `<controls>` too unless it is
/// set not to move with cells.
export function shiftOleObjectAnchors(worksheetXml: string, ops: readonly StructuralOp[]): string {
  if (!/<(?:oleObjects|controls)\b/.test(worksheetXml)) return worksheetXml
  return worksheetXml
    .replace(/<oleObjects\b[\s\S]*?<\/oleObjects>/g, (block) => shiftDrawingAnchors(block, ops))
    .replace(/<controls\b[\s\S]*?<\/controls>/g, (block) =>
      block.replace(
        /<anchor\b[^>]*(?:move|size)WithCells="(?:1|true)"[\s\S]*?<\/anchor>/g,
        (anchor) => shiftDrawingAnchors(anchor, ops),
      ),
    )
}

/// Rewrites references to the edited sheet inside another sheet's formulas
/// (only tokens qualified with the edited sheet's name shift).
export function shiftCrossSheetFormulas(
  otherWorksheetXml: string,
  editedSheetName: string,
  ops: readonly StructuralOp[],
): string {
  let xml = otherWorksheetXml
  for (const op of ops) {
    const move = moveOf(op, editedSheetName)
    if (!move) continue
    xml = moveSheetParts(xml, '', move)
    xml =
      'index' in op
        ? materializeSharedGroupsTheShiftBreaks(
            xml,
            editedSheetName,
            toShift(op),
            axisOf(op),
            false,
          )
        : withTornGroupsWritten(xml, '', move)
    xml = editSheetData(xml, (cells) => moveFormulaLocations(cells, '', move, true))
  }
  return xml
}

/// Rewrites qualified references in workbook definedNames the same way.
export function shiftDefinedNames(
  workbookXml: string,
  editedSheetName: string,
  ops: readonly StructuralOp[],
): string {
  let xml = workbookXml
  const ole = xml.includes('oleSize') && workbookElements(xml, ['oleSize'])[0]
  if (ole) {
    const view = workbookElements(xml, ['bookViews', 'workbookView'])[0]
    const active = Number(view?.attributes.get('activeTab') ?? 0)
    const sheet = workbookElements(xml, ['sheets', 'sheet'])[active]
    if (sheet?.attributes.get('name') === editedSheetName) {
      const was = ole.attributes.get('ref')!
      let ref: string | null = was
      for (const op of ops) {
        const move = moveOf(op, editedSheetName)
        if (move && ref) ref = moveRange(ref, editedSheetName, move)
      }
      if (!ref) xml = withoutSpans(xml, [ole])
      else if (ref !== was) xml = editOpenTag(xml, ole, (tag) => setAttribute(tag, 'ref', ref))
    }
  }
  for (const op of ops) {
    const move = moveOf(op, editedSheetName)
    if (!move) continue
    // the editor keeps print areas and print titles where they were, and the filter but for a block
    const kept = move.kind === 'block' ? '_xlnm.Print' : '_xlnm'
    const stays = (name: string) => isCellMove(op) && name.startsWith(kept)
    // formulas found by path, read as text and replaced by span (any prefix, CDATA read)
    xml = editDefinedNameBodies(xml, (formula, name) =>
      stays(name) ? formula : moveFormula(formula, '', move),
    )
  }
  return xml
}

/// Rewrites the references of a part beside the sheets (a chart, table, drawing or
/// control) to the edited sheet; `home` is the sheet its unqualified ones read.
export function shiftChartReferences(
  partXml: string,
  editedSheetName: string,
  ops: readonly StructuralOp[],
  home: string,
): string {
  return ops.reduce((xml, op) => {
    const move = moveOf(op, editedSheetName)
    return move ? moveFormulaLocations(xml, home, move) : xml
  }, partXml)
}

/** A table's part after cells moved by themselves: it goes along whole or stays. */
export function moveTable(tableXml: string, table: CellArea, op: CellMoveOp): string {
  const { startRow, startColumn } = shiftCellArea(table, [op])!
  const [rows, columns] = [startRow - table.startRow, startColumn - table.startColumn]
  if (rows === 0 && columns === 0) return tableXml
  const from = { startRow: 0, endRow: Infinity, startColumn: 0, endColumn: Infinity }
  const to = { ...from, startRow: rows, startColumn: columns }
  return moveSheetParts(tableXml, '', moveOf({ kind: 'move-range', from, to }, '')!)
}

/// The filter's columns and the sort conditions go with the table's ranges (moveSheetParts).
export function removeTableColumns(
  tableXml: string,
  table: TablePart,
  width: number,
  first: number,
  last: number,
): string {
  const columns = tableColumnsOrAbort(tableXml, table, width)
  const xml = tableXml.slice(0, columns[first]!.start) + tableXml.slice(columns[last]!.end)
  return setTableColumnsCount(xml, width - (last - first + 1))
}

/** Whether dragged rows part the cells of a shared formula, or change what one of them reads. */
export function swapTears(
  { first, second }: NonNullable<Shift['swap']>,
  [anchor, ...followers]: readonly number[],
  references: readonly {
    readonly shifts: boolean
    readonly start: number
    readonly startRelative: boolean
    readonly end: number
    readonly endRelative: boolean
  }[],
  cellsMove: boolean,
): boolean {
  // A relative end can pass the fixed one further down a fill.
  const touched = (start: number, end: number) =>
    Math.min(start, end) <= second.end && Math.max(start, end) >= first.start
  return [anchor!, ...followers].some((cell) => {
    const offset = cell - anchor!
    return (
      (cellsMove && touched(cell, cell)) ||
      references.some(
        ({ shifts, start, startRelative, end, endRelative }) =>
          shifts && touched(start + (startRelative ? offset : 0), end + (endRelative ? offset : 0)),
      )
    )
  })
}

/// Rewrites `<f>` bodies plus shared/array formula `ref` attributes and a data table's input
/// cells, in a sheet's rows only: what stands around them goes with moveSheetParts. `xml` is a
/// worksheet, the text before or after its rows, or one row.
export function transformFormulas(xml: string, sheetName: string, shift: Shift): string {
  const move = moveOf(shift.op, sheetName)!
  const moved = (cells: string) =>
    moveFormulaLocations(cells, sheetName, move, true, (ref, name) => {
      // An array anchor spanning the swapped blocks would be torn — only wholesale moves of
      // it (or no contact at all) are safe.
      if (shift.swap && name === 'ref') assertSwapKeepsAnchorIntact(ref, shift.swap)
      const to = moveRange(ref, sheetName, move)
      if (to === null && name === 'ref') {
        throw new StructuralShiftError('Deletion would remove a shared formula anchor — aborted.')
      }
      return to
    })
  return /^<row\b/.test(xml) ? moved(xml) : editSheetData(xml, moved)
}

/// The rows of a sheet through `edit`, with nothing around them.
export function editSheetData(xml: string, edit: (cells: string) => string): string {
  const open = /<sheetData\b[^>]*>/.exec(xml)
  const start = open ? open.index + open[0].length : 0
  const end = xml.lastIndexOf('</sheetData>')
  if (!open || end < start) return xml
  const cells = xml.slice(start, end)
  const edited = edit(cells)
  return edited === cells ? xml : xml.slice(0, start) + edited + xml.slice(end)
}
