// SPDX-License-Identifier: Apache-2.0
// The opened CSV or TSV's own text for the cells nobody changed, and its form for the rest
// (docs/spec/editors/spreadsheet.md, CSV and TSV Save). Loaded on the save that needs it.
import { CellValueType, type ICellData } from '@univerjs/core'
import { ErrorType, FormulaDataModel } from '@univerjs/engine-formula'
import * as csv from '@gladoffice/xlsx-gateway/glad/csv-import'
import { csvField, regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import { displayText, valueText } from '@gladoffice/sheets-core/display-text'
import { regionCsvFormats, regionFormats } from '@gladoffice/sheets-core/region-formats'
import type { WorkbookFile } from '../shared/desktop-api'
import { cellField, withoutFormulaView, type DelimitedFormat } from './csv-export'
import type { CellMove, JournalEntry, StructuralJournalOp } from './edit-journal'
import { formulaViewSheets } from './formula-view'
import { readsPastGrid } from './past-grid'
import { regionCsvCell } from './region-typing'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { constantCell } from './univer-sync/cell-text'
import { positionBefore } from './view-transform'

/** How a save writes the sheet that a CSV or TSV opened as. */
export type CsvForm = ReturnType<typeof csvForm>

/** Cells cut and pasted in the sheet. */
type Block = Extract<StructuralJournalOp, { kind: 'move-range' }>

const holds = (area: Block['from'], row: number, column: number) =>
  row >= area.startRow &&
  row <= area.endRow &&
  column >= area.startColumn &&
  column <= area.endColumn

/** The row and column a cell opened at; undefined for one inserted since. */
function openedAt(
  moves: readonly (CellMove | Block)[],
  row: number,
  column: number,
): [row: number, column: number] | undefined {
  for (let step = moves.length - 1; step >= 0; step--) {
    const move = moves[step]!
    if (move.kind === 'move-range') {
      const { from, to } = move
      if (holds(to, row, column)) {
        row += from.startRow - to.startRow
        column += from.startColumn - to.startColumn
      } else if (holds(from, row, column)) return undefined
      continue
    }
    if (move.kind === 'sort') {
      if (column >= move.range.startColumn && column <= move.range.endColumn)
        row = move.from[row - move.range.startRow] ?? row
      continue
    }
    const onColumns = move.kind === 'insert-cols' || move.kind === 'remove-cols'
    const before = positionBefore(move, onColumns ? column : row)
    if (before === null) return undefined
    if (onColumns) column = before
    else row = before
  }
  return [row, column]
}

/** The rows of a file, each field as it is written, quotes included; `end`: its first line end. */
function rawRows(text: string, delimiter: string) {
  const mark = `\\u${delimiter.charCodeAt(0).toString(16).padStart(4, '0')}`
  const fields = new RegExp(`((?:"(?:[^"]+|"")*"?)?[^${mark}\\r\\n]*)(${mark}|\\r\\n?|\\n|$)`, 'gy')
  const rows: string[][] = [[]]
  let end = ''
  for (const [, raw, after] of text.matchAll(fields)) {
    rows.at(-1)!.push(raw!)
    if (after === delimiter) continue
    if (!after) break
    end ||= after
    rows.push([])
  }
  // nothing follows the last line end
  const closed = rows.at(-1)!.join() === '' && rows.at(-1)!.length === 1
  return { rows: closed ? rows.slice(0, -1) : rows, end: end || '\r\n', closed }
}

/**
 * `moves`, what moved in the sheet since it opened (asked for each cell, as a line may be
 * inserted while a save reads), only chooses the field to compare with: a
 * field is written for a cell it opens as, so even a wrong one never writes another value.
 * None for a sheet the file did not open as. Saved in the other format, only the values stay.
 */
export function csvForm(
  text: string,
  file: Pick<WorkbookFile, 'name' | 'textDelimiter' | 'textDecimal'>,
  format: DelimitedFormat,
  moves: () => readonly (CellMove | Block)[] | undefined,
) {
  const read = file.textDelimiter ?? ','
  const own = /\.tsv$/i.test(file.name) === (format === 'tsv')
  const delimiter = own ? read : format === 'tsv' ? '\t' : regionCsvDelimiter()
  const body = csv.splitSepDeclaration(text).text
  const { rows, end, closed } = rawRows(body, read)
  const formats = regionCsvFormats(file.textDecimal)
  const decimal = file.textDecimal ?? regionFormats().decimal
  const patternOf = (cell: ICellData | null) =>
    (typeof cell?.s === 'object' && cell.s?.n?.pattern) || ''
  const columns = rows.reduce((most, row) => Math.max(most, row.length), 0)
  const value = (raw: string) =>
    raw[0] !== '"'
      ? raw
      : raw.indexOf('"', 1) === raw.length - 1
        ? raw.slice(1, -1)
        : (csv.parseCsv(raw, read, true)[0]?.[0] ?? '')
  const allQuoted =
    own && body.includes('"') && rows.every((row) => row.every((raw) => !raw || raw[0] === '"'))
  const needless = (raw = '') => own && raw[0] === '"' && csvField(value(raw), delimiter) !== raw
  const at = (row: number, column: number, moved = moves()): [row?: number, column?: number] =>
    (moved && openedAt(moved, row, column)) ?? []
  /** The same by whole lines: cells cut from a row or pasted into it leave its length. */
  const lineAt = (row: number, column: number) =>
    at(
      row,
      column,
      moves()?.filter(({ kind }) => kind !== 'move-range'),
    )

  /** The field a cell opened from, while it is still the cell the field opens as. */
  const untouched = (row: number, column: number, cell: ICellData, format: string) => {
    // an undo can fill inserted lines with the file's cells again
    const [fileRow = row, fileColumn = column] = at(row, column)
    const raw = rows[fileRow]?.[fileColumn]
    const field = raw && value(raw).replace(/\r\n?/g, '\n')
    if (!field) return undefined
    const typed = regionCsvCell(field, false, formats)
    // an opened CSV has no wrapped cells
    const opened = constantCell(typed?.v ?? field, false)
    const same =
      cell.v === opened.v &&
      // the grid types a bare number
      cell.t === (opened.t ?? CellValueType.NUMBER) &&
      !cell.p &&
      !cell.f &&
      format === patternOf(typed)
    return !same ? undefined : own ? raw : csvField(value(raw!), delimiter)
  }
  /**
   * The field of any other cell, quoted as the file quotes; a new row is written like the last.
   * `v`, a number in the format its field opened with, keeps that format's `text` only where it
   * opens again as `v`; else it is written whole and plain.
   */
  const field = (
    row: number,
    column: number,
    text: string,
    v?: ICellData['v'],
    format = '',
  ): string => {
    const [fileRow = -1, fileColumn = column] = at(row, column)
    const raw = rows[fileRow]?.[fileColumn]
    if (!raw && !text) return ''
    if (
      raw &&
      format &&
      typeof v === 'number' &&
      format === patternOf(regionCsvCell(value(raw), false, formats))
    ) {
      const opensAsIs = (text: string) =>
        Number(regionCsvCell(text, false, formats)?.v).toPrecision(15) === v.toPrecision(15)
      const plain = (format?: string) => valueText(v, format, false, decimal as '.' | ',')
      if (!opensAsIs(text)) {
        // no field opens as a date with a time: ISO 8601 keeps both, a serial number would not
        const isDate = format === formats.shortDate && v >= 1 && v < 2_958_466
        text = plain(isDate ? 'yyyy-mm-dd hh:mm' : format.replace(/^h:/, '[h]:'))
        if (!isDate && !opensAsIs(text)) text = plain()
      }
    }
    return csvField(text, delimiter, allQuoted || needless(raw || rows.at(-1)?.[fileColumn]))
  }
  const line = (row: number, fields: string[]): string => {
    /** whether the file's row has this column; undefined for a column the file has not */
    const has = (column: number) => {
      const [fileRow = -1, fileColumn = columns] = lineAt(row, column)
      return fileColumn < columns ? fileColumn < (rows[fileRow]?.length ?? columns) : undefined
    }
    if (!own) return fields.join(delimiter) + '\r\n'
    // the sheet is a rectangle: a short row stays short, blank last columns stay
    while (fields.length > 1 && !fields.at(-1) && has(fields.length - 1) === false) fields.pop()
    while (has(fields.length)) fields.push(field(row, fields.length, ''))
    return fields.join(delimiter) + end
  }
  /** The whole text around the lines of the sheet's first `row` rows. */
  const whole = (lines: string, row: number): string => {
    if (!own) return lines
    // the sheet's used range leaves out the file's blank last rows
    for (; ; row++) {
      const last = rows[lineAt(row, 0)[0] ?? -1]
      if (!last || last.some(value)) break
      lines += line(row, [])
    }
    const all = text.slice(0, text.length - body.length) + lines
    return closed ? all : all.slice(0, -end.length)
  }
  /** The format the field of a cell opened with. */
  const formatAt = (row: number, column: number): string => {
    const [fileRow = -1, fileColumn = column] = at(row, column)
    return patternOf(regionCsvCell(value(rows[fileRow]?.[fileColumn] ?? ''), false, formats))
  }
  /** The fields of the file's rows, as a save writes those that nobody changed. */
  const asOpened = () =>
    own ? rows : rows.map((row) => row.map((raw) => csvField(value(raw), delimiter)))
  return { decimal, untouched, field, line, whole, asOpened, formatAt }
}

/** The rows of fields after whole rows or columns were put in or taken out. */
function moveLines(rows: string[][], { kind, index, count }: LineMove): void {
  const blanks = (length: number) => Array.from({ length }, () => '')
  if (kind === 'remove-rows') rows.splice(index, count)
  else if (kind === 'insert-rows') {
    const width = rows.reduce((most, row) => Math.max(most, row.length), 0)
    const added = Array.from({ length: count }, () => blanks(width))
    if (index < rows.length) rows.splice(index, 0, ...added)
  } else
    for (const row of rows)
      if (kind === 'remove-cols') row.splice(index, count)
      else if (index < row.length) row.splice(index, 0, ...blanks(count))
}
type LineMove = Extract<
  StructuralJournalOp,
  { kind: 'insert-rows' | 'remove-rows' | 'insert-cols' | 'remove-cols' }
>
const isMove = (op: StructuralJournalOp): op is LineMove | Block =>
  /^((insert|remove)-(rows|cols)|move-range)$/.test(op.kind)

function putField(rows: string[][], row: number, column: number, field: string): void {
  // a blank makes no line longer
  if (!field && column >= (rows[row]?.length ?? 0)) return
  while (rows.length <= row) rows.push([])
  const fields = rows[row]!
  while (fields.length < column) fields.push('')
  fields[column] = field
}

function moveBlock(rows: string[][], { from, to }: Block): void {
  // whole before it is written: the block may go onto a part of itself
  const block = rows.slice(from.startRow, from.endRow + 1).map((fields) => {
    const cut = fields.slice(from.startColumn, from.endColumn + 1)
    fields.fill('', from.startColumn, from.endColumn + 1)
    return cut
  })
  for (let row = 0; row <= from.endRow - from.startRow; row++)
    for (let column = 0; column <= from.endColumn - from.startColumn; column++)
      putField(rows, to.startRow + row, to.startColumn + column, block[row]?.[column] ?? '')
}

/**
 * The text of a file the grid never loads whole: its own lines, with the cells edited since.
 * Undefined after what they do not tell: cells cut to or from another sheet, and formulas that read
 * cells the grid does not have or fill several.
 */
export function editedCsv(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  text: string,
  format: DelimitedFormat,
): string | undefined {
  const { file, editJournal } = state
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const sheet = workbook?.getActiveSheet()
  const id = sheet?.getSheetId() ?? ''
  // where an Undo stands beside the deletion it takes back, which the cell moves do not tell
  const ops = editJournal.structuralOps.get(id) ?? []
  const moves = ops.filter(isMove)
  const edits = [...(editJournal.cells.get(id)?.values() ?? [])]
  // sizes, hidden lines and merges are not in the text
  const isTold = (op: StructuralJournalOp) =>
    isMove(op) ? !('toSheet' in op && op.toSheet) : /^(set|merge|unmerge)-/.test(op.kind)
  if (!sheet || id !== file.sheets[0]?.id || !ops.every(isTold)) return undefined
  if (editJournal.arrivals.get(id)?.length) return undefined
  const hasFormulas = edits.some(({ formula }) => formula)
  const model = runtime.univer.__getInjector().get(FormulaDataModel)
  const spills = model.getArrayFormulaRange()[workbook!.getId()]?.[id] ?? {}
  if (hasFormulas && Object.values(spills).some((row) => Object.keys(row ?? {}).length))
    return undefined
  const form = csvForm(text, file, format, () => moves)
  const rows = form.asOpened().map((fields) => [...fields])
  for (const move of moves)
    if (move.kind === 'move-range') moveBlock(rows, move)
    else moveLines(rows, move)
  const styles = workbook!.getWorkbook().getStyles()
  const put = (row: number, column: number, cell: ICellData, shown: () => string) =>
    putField(rows, row, column, cellField(cell, [row, column], styles, shown, false, form))
  /** a value the grid has not read, in the format its field opened with */
  const putUnread = (row: number, column: number, value: JournalEntry['value']) => {
    const pattern = form.formatAt(row, column)
    const cell = { ...constantCell(value, false), ...(pattern && { s: { n: { pattern } } }) }
    put(row, column, cell, () => displayText(value as number, pattern, false))
  }
  for (const { value, ...area } of editJournal.bulkConstantFills.get(id) ?? [])
    for (let row = area.startRow; row <= area.endRow; row++)
      for (let column = area.startColumn; column <= area.endColumn; column++)
        putUnread(row, column, value)
  for (const { row, column, value, hasValue, formula } of edits) {
    const inGrid = sheet.getSheet().getCellRaw(row, column)
    const isRead = inGrid?.p || (inGrid?.v ?? null) !== null
    // a format alone, on a cell the grid has not read yet
    if (!hasValue && !isRead) continue
    // past-grid.ts has #N/A for what it cannot calculate
    if (
      formula &&
      (!isRead || (inGrid!.v === ErrorType.NA && readsPastGrid(runtime, state, id, formula)))
    )
      return undefined
    if (!isRead) {
      putUnread(row, column, value)
      continue
    }
    put(row, column, inGrid!, () =>
      withoutFormulaView(formulaViewSheets(state), id, () =>
        sheet.getRange(row, column).getDisplayValue(),
      ),
    )
  }
  return form.whole(rows.map((fields, row) => form.line(row, fields)).join(''), rows.length)
}
