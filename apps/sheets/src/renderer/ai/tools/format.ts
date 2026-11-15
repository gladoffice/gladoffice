// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Tool results, argument parsing, the workbook context and the cell and plan formatters (ai/tools.ts). */
import { type RangeBounds, columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type {
  CellFormatState,
  CellScalar,
  ChangePlan,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { ActiveSheetInfo, SheetRef, SheetsSkillDeps } from './types'

export interface ToolExecution {
  output: string
  isError?: boolean
  /** true when propose_operations auto-applied a batch of changes */
  mutated: boolean
  summary: string
}

export const fail = (summary: string, output: string): ToolExecution => ({
  output,
  isError: true,
  mutated: false,
  summary,
})

/** Optional sheetId input shared by the read tools: validated against the
 * workbook's sheet list so a bad id fails with a clear message instead of
 * silently reading empty cells. */
export function parseReadSheetId(
  input: Record<string, unknown>,
  info: ActiveSheetInfo,
  summary: string,
): { sheetId: string | undefined } | { fail: ToolExecution } {
  const raw = input.sheetId
  if (raw === undefined || raw === null) return { sheetId: undefined }
  if (typeof raw !== 'string' || !raw.trim()) {
    return { fail: fail(summary, 'sheetId must be a non-empty string when given') }
  }
  const sheetId = raw.trim()
  if (!info.sheets.some((sheet) => sheet.id === sheetId)) {
    return {
      fail: fail(summary, `Unknown sheet: ${sheetId} (use an id from get_workbook_context)`),
    }
  }
  return { sheetId }
}

/** Clamp a range to the sheet's data extent before a streaming ensure; null
 * when the range lies entirely outside it (nothing to stream — cells there
 * are empty by definition). Sheets without a known extent pass through. */
export function clampToExtent(
  bounds: RangeBounds,
  sheet: SheetRef | undefined,
): RangeBounds | null {
  if (sheet?.rows === undefined || sheet.columns === undefined) return bounds
  const endRow = Math.min(bounds.endRow, sheet.rows - 1)
  const endColumn = Math.min(bounds.endColumn, sheet.columns - 1)
  if (endRow < bounds.startRow || endColumn < bounds.startColumn) return null
  return { startRow: bounds.startRow, startColumn: bounds.startColumn, endRow, endColumn }
}

export const RANGE_NOT_LOADED =
  'The requested cells could not be fully loaded; retry after workbook indexing completes.'

/** Shared input validation for the two formula-audit tools. */
export function parseAuditAddress(
  input: Record<string, unknown>,
  summary: string,
): { address: string; sheetId: string | undefined } | { fail: ToolExecution } {
  const raw = input.address
  if (typeof raw !== 'string' || !raw.trim()) {
    return { fail: fail(summary, 'address must be a non-empty string') }
  }
  const address = raw.trim().toUpperCase().replace(/\$/g, '')
  if (!/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(address)) {
    return {
      fail: fail(summary, `Cannot parse cell address: ${raw} (expected a single cell like "C10")`),
    }
  }
  const sheetIdRaw = input.sheetId
  return {
    address,
    sheetId: typeof sheetIdRaw === 'string' && sheetIdRaw.trim() ? sheetIdRaw.trim() : undefined,
  }
}

export function buildWorkbookContext(deps: SheetsSkillDeps): string {
  const info = deps.getActiveSheetInfo()
  if (info.mode === 'none') return 'No workbook is currently open.'
  const dims = (sheet: SheetRef): string => {
    if (sheet.rows === undefined || sheet.columns === undefined) return ''
    if (sheet.rows === 0 || sheet.columns === 0) return ', no data (empty sheet)'
    return `, data extent about ${sheet.rows} rows × ${sheet.columns} columns`
  }
  const active = info.sheets.find((sheet) => sheet.id === info.sheetId)
  const lines = [
    `Active sheet: ${info.sheetName} (id=${info.sheetId}${active ? dims(active) : ''})`,
    info.mode === 'demo'
      ? `Mode: demo workbook, current revision=${info.revision}`
      : info.streaming
        ? 'Mode: imported file in LARGE-FILE STREAMING MODE — the file is too big for a full load, so the grid ' +
          'materializes the viewed region on demand. Consequences: (1) formulas you write stay live — their ' +
          'referenced file cells are loaded into the engine automatically — but only within a session budget of ' +
          '~50,000 referenced cells; batches beyond it are rejected: compute with aggregate_range and write static ' +
          'values instead; (2) to extract/split rows, use copy_range with filterColumn/filterValues (copies matching ' +
          'rows as static values, reading the real file data) into a sheet created with add_sheet rows/columns sized ' +
          'to the expected data (aggregate_range gives per-value counts) — never FILTER-formula spills; ' +
          '(3) add_pivot, refresh_pivot, duplicate_sheet, and filter edits are unavailable on the ' +
          "file's sheets; sort_range works, but ranges of 2000 cells or fewer must be read_range'd (loaded) first. " +
          'Sheets added this session are fully live and exempt from all of this.'
        : 'Mode: imported real xlsx file (some regions may still be streaming in)',
  ]
  if (active?.rows && active.columns) {
    lines.push(
      `Active sheet data area: A1:${columnLabel(active.columns - 1)}${active.rows}` +
        ' (answer data-size questions directly from this — do not tally block by block with read_range)',
    )
  }
  if (info.sheets.length > 1) {
    lines.push(
      `All sheets: ${info.sheets.map((sheet) => `${sheet.name} (id=${sheet.id}${dims(sheet)})`).join(', ')}`,
    )
  }
  const oversized = info.sheets.filter((sheet) => sheet.readOnlyOversized)
  if (oversized.length > 0) {
    lines.push(
      `READ-ONLY sheets: ${oversized.map((sheet) => sheet.name).join(', ')} — the worksheet XML is above ` +
        'the save-patch limit, so edits there can never be saved and every mutating op on them is rejected. ' +
        'Read them freely (read_range/aggregate_range/copy_range source) and write results to other sheets.',
    )
  }
  if (info.selection) {
    const named = info.selectionColumns ?? []
    // The range alone leaves the model to re-derive which column the user meant
    // from the header row; name it here so "this column" resolves by meaning.
    const columns = named.length
      ? ` (the whole ${named.map((name) => `"${name}"`).join(', ')} column${named.length > 1 ? 's' : ''})`
      : ''
    lines.push(
      info.selectionFrozen
        ? `User selection: ${info.selection}${columns} — captured when the user sent this message, so it is ` +
            'what "this column / these rows / the selected part" refers to. It stays fixed for the ' +
            'whole run even if the user clicks elsewhere while you work.'
        : `Current selection: ${info.selection}${columns}`,
    )
  }
  if (info.loadedRange) {
    lines.push(`Currently loaded viewport: ${info.loadedRange} (not the worksheet data extent)`)
  }
  if (info.merges && info.merges.length > 0) {
    lines.push(`Merged ranges on the active sheet: ${info.merges.slice(0, 50).join(', ')}`)
  }
  if (info.charts && info.charts.length > 0) {
    lines.push(
      'Charts in the workbook (use the path below with edit_chart to edit an existing chart; use add_chart to create one):',
    )
    for (const chart of info.charts) {
      lines.push(
        `- ${chart.path} | title: ${chart.title || '(none)'} | type: ${chart.types} | sheetId: ${chart.sheetId}`,
      )
    }
  }
  if (info.knownAddresses.length > 0) {
    lines.push(
      `Known non-empty cells (may be incomplete): ${info.knownAddresses.slice(0, 200).join(', ')}`,
    )
  } else {
    lines.push(
      'No known non-empty cell information yet; read on demand with read_range/read_cells.',
    )
  }
  return lines.join('\n')
}

export function describeFormatState(format: CellFormatState): string {
  const parts: string[] = []
  if (format.bold) parts.push('bold')
  if (format.italic) parts.push('italic')
  if (format.underline) parts.push('underline')
  if (format.strikethrough) parts.push('strikethrough')
  if (format.fontFamily) parts.push(`font ${format.fontFamily}`)
  if (format.fontSize) parts.push(`size ${format.fontSize}`)
  if (format.fontColor) parts.push(`font color ${format.fontColor}`)
  if (format.fillColor) parts.push(`fill ${format.fillColor}`)
  if (format.numberFormat) parts.push(`number format ${format.numberFormat}`)
  if (format.horizontalAlign) parts.push(`align ${format.horizontalAlign}`)
  if (format.verticalAlign) parts.push(`valign ${format.verticalAlign}`)
  if (format.wrapText) parts.push('wrap')
  if (format.border) {
    parts.push(
      `border ${format.border.type}${format.border.color ? ` ${format.border.color}` : ''}`,
    )
  }
  return parts.join(', ') || '(none)'
}

// Cell text is emitted into tab/newline-delimited tool output (read_range grid,
// read_cells lists, plan summaries), where raw control characters would tear the
// line/column structure apart and scramble the model's view of the grid. Escape
// them — and backslash itself, so the encoding stays unambiguous. Univer streams
// in-cell paragraph breaks as \r (the file model uses \n; see edit-journal's
// dataStream conversion), so CR/CRLF are normalized to \n first: the model sees
// a single line-break representation, and echoing the same `\n` escape inside
// JSON string values of write operations round-trips into real line breaks.
export function escapeCellText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\t/g, '\\t')
    .replace(/\r\n?/g, '\n')
    .replace(/\n/g, '\\n')
}

