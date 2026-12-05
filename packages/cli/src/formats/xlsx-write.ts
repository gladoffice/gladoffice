// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Writing a workbook: cell inputs, CSV tables, a blank workbook and writeWorkbook (xlsx.ts).
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import {
  blankXlsxBuffer,
  decodeCsvBuffer,
  isNumericCell,
  parseCsv,
  resolveImportDelimiter,
} from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
  toA1Address,
  type CellEdit,
  type SheetStructuralOps,
  type XlsxMutation,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  nextFreeRelationshipId,
  type SheetEditPlan,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { formulaResultsRemoved } from '@gladoffice/xlsx-gateway/gateway/formula-results'
import { setChartPartPatch } from '@gladoffice/xlsx-gateway/gateway/xlsx-chart'
import { chartAxesPatch } from '@gladoffice/sheets-core/chart-axes'
import { EMPTY_PAYLOADS, type GatewayPayloads } from './xlsx-gateway-ops'

// editChart's major unit, secondary axes and trendlines (docs/spec/sheets-agent.md, Chart axes)
setChartPartPatch(chartAxesPatch)
import {
  workbookStyleEditSchema,
  type WorkbookStyleEdit,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { writeChecked } from '../fs'
import { formulaSyntaxError } from './formula-syntax'
import { CliError, EXIT } from '../result'
import { didYouMean } from '../suggest'
import { xlsxWasmPath } from '../resources'
import type { Scalar } from './xlsx'
import {
  parseAddressChecked,
  hasThemePart,
  styleHasThemeColor,
  flattenThemeColors,
} from './xlsx-read'
import { cellKey, list, evaluateFormulas, type SheetCell } from './xlsx-formulas'

// ── writing ────────────────────────────────────────────────────────────

export interface CellInput {
  sheet?: string
  cell: string
  value?: Scalar
  formula?: string
  /** "text": a value starting with "=" is literal text, not a formula */
  type?: 'text'
  style?: WorkbookStyleEdit
}

const CELL_FIELDS = ['cell', 'sheet', 'value', 'formula', 'type', 'style']

/** A misspelt field of a cells entry or its style is refused with the closest one. */
function checkCellFields(input: CellInput, i: number): void {
  const fail = (field: string, known: readonly string[]): never => {
    const guess = didYouMean(field.replace(/^style\./, ''), known)
    const where = field.startsWith('style.') ? 'style.' : ''
    throw new CliError(
      EXIT.usage,
      `cells[${i}]: unknown field "${field}"${guess ? ` (did you mean "${where}${guess}"?)` : ''}; ${where ? 'style' : 'a cell'} takes ${known.join(', ')}`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: guess ? `use "${where}${guess}"` : 'use the fields listed',
      },
    )
  }
  for (const key of Object.keys(input)) if (!CELL_FIELDS.includes(key)) fail(key, CELL_FIELDS)
  if (input.type !== undefined && input.type !== 'text') {
    throw new CliError(EXIT.usage, `cells[${i}]: type must be "text"`, undefined, {
      reason: 'invalid_argument',
    })
  }
  if (input.style && typeof input.style === 'object') {
    const known = [...Object.keys(workbookStyleEditSchema.shape), ...FORMAT_ONLY_STYLE]
    for (const key of Object.keys(input.style))
      if (!known.includes(key)) fail(`style.${key}`, known)
  }
}

/** formatRange's names a cells style may use beside the style delta's own (the tool says format fields) */
export const FORMAT_ONLY_STYLE = ['horizontalAlign', 'verticalAlign', 'border'] as const

export interface TableInput {
  name: string
  rows: Scalar[][]
  /** `row:column` → number format for cells whose value was typed on import (ISO dates) */
  formats?: Record<string, string>
}

interface CsvTableOptions {
  /** decimal separator used by the file; `,` also accepts `.` as a thousands separator */
  decimal?: '.' | ','
}

const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30)
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/

