// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Cell navigation (Name Box / Go To / formula / symbol) and data tools
 * (advanced filter, subtotal, consolidate, outline, format-as-table).
 * Extracted from App.tsx; the App component passes a DataToolsContext built
 * fresh per call so refs and state never go stale.
 */
import { CellValueType, type ICellData } from '@univerjs/core'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { ILayoutService } from '@univerjs/preset-sheets-core'
import { LEGACY_ENCODING_BY_LANG } from '@gladoffice/platform/text'
import { regionCsvFormats } from '@gladoffice/sheets-core/region-formats'

import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  outlineLevelRuns,
  SUBTOTAL_FUNCTION,
  subtotalFormula,
  subtotalGroups,
} from '@gladoffice/sheets-core/outline-subtotal'
import {
  appendSymbol,
  type AdvancedFilterColumn,
  type AdvancedFilterCriteria,
} from './dialog-models'
import {
  buildLabelMatrix,
  type ConsolidateLabel,
  buildPositionMatrix,
  parseConsolidateReference,
  targetOverlapsSource,
  type ConsolidateArea,
  type ConsolidateConfig,
  type OutputCell,
} from './consolidate'
import {
  isSheetRemoved,
  journalSize,
  recordStructuralOp,
  removeStructuralOp,
  type StructuralJournalOp,
} from './edit-journal'
import { beginUndoBatch, inOneStep } from './undo-batch'
import { tableAndDefinedNames } from './workbook-names'
import { resolveGoToRef, type GoToNameEntry } from './goto'
import { getLang, t } from './i18n/locale'
import { lazyGateFailure } from './plan-operations/gates'
import { regionCsvCell } from './region-typing'
import { inferContinuousRegion } from './table-actions'
import {
  a1RangeRef,
  a1RowRangeRef,
  advancedFilterColumnOptions,
  applyFilterCriteria,
  columnLetter,
  loadVisibleRange,
  sheetOutline,
  univerDefinedNames,
  revealCellBelowFreeze,
  pushVisualUndo,
  attachVisualUndoToLastStep,
  topUndoElement,
} from './univer-sync'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from './univer-state'
import type { StringKey } from './i18n/locale'
import { applyAiTableAdd } from './workbook-ops'

/** The App refs/state the data-tool actions need; built fresh per call. */
export interface DataToolsContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  setMessage: (message: string) => void
  setPendingEdits: (count: number, place: string) => void
  /// Opens the chrome's Advanced Filter dialog on these column choices.
  openAdvancedFilter: (columns: readonly AdvancedFilterColumn[]) => void
}

/// Matches the paste ceiling in spirit: one setValues command, journaled and
/// undoable; larger files should open as their own workbook instead.
const CSV_IMPORT_MAX_CELLS = 50_000

/// Data → From Text/CSV: reads a delimited file (encoding sniffed by the shared CSV pipeline;
/// the delimiter and decimal chosen in its dialog, else the delimiter rule and the Region) into
/// the active sheet at the selection.
export function handleImportCsv(ctx: DataToolsContext, choice: CsvChoice = {}): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain'
  input.onchange = () => {
    const file = input.files?.[0]
    if (!file) return
    if (file.size > 32 * 1024 * 1024) {
      ctx.setMessage(t('appCsvTooLarge'))
      return
    }
    // the CSV pipeline (and its zip writer) loads on first use
    void Promise.all([file.arrayBuffer(), import('@gladoffice/xlsx-gateway/glad/csv-import')])
      .then(([buffer, csv]) => {
        const text = csv.decodeCsvBuffer(new Uint8Array(buffer), LEGACY_ENCODING_BY_LANG[getLang()])
        // a .tsv names its delimiter, as File › Open takes it
        const tsv = /\.tsv$/i.test(file.name) ? '\t' : undefined
        importCsvText(ctx, text, csv, { ...choice, delimiter: choice.delimiter ?? tsv })
      })
      .catch(() => ctx.setMessage(t('appCsvTooLarge')))
  }
  input.click()
}

