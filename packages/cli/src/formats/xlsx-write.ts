// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Writing a workbook: cell inputs, CSV tables, a blank workbook and writeWorkbook (xlsx.ts).
import JSZip from 'jszip'
import {
  blankXlsxBuffer,
  decodeCsvBuffer,
  parseCsv,
  parseCsvAuto,
  type CsvChoice,
} from '@gladoffice/xlsx-gateway/glad/csv-import'
import { regionCsvFormats } from '@gladoffice/sheets-core/region-formats'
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
import { CELL_LIMIT_ERROR, fitsCell } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { fillsUnmarked } from '@gladoffice/xlsx-gateway/glad/spill-rule'
import { NonCanonicalPart } from '@gladoffice/xlsx-gateway/glad/canonical-xml'
import { batchCells, batchChangesValues, withoutFormulaValues } from './xlsx-save-operations'
import { setChartPartPatch } from '@gladoffice/xlsx-gateway/glad/chart-patch'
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
  const days = (utc - EXCEL_EPOCH_UTC) / 86_400_000
  // Excel counts a 29 February 1900 (day 60), and shows #### for a date before day 1
  const serial = days < 61 ? days - 1 : days
  if (serial < 1) return undefined
  const format =
    hh === undefined ? 'yyyy-mm-dd' : ss === undefined ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd hh:mm:ss'
  return { serial, format }
}

/** A JSON table: its cells as they are, and a `{ "date": … }` cell as the serial Excel stores. */
export function typedTable(name: string, cells: unknown[][]): TableInput {
  const formats: Record<string, string> = {}
  const rows = cells.map((row, r) =>
    row.map((cell, c): Scalar => {
      if (cell === null || typeof cell !== 'object') return cell as Scalar
      const { date } = cell as { date?: unknown }
      const read = typeof date === 'string' ? isoDateSerial(date) : undefined
      if (!read)
        throw new CliError(
          EXIT.usage,
          `${name}!${columnLabel(c)}${r + 1}: a cell is text, a number, true, false, null or a date as { "date": "2026-01-15" } (from 1900-01-01 on; write an earlier one as text), got ${JSON.stringify(cell).slice(0, 80)}`,
          undefined,
          { reason: 'invalid_argument' },
        )
      formats[`${r}:${c}`] = read.format
      return read.serial
    }),
  )
  return { name, rows, formats }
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
 * csvToXlsx; docs/spec/conversions.md, CSV to a workbook in the CLI): ISO dates as dates and `=`
 * cells as formulas. The rows split as the open splits them with the same choice; every other
 * cell is the open's (null), its numbers read by the engine with the chosen decimal.
 * `cells` counts the CSV's non-empty cells.
 */
