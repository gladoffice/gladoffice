// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// A sheet as CSV, with charts and display text (xlsx.ts).
import * as numfmt from 'numfmt'
import { CliError, EXIT } from '../result'
import { type Scalar, readRangeIndexed, type SheetMeta, pickSheet, withOpenWorkbook } from './xlsx'
import { type NotEvaluated, boundingBox, recalcBands, recalcRangeForRead } from './xlsx-formulas'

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
  csv: string
}

/**
 * One worksheet as CSV, cell text formatted the way the grid shows it (number
 * formats applied, formulas by their cached or freshly evaluated value); the
 * same shape the app's Export as CSV writes. Rows are produced band by band so
 * a wide, sparse used range never needs a dense grid of the whole sheet.
 */
/** The chart parts of a workbook by the visual id sheet read lists (visual-1 → xl/charts/chart1.xml). */
export async function chartPathsById(path: string): Promise<Map<string, string>> {
  return withOpenWorkbook(path, async (_client, wb) => {
    const out = new Map<string, string>()
    for (const v of wb.visuals ?? []) if (v.chartPath) out.set(v.id, v.chartPath)
    return out
  })
}

export async function sheetToCsv(path: string, opts: { sheet?: string }): Promise<SheetCsv> {
  return withOpenWorkbook(path, async (client, wb) => {
    const meta = pickSheet(wb, opts.sheet) as SheetMeta
    const styles = wb.styles ?? []
    const date1904 = wb.date1904 === true
    const columnStyles = new Map<number, number>()
    for (const span of meta.columnWidths ?? []) {
      if (span.styleIndex === undefined) continue
      for (let c = span.startColumn; c <= span.endColumn && c < meta.columnCount; c++) {
        columnStyles.set(c, span.styleIndex)
      }
    }
    const lines: string[] = []
    let chars = 0
    let formulas = 0
    let notEvaluated: NotEvaluated | undefined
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
        // OOXML precedence: the cell's own xf, then the row default, then the column default
        const rowStyles = new Map((r.rows ?? []).map((row) => [row.row, row.styleIndex]))
        const pending: { row: number; column: number }[] = []
        for (const c of r.cells) {
          if (c.formula) formulas++
          if (c.value === undefined || c.value === null) {
            if (c.formula) pending.push({ row: c.row, column: c.column })
            continue
          }
          const styleIndex = c.styleIndex ?? rowStyles.get(c.row) ?? columnStyles.get(c.column)
          const format = styleIndex === undefined ? undefined : styles[styleIndex]?.numberFormat
          grid[c.row - band.startRow]![c.column] = displayText(c.value, format, date1904)
        }
        if (pending.length) {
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
          for (const cell of evaluated.cells) {
            const row = grid[cell.row - band.startRow]
            if (row && row[cell.column] === '') row[cell.column] = cell.formatted
          }
        }
        for (const row of grid) {
          const line = row.map(csvField).join(',') + '\r\n'
          chars += line.length
          if (chars > MAX_CSV_CHARS) {
            throw new CliError(EXIT.conversion, 'sheet is too large to export as CSV', {
              limit_chars: MAX_CSV_CHARS,
            })
          }
          lines.push(line)
        }
      }
    }
    return {
      sheet: meta.name,
      sheets: wb.sheets.length,
      rows: meta.rowCount,
      columns: meta.columnCount,
      formulas,
      ...(notEvaluated ? { not_evaluated: notEvaluated } : {}),
      csv: lines.join(''),
    }
  })
}

/** Grid text for one value; `format` is the cell's resolved number format. */
export function displayText(value: Scalar, format: string | undefined, date1904: boolean): string {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value === null) return ''
  const pattern = format || 'General'
  // 1904-system workbooks store calendar dates 1462 days lower; time-only and
  // elapsed patterns ([h]:mm) show the serial's magnitude and must not shift
  const serial = date1904 && isCalendarDatePattern(pattern) ? value + 1462 : value
  return numfmt.format(pattern, serial, { throws: false })
}

function isCalendarDatePattern(pattern: string): boolean {
  try {
    const type = (numfmt.getFormatInfo(pattern) as { type?: string }).type
    return type === 'date' || type === 'datetime'
  } catch {
    return false
  }
}

// same quoting as the app's csv-export.ts (RFC 4180: quote on comma, quote or newline)
function csvField(text: string): string {
  const normalized = text.replace(/\r\n|\r/g, '\n')
  return /[",\n]/.test(normalized) ? `"${normalized.replace(/"/g, '""')}"` : normalized
}