type CsvModule = typeof import('@gladoffice/xlsx-gateway/glad/csv-import')

/**
 * The file's cells, read by the Region (or the decimal chosen) as an opened CSV is
 * (spreadsheet.md, Region formats, CSV decimal separator); null past the import's cell limit.
 */
export function csvImportValues(
  text: string,
  { isNumericCell, parseCsv, parseCsvAuto }: CsvModule,
  date1904: boolean,
  { delimiter, decimal }: CsvChoice = {},
): ICellData[][] | null {
  const formats = regionCsvFormats(decimal)
  const rows =
    delimiter === undefined
      ? parseCsvAuto(text, formats?.decimal === ',').rows
      : parseCsv(text, delimiter)
  const columns = rows.reduce((width, row) => Math.max(width, row.length), 0)
  if (rows.length * columns > CSV_IMPORT_MAX_CELLS) return null
  return rows.map((row) =>
    Array.from({ length: columns }, (_, index) => {
      const cell = row[index] ?? ''
      return (
        regionCsvCell(cell, date1904, formats) ??
        (isNumericCell(cell.trim()) ? { v: Number(cell) } : { v: cell, t: CellValueType.STRING })
      )
    }),
  )
}

function importCsvText(
  ctx: DataToolsContext,
  text: string,
  csv: CsvModule,
  choice: CsvChoice,
): void {
  const runtime = ctx.univerRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!worksheet || !range) {
    ctx.setMessage(t('appSelectCellFirst'))
    return
  }
  const values = csvImportValues(
    text,
    csv,
    ctx.lazyWorkbookRef.current?.file.date1904 === true,
    choice,
  )
  if (!values) {
    ctx.setMessage(t('appCsvTooLarge'))
    return
  }
  const columns = values[0]?.length ?? 0
  if (columns === 0) {
    ctx.setMessage(t('appCsvEmpty'))
    return
  }
  const row = range.getRow()
  const column = range.getColumn()
  try {
    worksheet.getRange(row, column, values.length, columns).setValues(values)
  } catch (error: unknown) {
    ctx.setMessage(error instanceof Error ? error.message : t('appCsvImportFailed'))
    return
  }
  ctx.setMessage(
    t('appCsvImported', {
      rows: values.length,
      columns,
      cell: `${columnLetter(column)}${row + 1}`,
    }),
  )
}

export function activeCellLabel(ctx: DataToolsContext): string {
  const range = ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveRange()
  if (!range) return t('appActiveCellFallback')
  return `${columnLetter(range.getColumn())}${range.getRow() + 1}`
}

/// Name Box / Go To jump: resolves the typed reference (an A1 address or a
/// defined name) and selects it, switching sheets when the target lives on
/// another one. Returns null on success or a user-facing error message.
/// Univer's parser yields NaN rows instead of throwing on garbage, so
/// validity is decided by resolveGoToRef — the try/catch covers what
/// getRange itself rejects: unknown sheet names and out-of-bounds ranges.
export function goToReference(ctx: DataToolsContext, ref: string): string | null {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return t('appGoToNotReady')
  const trimmed = ref.trim()
  if (trimmed === '') return t('appGoToEmpty')
  const resolved = resolveGoToRef(trimmed, listDefinedNames(ctx))
  if (resolved === null) {
    return t('appGoToUnresolved', { ref: trimmed })
  }
  try {
    // A jump must not leave an editor open on the previous cell — later
    // keystrokes would land there. Commit it before moving.
    const editing = workbook as unknown as {
      isCellEditing?(): boolean
      endEditingAsync?(save: boolean): Promise<boolean>
    }
    if (editing.isCellEditing?.()) void editing.endEditingAsync?.(true)
    const range = worksheet.getRange(resolved)
    const target = workbook.getSheetBySheetId(range.getSheetId()) ?? worksheet
    workbook.setActiveRange(range)
    void revealCellBelowFreeze(target, range.getRow(), range.getColumn())
    // Hand keyboard focus back to the grid (Univer's hidden editor host, the
    // same handoff its own name box does); typing right after a jump then
    // lands in the target cell instead of being dropped on <body>.
    ctx.univerRef.current?.univer.__getInjector().get(ILayoutService).focus()
    // The single Scroll event a jump produces computes its viewport from a
    // stale getVisibleRange; load around the target explicitly.
    if (ctx.univerRef.current) {
      void loadVisibleRange(
        ctx.univerRef.current,
        ctx.lazyWorkbookRef as { current: LazyWorkbookState | null },
        target,
        ctx.setMessage,
        { row: range.getRow(), column: range.getColumn() },
      )
    }
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : ''
    if (detail.includes('out of bounds')) return t('appGoToOutOfBounds', { ref: trimmed })
    if (detail.includes('Range not found')) return t('appGoToSheetNotFound', { ref: trimmed })
    return detail === ''
      ? t('appGoToInvalidAddress', { ref: trimmed })
      : t('appGoToFailed', { ref: trimmed, detail })
  }
  return null
}