// Text that parses as a number: SUM/SUMIF skip it, so the model must tell it from a
// real number (docs/spec/sheets-agent.md: a number stored as text reads `'210`).
const NUMBER_TEXT = /^\s*[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?%?\s*$/
const isNumberText = (value: CellScalar | undefined): boolean =>
  typeof value === 'string' && /\d/.test(value) && NUMBER_TEXT.test(value)

export function formatCellScalar(cell: {
  value: CellScalar
  formula?: string | undefined
  rawValue?: CellScalar | undefined
}): string {
  // Formula cells prefer the value (the AI reasons from computed values, with
  // the formula as provenance); when the value isn't computed yet, give only the
  // formula
  if (cell.formula) {
    return cell.value === null || cell.value === undefined
      ? escapeCellText(cell.formula)
      : `${escapeCellText(String(cell.value))} (${escapeCellText(cell.formula)})`
  }
  if (cell.value === null) return '(empty)'
  const text = escapeCellText(String(cell.value))
  // Streamed workbooks read the display text as value and the model value as rawValue
  return isNumberText(cell.rawValue !== undefined ? cell.rawValue : cell.value) ? `'${text}` : text
}

export function formatPlanSummary(plan: ChangePlan): string {
  const parts: string[] = []
  if (plan.structuralChanges.length > 0) {
    parts.push(plan.structuralChanges.map((change) => change.label).join('; '))
  }
  if (plan.formatChanges.length > 0) {
    parts.push(plan.formatChanges.map((change) => change.label).join('; '))
  }
  if (plan.cellChanges.length > 0) {
    const shown = plan.cellChanges.slice(0, 20)
    const rest = plan.cellChanges.length - shown.length
    parts.push(
      shown
        .map((c) => `${c.address}: ${formatCellScalar(c.before)} → ${formatCellScalar(c.after)}`)
        .join('; ') + (rest > 0 ? `; …${rest} more cells` : ''),
    )
  }
  if (plan.sheetRenames.length > 0) {
    parts.push(plan.sheetRenames.map((r) => `sheet ${r.before} → ${r.after}`).join('; '))
  }
  return parts.join(' | ') || '(no changes)'
}
