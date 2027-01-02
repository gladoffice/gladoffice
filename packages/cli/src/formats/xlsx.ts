// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { XlsxEngineClient } from './xlsx-engine'
import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import type { FileDvRule } from '@gladoffice/sheets-core/data-validation'
import { CliError, EXIT } from '../result'
import { sheetNotFoundHints } from '../suggest'
import type { Bounds, EngineValueCounts } from './xlsx-formulas'
import type { DrawingAnchor } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'
export { readSheet } from './xlsx-read'
export { filePicture, fileVisuals, type FileVisual, sheetToCsv } from './xlsx-csv'
export {
  FORMAT_ONLY_STYLE,
  isoDateSerial,
  typedTable,
  blankWorkbook,
  csvTable,
  cellEditsFromTable,
  cellEditsFromInputs,
  writeWorkbook,
} from './xlsx-write'
export type { CellInput, TableInput } from './xlsx-write'
export { RECALC_CELL_CAP, recalcBands, computedValues, additionPlan } from './xlsx-formulas'

export type Scalar = string | number | boolean | null

export interface CellArea {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

/** The subset of the sidecar's workbook file model (apps/sheets desktop-api) the CLI reads. */
export interface OpenedWorkbook {
  sessionId: string
  sheets: {
    id: string
    name: string
    rowCount: number
    lastRow?: number
    hiddenRowRuns?: { startRow: number; endRow: number }[]
    columnCount: number
    columnWidths?: {
      startColumn: number
      endColumn: number
      width?: number
      hidden: boolean
      styleIndex?: number
    }[]
    freeze?: { frozenRows: number; frozenColumns: number } | null
    hidden?: boolean
    /** a chart sheet: no cells */
    chartSheet?: boolean
    /** column A at the right */
    rightToLeft?: boolean
    tables?: {
      range: CellArea
      name?: string
      headerRowCount: number
      totalsRowCount?: number
      columns?: string[]
      /** the table's filter as the file writes it; none: its buttons are off */
      autoFilterXml?: string
      /** the filter has criteria */
      filterActive?: boolean
    }[]
    comments?: { row: number; column: number }[]
    /** the pictures that are the content of a cell */
    cellImages?: { id: string; row: number; column: number }[]
    pivotTables?: { path: string; outputRef: string }[]
  }[]
  activeTab: number
  definedNames?: { name: string; formula: string; sheetIndex?: number }[]
  styles?: CellStyle[]
  /** the formats conditional format rules apply, by dxfIndex */
  dxfStyles?: CellStyle[]
  /** #RRGGBB in theme index order [lt1, dk1, lt2, dk2, accent1-6, hlink, folHlink] */
  themeColors?: string[]
  visuals?: {
    id: string
    sheetId: string
    kind: string
    /** the chart part (xl/charts/chartN.xml) of a chart that came with the file */
    chartPath?: string
    /** where the visual's anchor sits in the file: the drawing part and its index there */
    drawingPath?: string
    drawingIndex?: number
    anchor: DrawingAnchor
    text?: string
    /** '': marked as decorative */
    altText?: string
    chart?: ChartVisualState
  }[]
  date1904?: boolean
}

export interface CellStyle {
  fontFamily?: string
  fontSize?: number
  bold: boolean
  italic: boolean
  underline: boolean
  strikethrough: boolean
  wrapText: boolean
  fontColor?: string
  fillColor?: string
  horizontalAlignment?: string
  verticalAlignment?: string
  numberFormat?: string
}

export interface RangeResult {
  cells: { row: number; column: number; value?: Scalar; formula?: string; styleIndex?: number }[]
  rows?: { row: number; styleIndex?: number; height?: number; hidden?: boolean }[]
  merges?: CellArea[]
  hyperlinks?: unknown[]
  conditionalRules?: {
    ranges: CellArea[]
    ruleType: string
    operator?: string
    formulas: string[]
    text?: string
    dxfIndex?: number
    dxf?: CellStyle
    colors: string[]
    iconSetName?: string
  }[]
  autoFilter?: CellArea | null
  dataValidations?: FileDvRule[]
  /** the sidecar indexes worksheets in the background and answers with what is ready so far */
  indexingComplete?: boolean
  indexedThroughRow?: number | null
}

export const INDEXING_DEADLINE_MS = 120_000

/**
 * read_range answers after at most 750ms of indexing and expects the caller
 * to poll (the app's merge-workbooks loop); a band read once could come back
 * with rows still missing and no error.
 */
export async function readRangeIndexed(
  client: XlsxEngineClient,
  sessionId: string,
  sheetId: string,
  range: Bounds,
  /** sheet-wide features (filter, rules, links) arrive only with the finished index */
  complete = false,
): Promise<RangeResult> {
  const deadline = Date.now() + INDEXING_DEADLINE_MS
  for (;;) {
    const r = (await client.readRange({ sessionId, sheetId, range })) as RangeResult
    if (
      r.indexingComplete ||
      r.indexedThroughRow === undefined ||
      (!complete && r.indexedThroughRow !== null && r.indexedThroughRow >= range.endRow)
    ) {
      return r
    }
    if (Date.now() > deadline) {
      throw new CliError(EXIT.conversion, 'the workbook did not finish indexing in time', {
        indexed_through_row: r.indexedThroughRow,
        wanted_through_row: range.endRow,
      })
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
}

export type SheetMeta = OpenedWorkbook['sheets'][number]

export function hiddenRowsInRange(
  meta: SheetMeta,
  result: RangeResult,
  first: number,
  last: number,
) {
  const hidden = new Set<number>()
  for (const { row, hidden: isHidden } of result.rows ?? [])
    if (isHidden && row >= first && row <= last) hidden.add(row)
  // zeroHeight runs can reach the last Excel row even for a short read.
  for (const { startRow, endRow } of meta.hiddenRowRuns ?? []) {
    if (startRow > last) break
    for (let row = Math.max(startRow, first); row <= Math.min(endRow, last); row++) hidden.add(row)
  }
  return hidden
}

export function pickSheet(wb: OpenedWorkbook, name: string | undefined): SheetMeta {
  const meta = name
    ? wb.sheets.find((s) => s.name === name)
    : (wb.sheets[wb.activeTab] ?? wb.sheets[0])
  if (!meta) {
    throw new CliError(
      EXIT.usage,
      `sheet not found: ${name}`,
      { sheets: wb.sheets.map((s) => s.name) },
      sheetNotFoundHints(
        name ?? '',
        wb.sheets.map((s) => s.name),
      ),
    )
  }
  return meta
}

export interface RecalcResult {
  cells: {
    sheet: string
    row: number
    column: number
    formatted: string
    number?: number
    /** TRUE or FALSE as a logical value, apart from text that spells one */
    boolean?: boolean
    isError?: boolean
    isFormula?: boolean
  }[]
}

/** One engine instance per call (see xlsx-engine.ts); the CLI has no session to keep alive. */
export async function withSidecar<T>(fn: (client: XlsxEngineClient) => Promise<T>): Promise<T> {
  const client = new XlsxEngineClient()
  try {
    return await fn(client)
  } finally {
    client.stop()
  }
}

export async function withOpenWorkbook<T>(
  path: string,
  fn: (client: XlsxEngineClient, wb: OpenedWorkbook) => Promise<T>,
  /** a .csv's delimiter and decimal, pinned (`sheet read --delimiter --decimal`) */
  csv?: CsvChoice,
): Promise<T> {
  return withSidecar(async (client) => {
    // builtin formats 14 and 22 in the region's short date (convert --region)
    const { locale, shortDate } = regionFormats()
    const wb = (await client.open(
      path,
      'en',
      locale === 'en-US' ? undefined : shortDate,
      csv,
    )) as OpenedWorkbook
    try {
      return await fn(client, wb)
    } finally {
      await client.close(wb.sessionId)
    }
  })
}

export interface SheetSummary {
  name: string
  rows: number
  columns: number
  /** given only for a hidden sheet */
  hidden?: true
}

export const sheetList = (wb: OpenedWorkbook): SheetSummary[] =>
  wb.sheets.map((s) => ({
    name: s.name,
    rows: s.rowCount,
    columns: s.columnCount,
    ...(s.hidden ? { hidden: true } : {}),
  }))

interface WorkbookSummary {
  sheets: SheetSummary[]
  definedNames: number
  activeSheet: string | null
}

export async function workbookSummary(path: string): Promise<WorkbookSummary> {
  return withOpenWorkbook(path, async (_client, wb) => ({
    sheets: sheetList(wb),
    definedNames: wb.definedNames?.length ?? 0,
    activeSheet: wb.sheets[wb.activeTab]?.name ?? null,
  }))
}

/**
 * Legacy spreadsheet formats (xls, xlsb, ods) → xlsx with values and formulas. The values
 * are the source's, not Excel's, so the xlsx has the engine's instead and recalculates on open
 * (docs/spec/editors/spreadsheet.md, Conversions); written once.
 */
export async function convertLegacyWorkbook(
  path: string,
  targetPath: string,
): Promise<{ sheets: number } & Partial<EngineValueCounts>> {
  const { sheets, bytes } = await withSidecar((client) =>
    client.convertWorkbook({ path, targetPath }),
  )
  const { withoutFormulaValues } = await import('./xlsx-save-operations')
  // through the open-file guard like every other write (Codex review 12)
  const { writeChecked } = await import('../fs')
  const { fillNewWorkbook } = await import('./xlsx-formulas')
  const filled = await fillNewWorkbook(await withoutFormulaValues(Buffer.from(bytes)))
  await writeChecked(targetPath, filled.bytes)
  return { sheets, ...filled.counts }
}