/// All defined names of the active workbook, feeding both the Go To
/// dialog's list and Name Box resolution.
export function listDefinedNames(ctx: DataToolsContext): GoToNameEntry[] {
  return univerDefinedNames(ctx.univerRef.current).map((defined) => ({
    name: defined.getName(),
    ref: defined.getFormulaOrRefString(),
  }))
}

export function handleApplyFormula(ctx: DataToolsContext, formula: string): string | null {
  const runtime = ctx.univerRef.current
  if (!runtime) return t('appWorkbookNotReady')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) return t('appSelectCellFirst')
  const trimmed = formula.trim()
  if (!trimmed.startsWith('=')) return t('appFormulaStartsEquals')
  // Count the parens outside literals only: a paren inside "..." or a quoted
  // sheet name is text, so counting it rejected valid formulas such as
  // =LEN("a)b"). Same blanking pass cf-formula-fold.ts uses before scanning.
  const bare = trimmed.replace(/"(?:[^"]|"")*"/g, '""').replace(/'(?:[^']|'')*'!?/g, '')
  const opens = (bare.match(/\(/g) ?? []).length
  const closes = (bare.match(/\)/g) ?? []).length
  if (opens !== closes) return t('appUnbalancedParens')
  try {
    worksheet.getRange(range.getRow(), range.getColumn(), 1, 1).setValue({ f: trimmed })
  } catch (error: unknown) {
    return error instanceof Error ? error.message : t('appSetFormulaFailed')
  }
  ctx.setMessage(t('appFormulaSet', { cell: activeCellLabel(ctx) }))
  return null
}

/// A label turned into a legal defined name, Excel-style: illegal characters
/// become underscores, and anything that could read as a cell reference gets
/// an underscore prefix.
function definedNameFromLabel(label: string): string | null {
  const cleaned = label.trim().replace(/[^\p{L}\p{N}_.]/gu, '_')
  if (!cleaned || /^\.+$/.test(cleaned)) return null
  const named = /^[\p{L}_]/u.test(cleaned) ? cleaned : `_${cleaned}`
  const cellLike = /^[A-Za-z]{1,3}\d+$/.test(named) || /^[Rr]\d*([Cc]\d*)?$/.test(named)
  return cellLike ? `_${named}` : named
}

