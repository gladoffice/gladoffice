// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// A sheet as CSV, TSV or JSON, with charts and display text (xlsx.ts).
import { displayText, valueText } from '@gladoffice/sheets-core/display-text'
import { csvField, regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import { sheetRecordsJson } from '@gladoffice/sheets-core/json-table'
import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { CliError, EXIT, type Warning } from '../result'
import {
  hiddenRowsInRange,
  readRangeIndexed,
  type OpenedWorkbook,
  type Scalar,
  type SheetMeta,
  pickSheet,
  withOpenWorkbook,
} from './xlsx'
import {
  type NotEvaluated,
  arrayFormulaCells,
  arrayFormulasWarning,
  notEvaluatedWarning,
  boundingBox,
  recalcBands,
  recalcRangeForRead,
} from './xlsx-formulas'

// ── csv ────────────────────────────────────────────────────────────────

/** The sidecar rejects a read_range above this many cells per request (lib.rs MAX_RANGE_CELLS). */
const RANGE_CELL_CAP = 100_000
/** Same ceiling as the app's Export as CSV (MAX_CSV_EXPORT_CHARS in apps/sheets/src/shared/ipc-channels.ts). */
const MAX_CSV_CHARS = 64_000_000

interface SheetCsv {
  sheet: string
  sheets: number
  rows: number
  columns: number
  formulas: number
  /** formulas left empty because the formula engine could not load the workbook */
  not_evaluated?: NotEvaluated
  /** for the command's warnings, not its detail */
  warnings?: Warning[]
  text: string
}

type SheetTextFormat = 'csv' | 'tsv' | 'json'

/** A chart that came with the file: its part, sheet, plot types and series. */
export interface FileChart extends ChartVisualState {
  chartPath: string
  sheetName: string
}

/** A chart, picture or shape that came with the file, where its drawing holds it. */
export type FileVisual = Omit<NonNullable<OpenedWorkbook['visuals']>[number], 'chart'> & {
  sheetName: string
  /** a chart's part, plot types and series */
  chart?: FileChart
}

export async function fileVisuals(path: string): Promise<Map<string, FileVisual>> {
  return withOpenWorkbook(path, async (_client, wb) => {
    const out = new Map<string, FileVisual>()
    for (const { chart, ...v } of wb.visuals ?? []) {
      const sheetName = wb.sheets.find((s) => s.id === v.sheetId)?.name ?? ''
      out.set(v.id, {
        ...v,
        sheetName,
        ...(v.chartPath && chart ? { chart: { ...chart, chartPath: v.chartPath, sheetName } } : {}),
      })
    }
    return out
  })
}

/** A picture of the workbook, by its visual's id or by the cell of `sheet` it is in; undefined without one there. */
export async function filePicture(
  path: string,
  sheet: string | undefined,
  by: { visual: string } | { cell: { row: number; column: number } },
): Promise<{ bytes: Uint8Array; altText?: string | undefined } | undefined> {
  return withOpenWorkbook(path, async (client, wb) => {
    const visual =
      'visual' in by
        ? wb.visuals?.find(({ id, kind }) => id === by.visual && kind === 'image')
        : undefined
    const found =
      'visual' in by
        ? visual
        : wb.sheets
            .find(({ name }) => name === sheet)
            ?.cellImages?.find(
              ({ row, column }) => row === by.cell.row && column === by.cell.column,
            )
    if (!found) return undefined
    const { base64 } = await client.readMedia({ sessionId: wb.sessionId, visualId: found.id })
    return { bytes: Buffer.from(base64, 'base64'), altText: visual?.altText }
  })
}

/**
 * One worksheet as CSV, TSV or JSON records, cell text formatted the way the grid shows
 * it (number formats applied, formulas by their cached or freshly evaluated value); the
 * same shapes the app's Save As writes (docs/spec/conversions.md, 6). Rows are produced
 * band by band so a wide, sparse used range never needs a dense grid of the whole sheet.
 */
export async function sheetToCsv(
  path: string,
  opts: {
    sheet?: string
    format?: SheetTextFormat
    formatted?: boolean
    /** leaves hidden rows and columns out, as HTML does; CSV, TSV and JSON keep them, as Excel's CSV */
    visibleOnly?: boolean
  },
): Promise<SheetCsv> {
  const format = opts.format ?? 'csv'
  const delimiter = format === 'tsv' ? '\t' : regionCsvDelimiter()
  const shown: string[][] = []
  const values: unknown[][] = []
  // JSON writes a date or time as ISO text, by its number format (conversions.md, 6)
  const numberFormats: (string | undefined)[][] = []
  return withOpenWorkbook(path, async (client, wb) => {
    const meta = pickSheet(wb, opts.sheet) as SheetMeta
    const styles = wb.styles ?? []
    const date1904 = wb.date1904 === true
    // CSV and TSV carry values unless asked for the shown text (conversions.md, Workbook to
    // CSV values); JSON's records are typed already
    const decimal = delimiter === ';' ? ',' : '.'
    const cellText = (value: Scalar, numberFormat: string | undefined) =>
      format === 'json' || opts.formatted
        ? displayText(value, numberFormat, date1904)
        : valueText(value, numberFormat, date1904, decimal)
    const others =
      opts.sheet === undefined
        ? wb.sheets.filter((s) => s.name !== meta.name && !s.chartSheet && !s.hidden)
        : []
    const columnStyles = new Map<number, number>()
    const hiddenColumns = new Set<number>()
    for (const span of meta.columnWidths ?? []) {
      for (let c = span.startColumn; c <= span.endColumn && c < meta.columnCount; c++) {
        if (span.styleIndex !== undefined) columnStyles.set(c, span.styleIndex)
        if (span.hidden && opts.visibleOnly) hiddenColumns.add(c)
      }
    }
    const lines: string[] = []
    let chars = 0
    let formulas = 0
    let notEvaluated: NotEvaluated | undefined
    // a workbook with array formulas gets no recomputed result: its formulas show what it
    // stores, and the export warns even where every one is stored (it may be stale, also one
    // read from an array on another sheet), so every sheet is checked
    const arrays = await arrayFormulaCells(client, wb)
    if (meta.rowCount > 0 && meta.columnCount > 0) {
      const whole = {
        startRow: 0,
        endRow: meta.rowCount - 1,
        startColumn: 0,
        endColumn: meta.columnCount - 1,
      }
      for (const band of recalcBands(whole, RANGE_CELL_CAP)) {
        const r = await readRangeIndexed(client, wb.sessionId, meta.id, band)
        const height = band.endRow - band.startRow + 1
        const grid: string[][] = Array.from({ length: height }, () =>
          Array<string>(meta.columnCount).fill(''),
        )
        // JSON keeps numbers and booleans typed (sheetRecordsJson)
        const typed: unknown[][] = Array.from({ length: height }, () => [])
        const typedFormats: (string | undefined)[][] = Array.from({ length: height }, () => [])
        // OOXML precedence: the cell's own xf, then the row default, then the column default
        const rowStyles = new Map((r.rows ?? []).map((row) => [row.row, row.styleIndex]))
        const pending: { row: number; column: number; format?: string }[] = []
        for (const c of r.cells) {
          if (c.formula) formulas++
          const styleIndex = c.styleIndex ?? rowStyles.get(c.row) ?? columnStyles.get(c.column)
          const format = styleIndex === undefined ? undefined : styles[styleIndex]?.numberFormat
          if (c.value === undefined || c.value === null) {
            if (c.formula) pending.push({ row: c.row, column: c.column, format })
            continue
          }
          grid[c.row - band.startRow]![c.column] = cellText(c.value, format)
          typed[c.row - band.startRow]![c.column] = c.value
          typedFormats[c.row - band.startRow]![c.column] = format
        }
        if (pending.length && !arrays.length) {
          const evaluated = await recalcRangeForRead(
            client,
            path,
            meta.name,
            boundingBox(pending),
            pending.length,
          )
          if (evaluated.notEvaluated)
            notEvaluated = {
              cells: (notEvaluated?.cells ?? 0) + evaluated.notEvaluated.cells,
              reason: evaluated.notEvaluated.reason,
            }
          const formats = new Map(pending.map((p) => [`${p.row}:${p.column}`, p.format]))
          for (const cell of evaluated.cells) {
            const row = grid[cell.row - band.startRow]
            if (!row || row[cell.column] !== '') continue
            // the engine formats in en-US: a number goes by the cell's format, as the grid shows it
            row[cell.column] =
              cell.isError || cell.number === undefined
                ? cell.formatted
                : cellText(cell.number, formats.get(`${cell.row}:${cell.column}`))
            typed[cell.row - band.startRow]![cell.column] = cell.number ?? cell.boolean
            typedFormats[cell.row - band.startRow]![cell.column] = formats.get(
              `${cell.row}:${cell.column}`,
            )
          }
        }
        const hiddenRows = opts.visibleOnly
          ? hiddenRowsInRange(meta, r, band.startRow, band.endRow)
          : undefined
        for (const [i, row] of grid.entries()) {
          if (hiddenRows?.has(band.startRow + i)) continue
          const shownCells = row.filter((_, column) => !hiddenColumns.has(column))
          const line = shownCells.map((text) => csvField(text, delimiter)).join(delimiter) + '\r\n'
          chars += line.length
          if (chars > MAX_CSV_CHARS) throw tooLarge(format)
          if (format === 'json') {
            shown.push(row)
            values.push(typed[i]!)
            numberFormats.push(typedFormats[i]!)
          } else lines.push(line)
        }
      }
    }
    const text =
      format === 'json'
        ? sheetRecordsJson(shown, values, { formats: numberFormats, date1904 })
        : lines.join('')
    // JSON repeats the headings in every record: the same ceiling on what is written
    if (text.length > MAX_CSV_CHARS) throw tooLarge(format)
    return {
      sheet: meta.name,
      sheets: wb.sheets.length,
      rows: meta.rowCount,
      columns: meta.columnCount,
      formulas,
      ...(notEvaluated ? { not_evaluated: notEvaluated } : {}),
      ...(arrays.length || notEvaluated || others.length
        ? {
            warnings: [
              ...(arrays.length ? [arrayFormulasWarning(arrays)] : []),
              ...(notEvaluated ? [notEvaluatedWarning(notEvaluated)] : []),
              ...(others.length ? [otherSheetsWarning(meta.name, others, format)] : []),
            ],
          }
        : {}),
      text,
    }
  })
}

/** A text file holds one sheet, as in Excel: the ones left out are named, never dropped silently. */
function otherSheetsWarning(
  written: string,
  others: readonly { name: string }[],
  format: SheetTextFormat,
): Warning {
  const names = others.map((s) => s.name)
  return {
    code: 'other_sheets_not_exported',
    message: `only the sheet "${written}" is in the ${format.toUpperCase()}; the workbook's other sheets (${names.join(', ')}) are not`,
    suggestion: `convert again with --sheet <name> for each: ${names.map((n) => `--sheet ${JSON.stringify(n)}`).join(', ')}`,
  }
}

const tooLarge = (format: SheetTextFormat) =>
  new CliError(EXIT.conversion, `sheet is too large to export as ${format}`, {
    limit_chars: MAX_CSV_CHARS,
  })