export function csvTable(
  bytes: Uint8Array,
  name: string,
  { delimiter, decimal }: CsvChoice = {},
): TableInput & { cells: number } {
  const formats: Record<string, string> = {}
  const text = decodeCsvBuffer(bytes)
  let cells = 0
  const split =
    delimiter === undefined
      ? parseCsvAuto(text, regionCsvFormats(decimal).decimal === ',').rows
      : parseCsv(text, delimiter)
  const rows = split.map((r, rowIndex) =>
    r.map((v, columnIndex): Scalar => {
      if (v !== '') cells++
      if (v.startsWith('=')) return v
      const date = isoDateSerial(v)
      if (!date) return null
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
    /** the declarative save payloads of the DSL ops the in-memory workbook cannot hold */
    gateway?: GatewayPayloads
    /** the workbook was converted from another format: its stored values are not Excel's */
    converted?: boolean
    /** a last step over the finished bytes (document properties), before the one write */
    finish?: (bytes: Buffer) => Promise<Uint8Array>
  } = {},
): Promise<WriteOutcome> {
  const { plan, structuralOps = [], gateway = EMPTY_PAYLOADS } = opts
  const notes: { code: string; message: string }[] = []
  const over = edits.find(({ cell }) => !fitsCell(cell.formula ?? cell.value))
  if (over)
    throw new CliError(
      EXIT.usage,
      `${over.sheetName}!${toA1Address(over.row, over.column)}: ${CELL_LIMIT_ERROR}`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'shorten the text, or put it in more cells' },
    )
  if (edits.some((e) => e.style && styleHasThemeColor(e.style)) && !(await hasThemePart(source))) {
    // without xl/theme/theme1.xml Excel has no palette to resolve a slot against
    edits = edits.map((e) => (e.style ? { ...e, style: flattenThemeColors(e.style) } : e))
    notes.push({
      code: 'theme_colors_flattened',
      message:
        'the workbook has no theme part, so theme colors were written as their Office-theme rgb values',
    })
  }
  const filling = edits.filter(
    ({ writeValue, cell }) => writeValue && cell.formula && fillsUnmarked(cell.formula),
  )
  if (filling.length) {
    const cells = filling.map((e) => `${e.sheetName}!${toA1Address(e.row, e.column)}`)
    notes.push({
      code: 'formula_fills_one_cell',
      message: `${filling.length} formula(s) calculate with a whole range but are saved as ordinary formulas, of which Excel shows one value (${list(cells)}): write one formula per cell (=B2*2, =B3*2…), or put @ before the range if one value is meant`,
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
      gateway.visualEdits,
      gateway.sparklineAdditions,
      [],
      null,
      gateway.workbookProtectionState,
      [],
      [],
      [],
      [],
      [],
      null,
      null,
      null,
      [],
      gateway.tableEdits,
    )
    return assembleWithJsZip(source, mutation)
  }
  let first: XlsxMutation
  try {
    first = await save()
  } catch (err) {
    // a part the save cannot rewrite safely: the file, not the ops (spreadsheet.md,
    // Canonical parts, or no save)
    if (err instanceof NonCanonicalPart)
      throw new CliError(EXIT.file, err.message, undefined, { reason: 'invalid_file' })
    // the gateway fails closed with a sentence about the file (x14 rules, name clashes, table overlaps)
    throw new CliError(
      EXIT.usage,
      `ops rejected by the workbook writer: ${(err as Error).message}`,
      undefined,
      { reason: 'op_rejected' },
    )
  }
  const base: Pick<WriteOutcome, 'cells' | 'formulas' | 'notes' | 'cachedValues'> = {
    cells: edits.length,
    cachedValues: true,
    formulas: edits.filter((e) => e.cell.formula).length,
    ...(notes.length ? { notes } : {}),
  }
  // No engine value is ever written into <v>: a batch that changes what formulas may read,
  // or a conversion from another format, leaves every formula without one and sets
  // fullCalcOnLoad (docs/spec/editors/spreadsheet.md, Formula results in the saved file);
  // formatting and metadata alone keep them. The whole output is built in memory and
  // written once.
  let output = first.buffer
  if (opts.converted || batchChangesValues(edits, structuralOps, plan, gateway)) {
    const removed = await withoutFormulaValues(output, {
      bytes: source,
      batch: batchCells(edits, structuralOps, plan),
    })
    output = removed.bytes
    base.cachedValues = false
    if (removed.manual)
      notes.push({
        code: 'manual_calculation',
        message:
          'the workbook calculates manually (calcMode="manual"): its formulas are saved without values, which appear once the workbook is recalculated (F9, or Ctrl+Alt+F9 for every formula)',
      })
    if (notes.length) base.notes = notes
  }
  if (opts.finish) output = Buffer.from(await opts.finish(output))
  await writeChecked(outputPath, output)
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
    const evaluated = await evaluateFormulas(outputPath, writtenCells)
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

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const XLSX_WRITE_WARNING_CODES = [
  'theme_colors_flattened',
  'formula_fills_one_cell',
  'manual_calculation',
  // no longer given (no write keeps a value the engine could not compute, and a part the
  // writer cannot read refuses the write); listed until API 2
  'formula_values_kept',
  'stored_value_kept',
  'stale_kept_value',
] as const