/// Formulas → Create from Selection: one defined name per column (labels in
/// the selection's top row) or per row (labels in its left column). The
/// defined-name mutation listener journals each insert.
export function handleCreateNamesFromSelection(ctx: DataToolsContext, mode: 'top' | 'left'): void {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const selection = workbook?.getActiveRange()?.getRange()
  if (!runtime || !state || !workbook || !worksheet || !selection) {
    ctx.setMessage(t('appSelectCellFirst'))
    return
  }
  const { startRow, endRow, startColumn, endColumn } = selection
  if (mode === 'top' ? endRow <= startRow : endColumn <= startColumn) {
    ctx.setMessage(t('appCreateNamesNeedsData'))
    return
  }
  const sheetName = worksheet.getSheetName()
  // Names span the full selection like Excel (empty data rows included),
  // but labels past the data extent are blank and would be skipped one by
  // one — stop the label walk there so a whole-column selection doesn't
  // read a million empty cells. File cells stream into Univer lazily, so
  // getLastRow/getLastColumn alone can undercount; the file's used range is
  // the floor.
  const fileSheet = ctx.lazyWorkbookRef.current?.file.sheets.find(
    (sheet) => sheet.id === worksheet.getSheetId(),
  )
  const labelEndRow = Math.min(
    endRow,
    Math.max(worksheet.getLastRow(), (fileSheet?.rowCount ?? 0) - 1),
  )
  const labelEndColumn = Math.min(
    endColumn,
    Math.max(worksheet.getLastColumn(), (fileSheet?.columnCount ?? 0) - 1),
  )
  // Labels come from the formatted display text — a date header must name
  // like "Jan_2023", not its raw serial.
  const entries: { label: string; ref: string }[] = []
  if (mode === 'top') {
    for (let column = startColumn; column <= labelEndColumn; column += 1) {
      entries.push({
        label: worksheet.getRange(startRow, column, 1, 1).getDisplayValue() ?? '',
        ref: a1RangeRef(sheetName, column, startRow + 1, endRow),
      })
    }
  } else {
    for (let row = startRow; row <= labelEndRow; row += 1) {
      entries.push({
        label: worksheet.getRange(row, startColumn, 1, 1).getDisplayValue() ?? '',
        ref: a1RowRangeRef(sheetName, row, startColumn + 1, endColumn),
      })
    }
  }
  // insertDefinedName keys entries by internal id and accepts duplicates
  // without error; a second entry with the same name fails the next save.
  // Dedupe here — against existing names and within the batch, both
  // case-insensitive like Excel.
  const taken = new Set(tableAndDefinedNames(runtime, state).map((name) => name.toLowerCase()))
  let created = 0
  let skipped = 0
  for (const entry of entries) {
    const name = definedNameFromLabel(entry.label)
    if (!name || taken.has(name.toLowerCase())) {
      skipped += 1
      continue
    }
    try {
      workbook.insertDefinedName(name, entry.ref)
      taken.add(name.toLowerCase())
      created += 1
    } catch {
      // Reserved or otherwise rejected name — Excel prompts here; we skip.
      skipped += 1
    }
  }
  ctx.setMessage(
    skipped > 0
      ? t('appNamesCreatedSkipped', { count: created, skipped })
      : t('appNamesCreated', { count: created }),
  )
}

/// The Symbol dialog's click: appends the picked character to the active
/// range's top-left cell as text. setValue lands as a normal
/// set-range-values command, so it journals and undoes like typing.
export function handleInsertSymbol(ctx: DataToolsContext, char: string): void {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appSymbolNeedsCell'))
    return
  }
  const cell = worksheet.getRange(range.getRow(), range.getColumn(), 1, 1)
  try {
    cell.setValue(appendSymbol(cell.getValue(), char))
  } catch (error: unknown) {
    ctx.setMessage(error instanceof Error ? error.message : t('appSymbolInsertFailed'))
    return
  }
  ctx.setMessage(t('appSymbolInserted', { char, cell: activeCellLabel(ctx) }))
}

/// Samples the active filter range's header row and opens the Advanced
/// Filter dialog; without an auto-filter it explains instead of opening.
export function openAdvancedFilterDialog(ctx: DataToolsContext): void {
  const worksheet = ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const filter = worksheet?.getFilter()
  if (!worksheet || !filter) {
    ctx.setMessage(t('appAdvFilterNeedsFilter'))
    return
  }
  ctx.openAdvancedFilter(advancedFilterColumnOptions(worksheet, filter))
}

