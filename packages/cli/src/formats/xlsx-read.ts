// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Reading a sheet: ranges, matches, stats, features, cell formats and stored colours (xlsx.ts).
import JSZip from 'jszip'
import { scanSheetRanges } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { columnLabel, parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { ChartSeriesVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { WorkbookStyleEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'
import {
  echoStyleColor,
  fillDisplayColor,
  isGradientFill,
  isThemeColor,
  resolveStyleColor,
  type StyleColor,
  type StyleColorEcho,
} from '@gladoffice/xlsx-gateway/domain/style-color'
import {
  parseStylesheetFormats,
  type StylesheetFormats,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-style-read'
import {
  dvRuleSummary,
  fileDvRuleModel,
  resolveDvListSource,
} from '@gladoffice/sheets-core/data-validation'
import { readFile } from 'node:fs/promises'
import { heldBytes } from '../fs'
import { CliError, EXIT, type Warning } from '../result'
import type { ReadWhere } from '../commands/sheet'
import {
  type Scalar,
  type CellArea,
  type OpenedWorkbook,
  type CellStyle,
  type RangeResult,
  hiddenRowsInRange,
  readRangeIndexed,
  type SheetMeta,
  type SheetSummary,
  pickSheet,
  sheetList,
  withOpenWorkbook,
} from './xlsx'
import {
  type Bounds,
  type NotEvaluated,
  arrayFormulaCells,
  arrayFormulasWarning,
  notEvaluatedWarning,
  UNPARSED_RESULT,
  list,
  boundingBox,
  recalcRangeForRead,
} from './xlsx-formulas'

// ── reading ────────────────────────────────────────────────────────────

const READ_ROW_CAP = 500
const READ_COL_CAP = 100

interface SheetFeatures {
  frozen: { rows: number; columns: number } | null
  filter: string | null
  /** merged ranges that touch the read range */
  merges: string[]
  /** id is what editChart takes (as chartPath), path the chart's part in the file */
  charts: {
    id: string
    path?: string
    title: string
    types: string[]
    series: number
    seriesPlots?: Pick<ChartSeriesVisualState, 'plot' | 'secondaryAxis'>[]
    anchor: string
  }[]
  /** pictures and shapes: id is what editShape and deleteVisual take */
  visuals: { id: string; kind: string; anchor: string; text?: string }[]
  /** cells whose content is a picture: addImage's path takes one as cell:<address> */
  cellPictures: string[]
  /** filter: `active` has criteria, `on` only its buttons */
  tables: { name: string | null; range: string; filter: 'active' | 'on' | 'off' }[]
  /** output ranges of the sheet's pivot tables */
  pivots: string[]
  /** the rules on the read range, the style in the words --formats uses */
  conditionalFormats: {
    range: string
    type: string
    operator?: string
    formulas?: string[]
    text?: string
    colors?: string[]
    iconSet?: string
    style?: CellFormat
  }[]
  /** each rule in read_sheet_features' words: `A2:A4: list a,b; input "T": "M"` */
  dataValidations: string[]
  /** links on cells of the read range */
  hyperlinks: number
  notes: number
  hiddenRows: number
  hiddenColumns: number
  hiddenSheet: boolean
}

interface CellFormat {
  bold?: true
  italic?: true
  underline?: true
  strikethrough?: true
  wrapText?: true
  fontFamily?: string
  fontSize?: number
  fontColor?: string
  /** when the font color is a theme slot: the slot and tint behind `fontColor` */
  fontColorTheme?: { theme: string; tint?: number }
  fillColor?: string
  /** pattern / gradient / theme-slot fills as stored, with each color resolved to rgb */
  fill?: FillEcho
  horizontalAlign?: string
  verticalAlign?: string
  numberFormat?: string
}

type FillEcho =
  | { pattern: string; fg: StyleColorEcho; bg?: StyleColorEcho }
  | {
      gradient: {
        type?: 'linear' | 'path'
        angle?: number
        left?: number
        right?: number
        top?: number
        bottom?: number
        stops: { position: number; color: StyleColorEcho }[]
      }
    }

export const ERROR_VALUE =
  /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA)$/

interface ReadOptions {
  sheet?: string
  range?: string
  formats?: boolean
  /** columns to keep, `A,C,E:G` */
  cols?: string
  /** stop after this many rows of the range */
  maxRows?: number
  where?: ReadWhere
  stats?: boolean
  /** which of the range's rows and columns the sheet hides */
  hidden?: boolean
  /** a .csv's delimiter and decimal, pinned; none: the delimiter rule and the Region */
  csv?: CsvChoice
}

interface MatchedCell {
  ref: string
  value: Scalar
  formula?: string
}

interface SheetStats {
  sheets: SheetSummary[]
  usedRange: string | null
  rows: number
  columns: number
  /** the range the counts below were taken over (the whole used area unless capped or --range) */
  scanned: string
  nonEmpty: number
  formulas: number
  errors: number
  numbers: number
  text: number
  booleans: number
  merges: number
}

interface SheetRead {
  sheet: string
  range: string
  rows: Scalar[][]
  formulas: Record<string, string>
  truncated: boolean
  rowsShown: number
  rowsTotal: number
  /** the columns looked at and the sheet's, when it is wider than a read without a range goes */
  columnsShown?: number
  columnsTotal?: number
  /** with `cols`: the column of each entry of every row */
  columns?: string[]
  /** with `where`: only the matching cells */
  cells?: MatchedCell[]
  matches?: number
  stats?: SheetStats
  features: SheetFeatures
  /** with `hidden`: counted from the range's first */
  hidden?: { rows: number[]; columns: number[] }
  /** with `formats`: styled cells of the range, by A1 address */
  formats?: Record<string, CellFormat>
  /** with `formats`: column widths in px (Calibri 11 characters × 7) for columns the file sizes */
  columnWidths?: Record<string, number>
  /** with `formats`: row heights in points for rows the file sizes */
  rowHeights?: Record<string, number>
  /** the workbook counts its dates from 1904 */
  date1904?: true
  /** formulas left empty because the formula engine could not load the workbook */
  not_evaluated?: NotEvaluated
  /** for the command's warnings, not its detail */
  warnings?: Warning[]
}

/** Excel's sheet limits; the gateway would write anything beyond them into a file no reader accepts. */
const MAX_ROWS = 1_048_576
const MAX_COLUMNS = 16_384

export function parseAddressChecked(
  address: string,
  what = 'cell',
): { row: number; column: number } {
  let parsed: { row: number; column: number }
  try {
    parsed = parseAddress(address.toUpperCase())
  } catch {
    throw new CliError(EXIT.usage, `invalid ${what} address: ${address}`, undefined, {
      reason: 'invalid_argument',
    })
  }
  if (parsed.row >= MAX_ROWS || parsed.column >= MAX_COLUMNS) {
    throw new CliError(
      EXIT.usage,
      `${what} address outside the sheet limits (XFD1048576): ${address}`,
    )
  }
  return parsed
}

const MATCH_CAP = 1000

function parseCols(spec: string): number[] {
  const bad = (): CliError =>
    new CliError(EXIT.usage, `--cols must look like A,C,E:G (got ${spec})`, undefined, {
      reason: 'invalid_argument',
    })
  const out = new Set<number>()
  for (const part of spec.split(',')) {
    const m = /^([A-Za-z]{1,3})(?::([A-Za-z]{1,3}))?$/.exec(part.trim())
    if (!m) throw bad()
    const a = parseAddressChecked(`${m[1]}1`, 'column').column
    const b = m[2] ? parseAddressChecked(`${m[2]}1`, 'column').column : a
    for (let c = Math.min(a, b); c <= Math.max(a, b); c++) out.add(c)
  }
  if (!out.size) throw bad()
  return [...out].sort((x, y) => x - y)
}

function parseRangeChecked(range: string): Bounds {
  const parts = range.split(':')
  if (parts.length > 2 || !parts[0])
    throw new CliError(EXIT.usage, `invalid range: ${range}`, undefined, {
      reason: 'invalid_argument',
    })
  const first = parseAddressChecked(parts[0], 'range')
  const second = parts[1] ? parseAddressChecked(parts[1], 'range') : first
  return {
    startRow: Math.min(first.row, second.row),
    startColumn: Math.min(first.column, second.column),
    endRow: Math.max(first.row, second.row),
    endColumn: Math.max(first.column, second.column),
  }
}

export async function readSheet(path: string, opts: ReadOptions): Promise<SheetRead> {
  const cols = opts.cols ? parseCols(opts.cols) : undefined
  return withOpenWorkbook(
    path,
    async (client, wb) => {
      const meta = pickSheet(wb, opts.sheet)
      const bounds = opts.range
        ? parseRangeChecked(opts.range)
        : {
            startRow: 0,
            startColumn: 0,
            endRow: Math.max(0, Math.min(meta.rowCount, READ_ROW_CAP) - 1),
            // as far as the last column `cols` names, when that is further
            endColumn: Math.max(
              0,
              Math.min(meta.columnCount, Math.max(READ_COL_CAP, (cols?.at(-1) ?? 0) + 1)) - 1,
            ),
          }
      // columns named with `cols` are the ones asked for; the statistics count every column
      const wider = !opts.range && (!cols || opts.stats) && meta.columnCount > bounds.endColumn + 1
      const truncated = !opts.range && (meta.rowCount > READ_ROW_CAP || wider)
      // a range beyond the used area is simply empty, not an error; the sheet-wide
      // features still come with the read, so the request is clamped, not skipped
      const readableRows = meta.lastRow ?? meta.rowCount
      const empty =
        meta.rowCount === 0 ||
        meta.columnCount === 0 ||
        bounds.startRow >= readableRows ||
        bounds.startColumn >= meta.columnCount
      const result: RangeResult = await readRangeIndexed(
        client,
        wb.sessionId,
        meta.id,
        empty
          ? { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
          : {
              startRow: bounds.startRow,
              endRow: Math.min(bounds.endRow, Math.max(readableRows - 1, bounds.startRow)),
              startColumn: bounds.startColumn,
              endColumn: Math.min(
                bounds.endColumn,
                Math.max(meta.columnCount - 1, bounds.startColumn),
              ),
            },
        true,
      )
      if (empty) {
        // the A1 probe only serves the sheet-wide fields; nothing per-range belongs to the asked area
        result.cells = []
        result.rows = []
        result.merges = []
        result.hyperlinks = []
      }
      const height = bounds.endRow - bounds.startRow + 1
      const width = bounds.endColumn - bounds.startColumn + 1
      const rows: Scalar[][] = Array.from({ length: height }, () => Array<Scalar>(width).fill(null))
      const formulas: Record<string, string> = {}
      const held = new Set<string>()
      const pending: { row: number; column: number }[] = []
      for (const c of result.cells) {
        const r = c.row - bounds.startRow
        const k = c.column - bounds.startColumn
        if (r < 0 || k < 0 || r >= height || k >= width) continue
        rows[r]![k] = c.value ?? null
        if (c.formula) {
          const address = `${columnLabel(c.column)}${c.row + 1}`
          formulas[address] = c.formula.startsWith('=') ? c.formula : `=${c.formula}`
          if (
            c.formula.includes(':') &&
            scanSheetRanges(c.formula).some(({ first }) => first.qualifier?.last)
          )
            held.add(address)
          else if (c.value === undefined || c.value === null)
            pending.push({ row: c.row, column: c.column })
        }
      }
      // formulas written without a cached value (e.g. by gladoffice itself) are evaluated on the fly
      let notEvaluated: NotEvaluated | undefined
      // copied before a calculation below opens the file again
      const warnings: Warning[] = [...client.warnings]
      // a workbook with array formulas gets no recomputed result: its formulas show what it
      // stores, and the read warns even where every one is stored (a value may be stale after
      // an edit, also one read from an array on another sheet), so every sheet is checked
      const arrays = await arrayFormulaCells(client, wb)
      if (arrays.length) warnings.push(arrayFormulasWarning(arrays))
      else if (pending.length) {
        const box = boundingBox(pending)
        const evaluated = await recalcRangeForRead(client, path, meta.name, box, pending.length)
        notEvaluated = evaluated.notEvaluated
        if (notEvaluated) warnings.push(notEvaluatedWarning(notEvaluated))
        const cells = evaluated.cells
        for (const cell of cells) {
          const r = cell.row - bounds.startRow
          const k = cell.column - bounds.startColumn
          if (r < 0 || k < 0 || r >= height || k >= width) continue
          const address = `${columnLabel(cell.column)}${cell.row + 1}`
          if (cell.formatted === UNPARSED_RESULT) held.add(address)
          if (held.has(address)) continue
          if (rows[r]![k] === null && cell.formatted !== '')
            rows[r]![k] = cell.boolean ?? cell.number ?? cell.formatted
        }
      }
      if (!arrays.length && held.size)
        warnings.push({
          code: 'formula_not_evaluated',
          message: `${list([...held])}: the engine does not calculate these formulas (3D references, unions). They show stored results when available. Recalculate in Excel.`,
        })
      const rangeLabel = `${columnLabel(bounds.startColumn)}${bounds.startRow + 1}:${columnLabel(bounds.endColumn)}${bounds.endRow + 1}`
      const stats = opts.stats
        ? sheetStats(wb, meta, result, rows, formulas, rangeLabel)
        : undefined
      const rowsTotal = opts.range ? height : Math.max(meta.rowCount, height)
      const shownRows =
        opts.maxRows !== undefined && opts.maxRows < rows.length
          ? rows.slice(0, opts.maxRows)
          : rows
      const lastRow = bounds.startRow + Math.max(shownRows.length, 1) - 1
      const keptColumns = cols?.filter((c) => c >= bounds.startColumn && c <= bounds.endColumn)
      if (keptColumns && !keptColumns.length) {
        throw new CliError(
          EXIT.usage,
          `--cols ${opts.cols} lies outside ${rangeLabel}`,
          { valid_range: rangeLabel },
          { reason: 'out_of_range', suggestion: 'widen --range or drop --cols' },
        )
      }
      const inScope = (address: string): boolean => {
        const a = parseAddress(address)
        return a.row <= lastRow && (!keptColumns || keptColumns.includes(a.column))
      }
      const pick = <T>(byAddress: Record<string, T>): Record<string, T> =>
        Object.fromEntries(Object.entries(byAddress).filter(([k]) => inScope(k)))
      const read: SheetRead = {
        sheet: meta.name,
        range:
          shownRows.length < rows.length
            ? `${columnLabel(bounds.startColumn)}${bounds.startRow + 1}:${columnLabel(bounds.endColumn)}${lastRow + 1}`
            : rangeLabel,
        rows: keptColumns
          ? shownRows.map((r) => keptColumns.map((c) => r[c - bounds.startColumn] ?? null))
          : shownRows,
        formulas: pick(formulas),
        truncated: truncated || shownRows.length < rowsTotal,
        rowsShown: shownRows.length,
        rowsTotal,
        ...(wider ? { columnsShown: width, columnsTotal: meta.columnCount } : {}),
        ...(keptColumns ? { columns: keptColumns.map(columnLabel) } : {}),
        features: sheetFeatures(wb, meta, result, bounds.startRow, lastRow),
        ...(opts.hidden
          ? {
              hidden: {
                rows: [...hiddenRowsInRange(meta, result, bounds.startRow, lastRow)].map(
                  (row) => row - bounds.startRow,
                ),
                columns: Array.from({ length: width }, (_, c) => c).filter((c) =>
                  meta.columnWidths?.some(
                    (w) =>
                      w.hidden &&
                      w.startColumn <= bounds.startColumn + c &&
                      w.endColumn >= bounds.startColumn + c,
                  ),
                ),
              },
            }
          : {}),
        ...(wb.date1904 ? { date1904: true } : {}),
        ...(notEvaluated ? { not_evaluated: notEvaluated } : {}),
        ...(warnings.length ? { warnings } : {}),
      }
      if (opts.where) {
        const cells: MatchedCell[] = []
        const columns =
          keptColumns ?? Array.from({ length: width }, (_, k) => bounds.startColumn + k)
        let matches = 0
        shownRows.forEach((r, i) => {
          columns.forEach((c) => {
            const value = r[c - bounds.startColumn] ?? null
            const ref = `${columnLabel(c)}${bounds.startRow + i + 1}`
            const formula = formulas[ref]
            if (!cellMatches(opts.where!, value, formula)) return
            matches++
            if (cells.length < MATCH_CAP)
              cells.push({ ref, value, ...(formula ? { formula } : {}) })
          })
        })
        read.cells = cells
        read.matches = matches
      }
      if (stats) read.stats = stats
      if (opts.formats) {
        const formats: Record<string, CellFormat> = {}
        // xf 0 is the workbook default; a style only counts where it differs from it
        const base = wb.styles?.[0]
        const stored = await storedFormats(path)
        for (const c of result.cells) {
          if (!c.styleIndex) continue
          const style = wb.styles?.[c.styleIndex]
          const format = style ? cellFormat(style, base) : undefined
          const echoed = withStoredColors(format, stored, c.styleIndex, wb.themeColors)
          if (echoed) formats[`${columnLabel(c.column)}${c.row + 1}`] = echoed
        }
        read.formats = pick(formats)
        read.columnWidths = Object.fromEntries(
          (meta.columnWidths ?? [])
            .filter((w) => w.width !== undefined)
            .flatMap((w) => {
              const out: [string, number][] = []
              for (let c = w.startColumn; c <= Math.min(w.endColumn, bounds.endColumn); c++) {
                if (c >= bounds.startColumn && (!keptColumns || keptColumns.includes(c)))
                  out.push([columnLabel(c), Math.round(w.width! * PX_PER_CHAR)])
              }
              return out
            }),
        )
        read.rowHeights = Object.fromEntries(
          (result.rows ?? [])
            .filter((r) => r.height !== undefined && r.row <= lastRow)
            .map((r) => [String(r.row + 1), r.height!]),
        )
      }
      return read
    },
    opts.csv,
  )
}

export function styleHasThemeColor(style: WorkbookStyleEdit): boolean {
  const colors: unknown[] = [style.fontColor, style.fillColor]
  for (const edge of [style.borderTop, style.borderBottom, style.borderLeft, style.borderRight]) {
    if (edge) colors.push(edge.color)
  }
  if (style.fill) {
    if ('gradient' in style.fill) colors.push(...style.fill.gradient.stops.map((s) => s.color))
    else colors.push(style.fill.fg, style.fill.bg)
  }
  return colors.some((c) => isThemeColor(c as StyleColor | null | undefined))
}

export function flattenThemeColors(style: WorkbookStyleEdit): WorkbookStyleEdit {
  const rgb = <T extends StyleColor | null | undefined>(c: T): string | T =>
    isThemeColor(c) ? resolveStyleColor(c) : c
  const out: WorkbookStyleEdit = { ...style }
  if (out.fontColor !== undefined) out.fontColor = rgb(out.fontColor)
  if (out.fillColor !== undefined) out.fillColor = rgb(out.fillColor)
  for (const key of ['borderTop', 'borderBottom', 'borderLeft', 'borderRight'] as const) {
    const edge = out[key]
    if (edge && edge.color !== undefined) out[key] = { ...edge, color: rgb(edge.color) }
  }
  if (out.fill) {
    out.fill =
      'gradient' in out.fill
        ? {
            gradient: {
              ...out.fill.gradient,
              stops: out.fill.gradient.stops.map((s) => ({ ...s, color: rgb(s.color) })),
            },
          }
        : {
            ...out.fill,
            fg: rgb(out.fill.fg),
            ...(out.fill.bg === undefined ? {} : { bg: rgb(out.fill.bg) }),
          }
  }
  return out
}

function sameStyleColor(a: StyleColor | undefined, b: StyleColor | undefined): boolean {
  if (typeof a === 'string' || typeof b === 'string' || !a || !b) return a === b
  return a.theme === b.theme && (a.tint ?? 0) === (b.tint ?? 0)
}

async function storedFormats(path: string): Promise<StylesheetFormats | undefined> {
  try {
    const zip = await JSZip.loadAsync(heldBytes(path) ?? (await readFile(path)))
    const xml = await zip.file('xl/styles.xml')?.async('string')
    return xml === undefined ? undefined : parseStylesheetFormats(xml)
  } catch {
    return undefined
  }
}

/** the sidecar resolves every color to rgb; styles.xml still knows the theme slot and the pattern */
function withStoredColors(
  format: CellFormat | undefined,
  stored: StylesheetFormats | undefined,
  styleIndex: number,
  palette: readonly string[] | undefined,
): CellFormat | undefined {
  const xf = stored?.xfs[styleIndex]
  if (!stored || !xf) return format
  const out: CellFormat = { ...format }
  // the Normal font is usually theme="1": only a font the cell chose over it is a format
  const baseFont = stored.fontColors[stored.xfs[0]?.fontId ?? 0]
  const fontColor = stored.fontColors[xf.fontId]
  if (isThemeColor(fontColor) && !sameStyleColor(fontColor, baseFont)) {
    const echo = echoStyleColor(fontColor, palette)
    out.fontColor = echo.rgb
    out.fontColorTheme = { theme: echo.theme!, ...(echo.tint ? { tint: echo.tint } : {}) }
  }
  const fill = stored.fills[xf.fillId]
  if (fill) {
    // theme slots resolve here so fillColor and fill.fg.rgb agree byte for byte
    const display = fillDisplayColor(fill)
    if (display && (!out.fillColor || isThemeColor(display))) {
      out.fillColor = echoStyleColor(display, palette).rgb
    }
    if (isGradientFill(fill)) {
      const g = fill.gradient
      out.fill = {
        gradient: {
          ...(g.type ? { type: g.type } : {}),
          ...(g.angle !== undefined ? { angle: g.angle } : {}),
          ...(g.left !== undefined ? { left: g.left } : {}),
          ...(g.right !== undefined ? { right: g.right } : {}),
          ...(g.top !== undefined ? { top: g.top } : {}),
          ...(g.bottom !== undefined ? { bottom: g.bottom } : {}),
          stops: g.stops.map((stop) => ({
            position: stop.position,
            color: echoStyleColor(stop.color, palette),
          })),
        },
      }
    } else if (fill.pattern !== 'solid' || isThemeColor(fill.fg)) {
      out.fill = {
        pattern: fill.pattern,
        fg: echoStyleColor(fill.fg, palette),
        ...(fill.bg === undefined ? {} : { bg: echoStyleColor(fill.bg, palette) }),
      }
    }
  }
  return Object.keys(out).length ? out : undefined
}

function cellMatches(where: ReadWhere, value: Scalar, formula: string | undefined): boolean {
  switch (where) {
    case 'formula':
      return formula !== undefined
    case 'error':
      return typeof value === 'string' && ERROR_VALUE.test(value)
    case 'empty':
      return value === null && formula === undefined
    case 'number':
      return typeof value === 'number'
    case 'text':
      return typeof value === 'string' && !ERROR_VALUE.test(value)
  }
}

function sheetStats(
  wb: OpenedWorkbook,
  meta: SheetMeta,
  result: RangeResult,
  rows: Scalar[][],
  formulas: Record<string, string>,
  scanned: string,
): SheetStats {
  const stats: SheetStats = {
    sheets: sheetList(wb),
    usedRange:
      meta.rowCount && meta.columnCount
        ? `A1:${columnLabel(meta.columnCount - 1)}${meta.rowCount}`
        : null,
    rows: meta.rowCount,
    columns: meta.columnCount,
    scanned,
    nonEmpty: 0,
    formulas: Object.keys(formulas).length,
    errors: 0,
    numbers: 0,
    text: 0,
    booleans: 0,
    merges: result.merges?.length ?? 0,
  }
  for (const row of rows) {
    for (const v of row) {
      if (v === null) continue
      stats.nonEmpty++
      if (typeof v === 'number') stats.numbers++
      else if (typeof v === 'boolean') stats.booleans++
      else if (ERROR_VALUE.test(v)) stats.errors++
      else stats.text++
    }
  }
  return stats
}

/** OOXML column widths are in characters of the default font; 7 px per character is Calibri 11. */
const PX_PER_CHAR = 7

/** a single cell as `B2`, as Univer's getA1Notation gives it in the editor's reader */
function rangeLabel(a: CellArea): string {
  return a.startRow === a.endRow && a.startColumn === a.endColumn
    ? `${columnLabel(a.startColumn)}${a.startRow + 1}`
    : areaLabel(a)
}

function areaLabel(a: CellArea): string {
  return `${columnLabel(a.startColumn)}${a.startRow + 1}:${columnLabel(a.endColumn)}${a.endRow + 1}`
}

/** Structure the values alone do not show: panes, filter, visuals and rules for the sheet; merges and links for the range. */
function sheetFeatures(
  wb: OpenedWorkbook,
  meta: SheetMeta,
  result: RangeResult,
  firstRow: number,
  lastRow: number,
): SheetFeatures {
  const dvFile = {
    definedNames: wb.definedNames ?? [],
    sheets: wb.sheets.map((sheet) => ({ name: sheet.name, tables: sheet.tables ?? [] })),
  }
  return {
    frozen: meta.freeze
      ? { rows: meta.freeze.frozenRows, columns: meta.freeze.frozenColumns }
      : null,
    filter: result.autoFilter ? areaLabel(result.autoFilter) : null,
    merges: (result.merges ?? []).map(areaLabel),
    charts: (wb.visuals ?? [])
      .filter((v) => v.sheetId === meta.id && v.kind === 'chart' && v.chart)
      .map((v) => ({
        id: v.id,
        ...(v.chartPath ? { path: v.chartPath } : {}),
        title: v.chart!.title,
        types: v.chart!.chartTypes,
        series: v.chart!.series.length,
        ...(v.chart!.chartTypes.length > 1
          ? {
              seriesPlots: v.chart!.series.map(({ plot, secondaryAxis }) => ({
                plot,
                secondaryAxis,
              })),
            }
          : {}),
        anchor: `${columnLabel(v.anchor.fromColumn)}${v.anchor.fromRow + 1}`,
      })),
    visuals: (wb.visuals ?? [])
      .filter((v) => v.sheetId === meta.id && v.kind !== 'chart' && v.kind !== 'group')
      .map((v) => ({
        id: v.id,
        kind: v.kind,
        anchor: `${columnLabel(v.anchor.fromColumn)}${v.anchor.fromRow + 1}`,
        ...(v.text ? { text: v.text } : {}),
      })),
    cellPictures: (meta.cellImages ?? []).map(
      ({ row, column }) => `${columnLabel(column)}${row + 1}`,
    ),
    tables: (meta.tables ?? []).map((t) => ({
      name: t.name ?? null,
      range: areaLabel(t.range),
      filter: t.autoFilterXml ? (t.filterActive ? 'active' : 'on') : 'off',
    })),
    pivots: (meta.pivotTables ?? []).map((p) => p.outputRef),
    conditionalFormats: (result.conditionalRules ?? []).map((rule) => {
      const dxf = rule.dxfIndex === undefined ? undefined : wb.dxfStyles?.[rule.dxfIndex]
      const style = dxf && cellFormat(dxf, undefined)
      return {
        range: rule.ranges.map(rangeLabel).join(','),
        type: rule.ruleType,
        ...(rule.operator ? { operator: rule.operator } : {}),
        ...(rule.formulas.length ? { formulas: rule.formulas } : {}),
        ...(rule.text ? { text: rule.text } : {}),
        ...(rule.colors.length ? { colors: rule.colors } : {}),
        ...(rule.iconSetName ? { iconSet: rule.iconSetName } : {}),
        ...(style ? { style } : {}),
      }
    }),
    dataValidations: (result.dataValidations ?? []).map((rule) => {
      const ranges = rule.ranges.map(rangeLabel).join(',')
      const model = fileDvRuleModel(rule, (source) => resolveDvListSource(source, dvFile))
      return `${ranges}: ${model ? dvRuleSummary(model) : rule.ruleType}`
    }),
    hyperlinks: result.hyperlinks?.length ?? 0,
    notes: meta.comments?.length ?? 0,
    hiddenRows: hiddenRowsInRange(meta, result, firstRow, lastRow).size,
    hiddenColumns: (meta.columnWidths ?? [])
      .filter((w) => w.hidden)
      .reduce((n, w) => n + (w.endColumn - w.startColumn + 1), 0),
    hiddenSheet: meta.hidden === true,
  }
}

function cellFormat(style: CellStyle, base: CellStyle | undefined): CellFormat | undefined {
  const out: CellFormat = {}
  if (style.bold) out.bold = true
  if (style.italic) out.italic = true
  if (style.underline) out.underline = true
  if (style.strikethrough) out.strikethrough = true
  if (style.wrapText) out.wrapText = true
  if (style.fontFamily && style.fontFamily !== base?.fontFamily) out.fontFamily = style.fontFamily
  if (style.fontSize !== undefined && style.fontSize !== base?.fontSize)
    out.fontSize = style.fontSize
  if (style.fontColor) out.fontColor = style.fontColor
  if (style.fillColor) out.fillColor = style.fillColor
  if (style.horizontalAlignment) out.horizontalAlign = style.horizontalAlignment
  if (style.verticalAlignment) out.verticalAlign = style.verticalAlignment
  if (style.numberFormat && style.numberFormat !== 'General') out.numberFormat = style.numberFormat
  return Object.keys(out).length ? out : undefined
}