/** Serial day number Excel stores for an ISO date or date-time; undefined for anything else. */
export function isoDateSerial(value: string): { serial: number; format: string } | undefined {
  const m = ISO_DATE.exec(value.trim())
  if (!m) return undefined
  const [y, mo, d, hh, mm, ss] = m
    .slice(1)
    .map((part) => (part === undefined ? undefined : Number(part)))
  const utc = Date.UTC(y!, mo! - 1, d!, hh ?? 0, mm ?? 0, ss ?? 0)
  const date = new Date(utc)
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo! - 1 || date.getUTCDate() !== d) {
    return undefined
  }
  if ((hh ?? 0) > 23 || (mm ?? 0) > 59 || (ss ?? 0) > 59) return undefined
  const serial = (utc - EXCEL_EPOCH_UTC) / 86_400_000
  const format =
    hh === undefined ? 'yyyy-mm-dd' : ss === undefined ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd hh:mm:ss'
  return { serial, format }
}

/** `1.234,5` → 1234.5 under a comma decimal; plain `1234,5` too. Leading zeros stay text as in isNumericCell. */
function commaDecimalNumber(value: string): number | undefined {
  if (!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/.test(value)) return undefined
  const normalized = value.replace(/\./g, '').replace(',', '.')
  return isNumericCell(normalized) ? Number(normalized) : undefined
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

const STYLES_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles'
const STYLES_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'

/**
 * The blank workbook normally ships a stylesheet of its own; this tops one up for a
 * blank that does not, because the formula engine refuses to import such a package.
 * Every part is added only when missing — a second styles Override or Relationship
 * would duplicate a PartName and a Relationship Id, which makes Excel repair the file.
 */
export async function blankWorkbook(sheetName = 'Sheet1'): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await blankXlsxBuffer(sheetName))
  if (!zip.file('xl/styles.xml')) zip.file('xl/styles.xml', STYLES_XML)
  const types = await zip.file('[Content_Types].xml')!.async('string')
  if (!types.includes('PartName="/xl/styles.xml"')) {
    zip.file(
      '[Content_Types].xml',
      types.replace(
        '</Types>',
        `<Override PartName="/xl/styles.xml" ContentType="${STYLES_CONTENT_TYPE}"/></Types>`,
      ),
    )
  }
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string')
  if (!rels.includes(`Type="${STYLES_REL_TYPE}"`)) {
    zip.file(
      'xl/_rels/workbook.xml.rels',
      rels.replace(
        '</Relationships>',
        `<Relationship Id="${nextFreeRelationshipId(rels)}" ` +
          `Type="${STYLES_REL_TYPE}" Target="styles.xml"/></Relationships>`,
      ),
    )
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

/**
 * What `create --from x.csv` adds on top of the workbook Sheets opens the CSV as (csv.ts
 * csvToXlsx; docs/spec/conversions.md, CSV to a workbook in the CLI): ISO dates as dates, `=`
 * cells as formulas and, with `decimal: ','`, comma decimals. The rows split as the open
 * splits them; a cell the open already holds as the command would write it is null.
 * `cells` counts the CSV's non-empty cells.
 */
export function csvTable(
  bytes: Uint8Array,
  name: string,
  opts: CsvTableOptions = {},
): TableInput & { cells: number } {
  const formats: Record<string, string> = {}
  const text = decodeCsvBuffer(bytes)
  let cells = 0
  const rows = parseCsv(text, resolveImportDelimiter(text)).map((r, rowIndex) =>
    r.map((v, columnIndex): Scalar => {
      if (v !== '') cells++
      // the open's own typing (apps/sheets native csv_import.rs numeric_value)
      const opened = isNumericCell(v) ? Number(v) : v
      if (v.startsWith('=')) return v
      if (opts.decimal === ',') {
        const n = commaDecimalNumber(v)
        if (n !== undefined) return n === opened ? null : n
      } else if (isNumericCell(v)) return null
      const date = isoDateSerial(v)
      if (!date) return v === opened ? null : v
      formats[`${rowIndex}:${columnIndex}`] = date.format
      return date.serial
    }),
  )
  return Object.keys(formats).length ? { name, rows, formats, cells } : { name, rows, cells }
}

export function cellEditsFromTable(
  sheet: string,
  rows: Scalar[][],
  formats: Record<string, string> = {},
): CellEdit[] {
  const edits: CellEdit[] = []
  rows.forEach((row, r) => {
    row.forEach((raw, c) => {
      if (raw === null || raw === undefined || raw === '') return
      const numberFormat = formats[`${r}:${c}`]
      assertFormulaParses(raw, `${sheet}!${columnLabel(c)}${r + 1}`)
      edits.push(cellEdit(sheet, r, c, raw, numberFormat ? { numberFormat } : undefined))
    })
  })
  return edits
}

/** A value starting with "=" that no spreadsheet parses is refused, naming where it is. */
function assertFormulaParses(raw: Scalar, where: string): void {
  if (typeof raw !== 'string' || !raw.startsWith('=')) return
  const problem = formulaSyntaxError(raw)
  if (!problem) return
  throw new CliError(
    EXIT.usage,
    `${where}: formula "${raw}" cannot be parsed: ${problem}`,
    undefined,
    {
      reason: 'invalid_argument',
      suggestion: 'fix the formula, or give type: "text" for text that starts with "="',
    },
  )
}

function cellEdit(
  sheet: string,
  row: number,
  column: number,
  raw: Scalar,
  style?: WorkbookStyleEdit,
): CellEdit {
  const formula = typeof raw === 'string' && raw.startsWith('=') ? raw : undefined
  return {
    sheetName: sheet,
    row,
    column,
    writeValue: true,
    cell: formula ? { value: null, formula } : { value: raw },
    ...(style ? { style } : {}),
  }
}

export function cellEditsFromInputs(inputs: CellInput[], defaultSheet: string): CellEdit[] {
  return inputs.map((input, i) => {
    if (typeof input.cell !== 'string') {
      throw new CliError(EXIT.usage, `cells[${i}]: missing "cell" address (e.g. "B2")`, undefined, {
        reason: 'invalid_argument',
      })
    }
    let coords: { row: number; column: number }
    try {
      coords = parseAddressChecked(input.cell)
    } catch {
      throw new CliError(EXIT.usage, `cells[${i}]: invalid address "${input.cell}"`, undefined, {
        reason: 'invalid_argument',
      })
    }
    const raw: Scalar =
      input.formula !== undefined
        ? input.formula.startsWith('=')
          ? input.formula
          : `=${input.formula}`
        : (input.value ?? null)
    checkCellFields(input, i)
    if (input.type !== 'text' || input.formula !== undefined)
      assertFormulaParses(raw, `cells[${i}]`)
    const styleOnly = input.value === undefined && input.formula === undefined
    const edit =
      input.type === 'text' && input.formula === undefined
        ? {
            ...cellEdit(input.sheet ?? defaultSheet, coords.row, coords.column, null, input.style),
            cell: {
              value: input.value === undefined || input.value === null ? null : String(input.value),
            },
          }
        : cellEdit(input.sheet ?? defaultSheet, coords.row, coords.column, raw, input.style)
    return styleOnly ? { ...edit, writeValue: false } : edit
  })
}

interface WriteOutcome {
  cells: number
  formulas: number
  /** true when every formula keeps the value the file stored (a style- or metadata-only batch) */
  cachedValues: boolean
  /** `Sheet!A1` of formulas left without a cached value on purpose */
  uncached?: string[]
  /** `Sheet!A1` of formulas the engine could not parse (a reference it cannot read) */
  unparsed?: string[]
  warning?: string
  /** formulas the engine could not parse — reported apart from `warning`, which is about missing functions */
  formulaError?: string
  /** side effects a program should know about that are not formula related */
  notes?: { code: string; message: string }[]
}

/**
 * Writes the edits. A batch that changes what formulas may read then leaves every formula
 * without its cached value and asks Excel to recalculate on open: no engine value is ever
 * written into <v> (docs/spec/editors/spreadsheet.md, Formula results in the saved file).
 * The formulas the batch wrote are checked with the local engine for the report only.
 */
export async function writeWorkbook(
  source: Buffer,
  edits: readonly CellEdit[],
  outputPath: string,
  opts: {
    plan?: SheetEditPlan
    structuralOps?: readonly SheetStructuralOps[]
    /** original → new sheet names applied by `plan`; the written file carries the new ones */
    renames?: Record<string, string>
    /** the declarative save payloads of the DSL ops the in-memory workbook cannot hold */
    gateway?: GatewayPayloads
  } = {},
): Promise<WriteOutcome> {
  const { plan, structuralOps = [], renames = {}, gateway = EMPTY_PAYLOADS } = opts
  const notes: { code: string; message: string }[] = []
  if (edits.some((e) => e.style && styleHasThemeColor(e.style)) && !(await hasThemePart(source))) {
    // without xl/theme/theme1.xml Excel has no palette to resolve a slot against
    edits = edits.map((e) => (e.style ? { ...e, style: flattenThemeColors(e.style) } : e))
    notes.push({
      code: 'theme_colors_flattened',
      message:
        'the workbook has no theme part, so theme colors were written as their Office-theme rgb values',
    })
  }
  const save = async (): Promise<XlsxMutation> => {
    const mutation = await planCellEditsToXlsx(
      await createBufferEntrySource(source),
      edits,
      [...structuralOps],
      gateway.chartEdits,
      plan,
      gateway.filterStates,
      gateway.hyperlinkEdits,
      gateway.cfStates,
      gateway.dvStates,
      gateway.sheetProtections,
      gateway.definedNamesState,
      gateway.visualAdditions,
      gateway.pageSetupStates,
      gateway.noteStates,
      gateway.tableAdditions,
      gateway.pivotAdditions,
      [],
      [],
      [],
      gateway.sparklineAdditions,
      [],
      null,
      gateway.workbookProtectionState,
    )
    return assembleWithJsZip(source, mutation)
  }
  let first: XlsxMutation
  try {
    first = await save()
  } catch (err) {
    // the gateway fails closed with a sentence about the file (x14 rules, name clashes, table overlaps)
    throw new CliError(
      EXIT.usage,
      `ops rejected by the workbook writer: ${(err as Error).message}`,
      undefined,
      { reason: 'op_rejected' },
    )
  }
  await writeChecked(outputPath, first.buffer)
  const base: Pick<WriteOutcome, 'cells' | 'formulas' | 'notes' | 'cachedValues'> = {
    cells: edits.length,
    cachedValues: true,
    formulas: edits.filter((e) => e.cell.formula).length,
    ...(notes.length ? { notes } : {}),
  }
  // No engine value is ever written into <v>: a batch that changes what formulas may read
  // leaves every formula without one and sets fullCalcOnLoad (docs/spec/editors/
  // spreadsheet.md, Formula results in the saved file); styles and metadata alone keep them.
  if (changesValues(edits, structuralOps, plan, gateway)) {
    const { unreadable, manual } = await removeFormulaValues(outputPath)
    base.cachedValues = false
    if (unreadable.length)
      notes.push({
        code: 'formula_values_kept',
        message: `parts the writer could not read keep their formula values (${list(unreadable)}); ${unreadable.some((part) => !/worksheets\//.test(part)) ? 'the file could not be marked to recalculate on open; recalculate it in Excel (Ctrl+Alt+F9)' : 'Excel recalculates them on open'}`,
      })
    if (manual)
      notes.push({
        code: 'manual_calculation',
        message:
          'the workbook calculates manually (calcMode="manual"): its formulas are saved without values and marked to recalculate on open; press F9 in Excel to recalculate them again later',
      })
    if (notes.length) base.notes = notes
  }
  // the formulas this batch wrote are checked with the engine, for the report only
  const writtenCells = edits
    .filter((e) => e.cell.formula)
    .map((e) => ({
      sheetName: e.sheetName,
      row: e.row,
      column: e.column,
      formula: e.cell.formula!,
    }))
  if (writtenCells.length === 0 || !xlsxWasmPath()) return base
  try {
    const evaluated = await evaluateFormulas(outputPath, writtenCells, renames)
    const a1 = (cells: readonly SheetCell[]) =>
      cells.map((c) => `${c.sheetName}!${toA1Address(c.row, c.column)}`)
    const uncached = a1(evaluated.uncached)
    const unparsed = a1(evaluated.unparsed)
    const written = new Set(writtenCells.map(cellKey))
    // a formula this batch wrote that points at a missing sheet or cell
    const failing = evaluated.errorCells.filter((c) => written.has(cellKey(c)))
    const broken = failing
      .filter((c) => c.error === '#REF!')
      .map((c) => `${c.sheetName}!${toA1Address(c.row, c.column)}`)
    // #DIV/0!, #VALUE!, #N/A…: the formula is valid, its inputs give no result
    const erring = failing
      .filter((c) => c.error !== '#REF!')
      .map((c) => `${c.sheetName}!${toA1Address(c.row, c.column)} ${c.error}`)
    const brokenNote =
      [
        broken.length
          ? `${broken.length} formula(s) written by this batch evaluate to #REF! (${list(broken)}): a reference to a missing sheet or cell`
          : '',
        erring.length
          ? `${erring.length} formula(s) written by this batch evaluate to an error (${list(erring)}): check the values they use (a divisor of 0, text in arithmetic, a lookup that finds nothing)`
          : '',
      ]
        .filter(Boolean)
        .join('; ') || undefined
    if (uncached.length === 0 && unparsed.length === 0) {
      return { ...base, ...(brokenNote ? { formulaError: brokenNote } : {}) }
    }
    return {
      ...base,
      ...(uncached.length ? { uncached } : {}),
      ...(unparsed.length ? { unparsed } : {}),
      ...(uncached.length
        ? {
            warning: `${uncached.length} formula(s) use functions or names the local engine does not know (${list(uncached)}); they have no cached value and recalculate on open (a misspelt name shows #NAME? in Excel too)`,
          }
        : {}),
      ...(unparsed.length
        ? {
            formulaError: `${unparsed.length} formula(s) the local engine could not parse (${list(unparsed)}); check their references — they have no cached value and recalculate on open${brokenNote ? `; ${brokenNote}` : ''}`,
          }
        : brokenNote
          ? { formulaError: brokenNote }
          : {}),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    // the check is for the report only: the file is complete as written
    return {
      ...base,
      warning: `the formulas this batch wrote could not be checked (${message}); the file is complete`,
    }
  }
}

/** Whether a batch changes anything formulas may read (styles and metadata alone do not). */
function changesValues(
  edits: readonly CellEdit[],
  structuralOps: readonly SheetStructuralOps[],
  plan: SheetEditPlan | undefined,
  gateway: GatewayPayloads,
): boolean {
  return (
    edits.some((e) => e.writeValue) ||
    structuralOps.some((s) => s.ops.length > 0) ||
    plan !== undefined ||
    gateway.definedNamesState !== null ||
    gateway.tableAdditions.length > 0 ||
    gateway.pivotAdditions.length > 0 ||
    gateway.filterStates.length > 0 ||
    gateway.hyperlinkEdits.length > 0
  )
}

/**
 * The written file with every formula left without its cached value and fullCalcOnLoad set
 * (the gateway's formulaResultsRemoved, the editor's own rule); `unreadable` names the parts
 * left as written.
 */
async function removeFormulaValues(
  outputPath: string,
): Promise<{ unreadable: string[]; manual: boolean }> {
  const bytes = await readFile(outputPath)
  const { replaced, unreadable, manual } = await formulaResultsRemoved(
    await createBufferEntrySource(bytes),
  )
  if (replaced.size === 0) return { unreadable, manual }
  const plan = {
    replaced,
    added: new Map<string, string>(),
    addedBinary: new Map<string, Uint8Array>(),
    removedEntries: [],
    addedEntries: [],
    touchedEntries: [...replaced.keys()],
  }
  await writeChecked(outputPath, (await assembleWithJsZip(bytes, plan)).buffer)
  return { unreadable, manual }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const XLSX_WRITE_WARNING_CODES = [
  'theme_colors_flattened',
  'formula_values_kept',
  'manual_calculation',
  // no longer given (no write keeps a value the engine could not compute); listed until API 2
  'stored_value_kept',
  'stale_kept_value',
] as const