/// The Advanced Filter dialog's OK: lands through the same
/// applyFilterCriteria path as the AI op set_filter_criteria. A value is read as one typed in a
/// cell, but an equality with a text of the column is one: a code 1-2 is no date there.
export async function handleApplyAdvancedFilter(
  ctx: DataToolsContext,
  criteria: AdvancedFilterCriteria,
): Promise<string | null> {
  const worksheet = ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const filter = worksheet?.getFilter()
  if (!worksheet || !filter) return t('appAdvFilterGone')
  const { startRow, endRow, startColumn } = filter.getRange().getRange()
  const column = startColumn + criteria.colId
  const isText = (operator: string, text: string) => {
    if (operator !== 'equal' && operator !== 'notEqual') return false
    for (let row = startRow + 1; row <= endRow; row++)
      if (worksheet.getSheet().getCellRaw(row, column)?.v === text) return true
    return false
  }
  try {
    const { plainNumber } = await import('./text-to-columns')
    const date1904 = ctx.lazyWorkbookRef.current?.file?.date1904 === true
    const filters = criteria.filters.map(({ operator, val }) => ({
      operator,
      val: isText(operator, val) ? val : plainNumber(val, date1904),
    }))
    applyFilterCriteria(worksheet, columnLabel(column), {
      customs: { and: criteria.and, filters },
    })
  } catch (error: unknown) {
    return error instanceof Error ? error.message : t('appAdvFilterFailed')
  }
  ctx.setMessage(t('appAdvFilterApplied'))
  return null
}

export function handleCreateSubtotal(
  ctx: DataToolsContext,
  config: {
    groupCol: number
    valueCol: number
    agg: 'sum' | 'count' | 'average'
  },
): string | null {
  const runtime = ctx.univerRef.current
  if (!runtime) return t('appWorkbookNotReady')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) return t('appSelectSourceRangeFirst')
  // a refused insert does not stop the total rows, which would go over the data
  const state = ctx.lazyWorkbookRef.current
  const refusal =
    state &&
    lazyGateFailure(state, {
      op: 'subtotal',
      sheetId: worksheet.getSheetId(),
      range: range.getA1Notation(),
      groupBy: columnLabel(config.groupCol),
      columns: [columnLabel(config.valueCol)],
      function: config.agg,
    })
  if (refusal) return refusal.messageKey ? t(refusal.messageKey) : refusal.reason
  const result = insertSubtotals(
    runtime,
    worksheet,
    {
      startRow: range.getRow(),
      endRow: range.getRow() + range.getHeight() - 1,
      startColumn: range.getColumn(),
      endColumn: range.getColumn() + range.getWidth() - 1,
    },
    { groupCol: config.groupCol, valueCols: [config.valueCol], agg: config.agg },
  )
  if (!result.ok) return result.error ?? t(result.message)
  ctx.setMessage(t('appSubtotalsInserted', { count: result.groups }))
  return null
}

/**
 * Data › Subtotal on `bounds` (first row = headers), shared by the dialog and the AI
 * op: at each change of the group column's value a row is inserted below the group with
 * "<label> Total" and a SUBTOTAL formula per value column, then a Grand Total row at the
 * end; one undo step. Columns are 0-based sheet columns.
 */
export function insertSubtotals(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  bounds: { startRow: number; endRow: number; startColumn: number; endColumn: number },
  config: {
    groupCol: number
    valueCols: readonly number[]
    agg: 'sum' | 'count' | 'average'
  },
): { ok: true; groups: number } | { ok: false; message: StringKey; error?: string } {
  const values = worksheet
    .getRange(
      bounds.startRow,
      bounds.startColumn,
      bounds.endRow - bounds.startRow + 1,
      bounds.endColumn - bounds.startColumn + 1,
    )
    .getValues()
  if (values.length < 2) return { ok: false, message: 'appSelectRangeWithHeader' }
  const startRow = bounds.startRow
  const startColumn = bounds.startColumn
  const groupOffset = config.groupCol - startColumn
  if (config.valueCols.includes(config.groupCol))
    return { ok: false, message: 'appSubtotalSameColumns' }
  const body = values.slice(1)
  if (body.length === 0) return { ok: false, message: 'appRangeNoDataRows' }
  const fn = SUBTOTAL_FUNCTION[config.agg]
  const groups = subtotalGroups(body.map((row) => row[groupOffset])).map((group) => ({
    label: group.label,
    startAbs: startRow + 1 + group.start,
    endAbs: startRow + 1 + group.end,
  }))
  if (groups.length > 200) return { ok: false, message: 'appSubtotalTooManyGroups' }
  const writeTotalRow = (row: number, label: string, from: number, to: number): void => {
    const labelCell = worksheet.getRange(row, config.groupCol, 1, 1)
    labelCell.setValue({ v: label, s: { bl: 1 } })
    for (const valueCol of config.valueCols) {
      const valueColumn = columnLetter(valueCol)
      const valueCell = worksheet.getRange(row, valueCol, 1, 1)
      // Keep the formula and its formatting in one replayable mutation. A
      // later style-only mutation loses its original command trigger on Redo
      // and Univer's formula interceptor treats it as a cleared formula.
      valueCell.setValue({
        f: subtotalFormula(fn, valueColumn, from, to),
        s: { bl: 1 },
      })
    }
  }
  const undoBatch = beginUndoBatch(runtime, { userAction: true })
  try {
    // Bottom-up so earlier group indices stay valid across the inserts.
    for (const group of [...groups].reverse()) {
      worksheet.insertRowsBefore(group.endAbs + 1, 1)
      writeTotalRow(group.endAbs + 1, `${group.label} Total`, group.startAbs, group.endAbs)
    }
    const lastRowAbs = startRow + body.length + groups.length
    worksheet.insertRowsBefore(lastRowAbs + 1, 1)
    // SUBTOTAL skips the nested per-group subtotal rows inside the span.
    writeTotalRow(lastRowAbs + 1, 'Grand Total', startRow + 1, lastRowAbs)
  } catch (error: unknown) {
    return {
      ok: false,
      message: 'appSubtotalInsertFailed',
      ...(error instanceof Error ? { error: error.message } : {}),
    }
  } finally {
    undoBatch.settle()
  }
  return { ok: true, groups: groups.length }
}

export function consolidateDefaultReference(ctx: DataToolsContext): string {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!worksheet || !range || (range.getHeight() === 1 && range.getWidth() === 1)) return ''
  const name = worksheet.getSheetName()
  const prefix = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`
  return `${prefix}!${range.getA1Notation()}`
}

export function handleCreateConsolidate(
  ctx: DataToolsContext,
  config: ConsolidateConfig,
): string | null {
  const runtime = ctx.univerRef.current
  if (!runtime) return t('appWorkbookNotReady')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const active = workbook?.getActiveRange()
  if (!workbook || !worksheet || !active) return t('appSelectTargetCellFirst')
  const activeSheetName = worksheet.getSheetName()
  const sheets = workbook.getSheets()
  const areas: ConsolidateArea[] = []
  const sources: UniverWorksheet[] = []
  for (const reference of config.references) {
    const parsed = parseConsolidateReference(reference)
    if (!parsed) return t('appConsolidateBadRef', { ref: reference })
    const name = parsed.sheetName ?? activeSheetName
    const source = sheets.find((sheet) => sheet.getSheetName().toLowerCase() === name.toLowerCase())
    if (!source) return t('appNoSheetNamed', { name })
    sources.push(source)
    areas.push({
      sheetName: source.getSheetName(),
      startRow: parsed.range.startRow,
      startColumn: parsed.range.startColumn,
      rows: parsed.range.endRow - parsed.range.startRow + 1,
      columns: parsed.range.endColumn - parsed.range.startColumn + 1,
    })
  }
  const target = { row: active.getRow(), column: active.getColumn() }
  let matrix: OutputCell[][]
  if (config.leftLabels) {
    const areaLabels = areas.map((area, index) =>
      (
        sources[index]?.getRange(area.startRow, area.startColumn, area.rows, 1).getValues() ?? []
      ).map((row) => row?.[0] as ConsolidateLabel),
    )
    const built = buildLabelMatrix(config.fn, areas, areaLabels, target)
    if (typeof built === 'string') return built
    matrix = built
  } else {
    matrix = buildPositionMatrix(config.fn, areas)
  }
  const columns = matrix[0]?.length ?? 0
  if (matrix.length === 0 || columns === 0) return t('appConsolidateEmptySources')
  if (
    targetOverlapsSource(areas, activeSheetName, {
      ...target,
      rows: matrix.length,
      columns,
    })
  ) {
    return t('appConsolidateOverlap')
  }
  try {
    worksheet
      .getRange(target.row, target.column, matrix.length, columns)
      .setValues(
        matrix.map((line) =>
          line.map((cell) =>
            cell.f !== undefined
              ? { f: cell.f }
              : { v: cell.v ?? null, ...(cell.t !== undefined ? { t: cell.t } : {}) },
          ),
        ),
      )
  } catch (error: unknown) {
    return error instanceof Error ? error.message : t('appConsolidateWriteFailed')
  }
  ctx.setMessage(
    t('appConsolidateDone', {
      count: areas.length,
      cell: `${columnLetter(target.column)}${target.row + 1}`,
      rows: matrix.length,
      columns,
    }),
  )
  return null
}

/// Outline groups: level edits journal directly (Univer has no outline
/// model, so there is no command to undo); Hide/Show Detail rides the
/// normal hidden-rows pipeline plus a collapsed flag on the summary line.
type OutlineAction = 'group' | 'ungroup' | 'hide-detail' | 'show-detail'

export function handleOutline(
  ctx: DataToolsContext,
  action: OutlineAction,
  axis: 'rows' | 'cols',
): void {
  const runtime = ctx.univerRef.current
  if (!runtime) return
  const state = ctx.lazyWorkbookRef.current
  if (!state) {
    ctx.setMessage(t('appOutlineNeedsFile'))
    return
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appOutlineSelectFirst'))
    return
  }
  if (isSheetRemoved(state.editJournal, worksheet.getSheetId())) return
  const start = axis === 'rows' ? range.getRow() : range.getColumn()
  const end = axis === 'rows' ? start + range.getHeight() - 1 : start + range.getWidth() - 1
  const result = applyOutline(runtime, state, worksheet, { start, end }, action, axis)
  ctx.setPendingEdits(journalSize(state.editJournal), `${worksheet.getSheetId()} outline`)
  ctx.setMessage(t(result.message))
}

/**
 * Data › Outline on one sheet's rows or columns `span` (0-based, inclusive), shared by
 * the ribbon and the AI op: Group/Ungroup shift the outline level of each run of equal
 * levels by ±1 (0-7); Hide/Show Detail hide or show the span and mark the summary
 * row/column after it collapsed. Records the outline in the edit journal with one undo
 * step. `changed` is false when there was nothing to do.
 */
export function applyOutline(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  worksheet: UniverWorksheet,
  span: { start: number; end: number },
  action: OutlineAction,
  axis: 'rows' | 'cols',
): { changed: boolean; message: StringKey } {
  const { start, end } = span
  const sheetId = worksheet.getSheetId()
  const outline = sheetOutline(state, sheetId)
  const entries = axis === 'rows' ? outline.rows : outline.cols
  const kind = axis === 'rows' ? ('set-rows-outline' as const) : ('set-cols-outline' as const)
  const before = new Map<number, { level: number; collapsed: boolean } | undefined>()
  const recorded: StructuralJournalOp[] = []
  const record = (op: StructuralJournalOp): void => {
    recorded.push(op)
    recordStructuralOp(state.editJournal, sheetId, op)
  }
  const remember = (index: number): void => {
    if (!before.has(index)) before.set(index, entries.get(index))
  }
  const attachUndo = (previous?: unknown): void => {
    const after = new Map([...before.keys()].map((index) => [index, entries.get(index)]))
    const restore = (snapshot: typeof before): void => {
      for (const [index, value] of snapshot) {
        if (value) entries.set(index, value)
        else entries.delete(index)
      }
    }
    const step = {
      undo: () => {
        for (const op of recorded) removeStructuralOp(state.editJournal, sheetId, op)
        restore(before)
      },
      redo: () => {
        for (const op of recorded) recordStructuralOp(state.editJournal, sheetId, op)
        restore(after)
      },
    }
    if (previous === undefined) pushVisualUndo(runtime, step)
    else attachVisualUndoToLastStep(runtime, step, previous)
  }

  if (action === 'hide-detail' || action === 'show-detail') {
    // The span is the group's detail; the summary row/column is the next one
    // after it (Excel's summaryBelow/summaryRight default).
    const count = end - start + 1
    const previous = topUndoElement(runtime)
    if (action === 'hide-detail') {
      if (axis === 'rows') worksheet.hideRows(start, count)
      else worksheet.hideColumns(start, count)
    } else if (axis === 'rows') {
      worksheet.showRows(start, count)
    } else {
      worksheet.showColumns(start, count)
    }
    const summary = end + 1
    remember(summary)
    const collapsed = action === 'hide-detail'
    const summaryLevel = entries.get(summary)?.level ?? 0
    entries.set(summary, { level: summaryLevel, collapsed })
    record({
      kind,
      start: summary,
      end: summary,
      level: summaryLevel,
      collapsed,
    })
    attachUndo(previous)
    return { changed: true, message: collapsed ? 'appDetailHidden' : 'appDetailShown' }
  }

  // Group/Ungroup shifts each contiguous run of equal levels by ±1
  // (levels clamp to 0-7). Runs already at the boundary are skipped.
  const ops = outlineLevelRuns((index) => entries.get(index)?.level ?? 0, start, end, action)
  if (ops.length === 0) {
    return {
      changed: false,
      message: action === 'group' ? 'appOutlineMaxLevel' : 'appNothingToUngroup',
    }
  }
  for (const op of ops) {
    for (let index = op.start; index <= op.end; index += 1) {
      remember(index)
      entries.set(index, {
        level: op.level,
        collapsed: entries.get(index)?.collapsed ?? false,
      })
    }
    record({
      kind,
      start: op.start,
      end: op.end,
      level: op.level,
    })
  }
  attachUndo()
  return {
    changed: true,
    message:
      action === 'group'
        ? axis === 'rows'
          ? 'appRowsGrouped'
          : 'appColsGrouped'
        : axis === 'rows'
          ? 'appRowsUngrouped'
          : 'appColsUngrouped',
  }
}

/// Home → Format as Table: the manual entry over the same engine as the
/// AI add_table op (Univer table rendering + journal + native table part).
export function handleFormatAsTable(ctx: DataToolsContext, style: string): void {
  const runtime = ctx.univerRef.current
  if (!runtime) return
  const state = ctx.lazyWorkbookRef.current
  if (!state) {
    ctx.setMessage(t('appTablesNeedFile'))
    return
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appTableSelectRange'))
    return
  }
  const sheetId = worksheet.getSheetId()
  if (isSheetRemoved(state.editJournal, sheetId)) return
  let startRow = range.getRow()
  let startColumn = range.getColumn()
  let endRow = startRow + range.getHeight() - 1
  let endColumn = startColumn + range.getWidth() - 1
  // fixes #298: single-cell selection → infer continuous region (Excel CurrentRegion)
  if (range.getHeight() === 1 && range.getWidth() === 1) {
    const inferred = inferContinuousRegion(worksheet, startRow, startColumn)
    if (inferred) {
      startRow = inferred.startRow
      startColumn = inferred.startColumn
      endRow = inferred.endRow
      endColumn = inferred.endColumn
    }
  }
  try {
    inOneStep(runtime, state, () =>
      applyAiTableAdd(runtime, state, {
        op: 'add_table',
        sheetId,
        range: `${columnLabel(startColumn)}${startRow + 1}:${columnLabel(endColumn)}${endRow + 1}`,
        style,
        bandedRows: true,
      }),
    )
    ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} a new table`)
    ctx.setMessage(t('appTableCreated'))
  } catch (error: unknown) {
    ctx.setMessage(error instanceof Error ? error.message : t('appTableCreateFailed'))
  }
}
