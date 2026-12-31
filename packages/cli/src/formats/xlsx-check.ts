// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { cellStringText, sharedStringTexts } from '@gladoffice/ooxml-repair/shared-strings'
import { unzipSync } from 'fflate'
import { SHEET_RULES } from '@gladoffice/sheets-core/accessibility'
import { displayText } from '@gladoffice/sheets-core/display-text'
import {
  builtinNumberFormat,
  stylesNumberFormats,
  unescapeXml,
} from '@gladoffice/sheets-core/number-format-ids'
import { parseRange, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOf } from '@gladoffice/xlsx-gateway/glad/move-references'
import { splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { packageRefusal, workbookParts } from '@gladoffice/xlsx-gateway/glad/workbook-parts'
import { workbookDate1904 } from '@gladoffice/xlsx-gateway/glad/xlsx-workbook-xml'
import { workbookPackage } from './xlsx-package'
import {
  FORMULA_REFERENCE_PATTERN,
  qualifierMatches,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { readXmlTags } from '@gladoffice/platform/xml-tag'
import { isNumericCell } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { excerpt, PLACEHOLDER, textWidthPx, type IssueDraft } from '../check'

export const SHEET_CHECKS = [
  'formula_error',
  'formula_not_evaluated',
  'missing_sheet_ref',
  'defined_name_broken',
  'chart_ref',
  'number_overflow',
  'unresolved_placeholder',
  'mixed_types',
  'text_numbers',
  'rules_present',
  'broken_xml',
  'broken_package',
  ...SHEET_RULES,
  'accessibility_not_checked',
] as const

/** mixed_types: a numeric column has this many cells at least, its stray text this share of them */
const MIXED_MIN_CELLS = 5
const MIXED_MIN_SHARE = 0.05

const PX_PER_CHAR = 7
/** column padding Excel adds around the digits */
const CELL_PADDING_PX = 5
const LIST_CAP = 20

interface Cell {
  ref: string
  column: number
  row: number
  styleIndex: number
  type: string | undefined
  formula: string | undefined
  hasFormula: boolean
  value: string | undefined
  inline: string | undefined
}

interface Xf {
  numFmtId: number
  fontId: number
  wrap: boolean
  /** quotePrefix="1": the cell's text is kept as typed (Excel's leading apostrophe) */
  quotePrefix: boolean
}

interface Styles {
  numFmts: Map<number, string>
  fontSizes: number[]
  xfs: Xf[]
}

interface SheetXml {
  name: string
  path: string
  xml: string
}

/**
 * The engine's results for formula cells the file stores no result for, keyed `row|column`
 * (0-based); `undefined` where the engine cannot compute it (a function it lacks, a formula
 * it cannot parse, a workbook with array formulas).
 */
type ComputeCells = (
  cellsBySheet: ReadonlyMap<string, readonly { row: number; column: number }[]>,
) => Promise<Map<string, Map<string, { isError: boolean; formatted: string } | undefined>>>

/** What the accessibility check reads of a sheet's cells: those with a content and a style. */
export interface StyledCells {
  cells: { row: number; column: number; styleIndex: number; value: unknown }[]
  /** where conditional formats apply */
  ruled: RangeBounds[]
}

interface WorkbookCheck {
  issues: IssueDraft[]
  sheets: string[]
  styled: Map<string, StyledCells>
}

function styledCells(xml: string, cells: readonly Cell[]): StyledCells {
  const rules = xml.matchAll(
    /<conditionalFormatting\b[^>]*?\bsqref="([^"]*)"|<xm:sqref>([^<]*)<\/xm:sqref>/g,
  )
  return {
    cells: cells
      .filter((c) => c.styleIndex > 0 && (c.value || c.inline))
      .map(({ row, column, styleIndex, type, value }) => ({
        row,
        column,
        styleIndex,
        value: type === undefined || type === 'n' ? Number(value) : value,
      })),
    ruled: [...rules].flatMap((rule) => areasOf(rule[1] ?? rule[2]!)),
  }
}

export async function checkWorkbook(
  bytes: Uint8Array,
  compute?: ComputeCells,
): Promise<WorkbookCheck> {
  // the entries it reads, without a CRC pass over every picture (Codex review 15)
  const { source: entries } = workbookPackage(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  )
  const parts = await workbookParts(entries, { read: true })
  const text = async (path: string) => {
    const entry = parts.entry(path)
    return entry === undefined ? '' : entries.readText(entry)
  }
  const workbook = await text(parts.workbook)
  const sheets: SheetXml[] = []
  for (const name of parts.names) {
    const path = parts.sheets.get(name)
    if (path) sheets.push({ name, path, xml: await text(path) })
  }
  const names = sheets.map((s) => s.name)
  const styles = parseStyles(await text('xl/styles.xml'))
  const shared = sharedStringTexts(await text('xl/sharedStrings.xml'), unescapeXml)
  const date1904 = workbookDate1904(workbook)
  const issues: IssueDraft[] = []
  const styled = new Map<string, StyledCells>()

  // a written workbook stores no formula results (spreadsheet.md, Formula results in the
  // saved file): the engine computes them for the check, every sheet in one opening
  const uncached = new Map<string, { row: number; column: number }[]>()
  if (compute)
    for (const sheet of sheets) {
      const cells = parseCells(sheet.xml)
        .filter((c) => c.hasFormula && c.value === undefined)
        .map(({ row, column }) => ({ row, column }))
      if (cells.length) uncached.set(sheet.name, cells)
    }
  const computedBySheet = compute && uncached.size ? await compute(uncached) : undefined
  for (const sheet of sheets) {
    const cells = parseCells(sheet.xml)
    styled.set(sheet.name, styledCells(sheet.xml, cells))
    const computed = computedBySheet?.get(sheet.name)
    checkFormulas(sheet.name, cells, names, issues, computed)
    checkOverflow(sheet, cells, styles, shared, date1904, issues)
    checkPlaceholders(sheet.name, cells, shared, issues)
    checkDataTypes(sheet.name, cells, shared, styles, issues)
    checkRulesFormulas(sheet, names, issues)
  }
  checkDefinedNames(workbook, names, issues)
  const refusal = await packageRefusal(entries)
  if (refusal)
    issues.push({
      code: 'broken_package',
      level: 'warning',
      path: parts.workbook,
      message: `no cell value can be changed in this workbook: ${refusal}`,
    })
  // the small parts only: a worksheet can be very large
  for (const path of await entries.paths()) {
    if (!/^xl\/(?:tables|drawings|charts)\/[^/]+\.xml$/.test(path)) continue
    const utf8 = await entries.readText(path)
    const xml = utf8.includes('\0') ? utf16Text(bytes, path) : utf8
    if (xml === undefined) continue
    if (!isWellFormed(xml))
      issues.push({
        code: 'broken_xml',
        level: 'error',
        path,
        message: `${path} is not well-formed XML; Excel will offer to repair the workbook`,
      })
    else if (/\/chart\d*\.xml$/.test(path)) checkChart(path, xml, sheets, issues)
  }
  return { issues, sheets: names, styled }
}

/** A UTF-16 part, which Office reads; the package reader decodes every part as UTF-8.
 * Undefined for an entry the package reader renamed. */
function utf16Text(bytes: Uint8Array, path: string): string | undefined {
  const part = unzipSync(bytes, { filter: (file) => file.name === path })[path]
  if (!part) return undefined
  const bigEndian = part[0] === 0xfe || part[0] === 0
  return new TextDecoder(bigEndian ? 'utf-16be' : 'utf-16le').decode(part)
}

/** What `readXmlTags` lets pass and Excel does not: anything but one root, a raw `&`. A
 * doctype counts as text outside the root, since an Office file may not have one. */
function isWellFormed(xml: string): boolean {
  const plain = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>/g, (part) =>
    part.startsWith('<![') ? 'x' : '',
  )
  const tags = readXmlTags(plain)
  const [first] = tags ?? []
  const last = tags?.at(-1)
  return (
    first !== undefined &&
    last !== undefined &&
    tags!.filter((tag) => tag.kind === 'start' && tag.depth === 0).length === 1 &&
    (plain.slice(0, first.start) + plain.slice(last.end)).trim() === '' &&
    !/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(plain)
  )
}

// ── parsing ────────────────────────────────────────────────────────────

function parseStyles(xml: string): Styles {
  const numFmts = stylesNumberFormats(xml)
  const fontSizes: number[] = []
  const fonts = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(xml)?.[1] ?? ''
  for (const m of fonts.matchAll(/<font\b[^>]*(?:\/>|>([\s\S]*?)<\/font>)/g)) {
    fontSizes.push(Number(/<sz\b[^>]*\bval="([\d.]+)"/.exec(m[1] ?? '')?.[1] ?? 11))
  }
  const xfs: Xf[] = []
  const cellXfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? ''
  for (const m of cellXfs.matchAll(/<xf\b([^>]*)(?:\/>|>([\s\S]*?)<\/xf>)/g)) {
    xfs.push({
      numFmtId: Number(/\bnumFmtId="(\d+)"/.exec(m[1]!)?.[1] ?? 0),
      fontId: Number(/\bfontId="(\d+)"/.exec(m[1]!)?.[1] ?? 0),
      wrap: /<alignment\b[^>]*\bwrapText="(?:1|true)"/.test(m[2] ?? ''),
      quotePrefix: /\bquotePrefix="(?:1|true)"/.test(m[1]!),
    })
  }
  return { numFmts, fontSizes, xfs }
}

function parseCells(xml: string): Cell[] {
  const cells: Cell[] = []
  const data = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1] ?? ''
  for (const m of data.matchAll(/<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1]!
    const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1]
    if (!ref) continue
    const body = m[3] ?? ''
    const f = /<f\b([^>]*)(?:\/>|>([\s\S]*?)<\/f>)/.exec(body)
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1]
    const is = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1]
    const bounds = parseRange(ref)
    cells.push({
      ref,
      column: bounds.startColumn,
      row: bounds.startRow,
      styleIndex: Number(/\bs="(\d+)"/.exec(attrs)?.[1] ?? 0),
      type: /\bt="([^"]+)"/.exec(attrs)?.[1],
      formula: f?.[2] !== undefined ? unescapeXml(f[2]) : undefined,
      hasFormula: f !== null,
      value: v === undefined ? undefined : unescapeXml(v),
      inline: is === undefined ? undefined : cellStringText(is, unescapeXml),
    })
  }
  return cells
}

// ── formulas ───────────────────────────────────────────────────────────

/** Sheet qualifiers of every A1 reference in a formula, string literals skipped. */
function sheetQualifiers(formula: string): string[] {
  const out: string[] = []
  formula.split('"').forEach((segment, index) => {
    if (index % 2 === 1) return
    for (const m of segment.matchAll(FORMULA_REFERENCE_PATTERN)) {
      if (m[2] !== undefined) out.push(m[2])
    }
  })
  return out
}

/**
 * `[1]Sheet1!A1`, `'[Book.xlsx]Sheet 1'!A1` and `'C:\\path\\[Book.xlsx]Sheet'!A1` point at another
 * workbook, not a local sheet; Excel forbids `[` in sheet names, so any qualifier holding one is external.
 * The quoted form matches one quote-delimited token (no `'` or `!` inside), so it cannot start at the
 * closing quote of an earlier local qualifier and run on to a later external one.
 */
const EXTERNAL_REF = /'[^'!]*\[[^'!]*'!|\[\d+\][^!\s(),]*!/g

function missingSheets(formula: string, names: readonly string[]): string[] {
  const missing = new Set<string>()
  for (const q of sheetQualifiers(formula.replace(EXTERNAL_REF, ''))) {
    if (!names.some((n) => sameSheet(q, n))) missing.add(q)
  }
  return [...missing]
}

/** Excel compares sheet names case-insensitively. */
function sameSheet(qualifier: string, name: string): boolean {
  return qualifierMatches(qualifier.toLowerCase(), name.toLowerCase())
}

/** Whether a formula is arithmetic on number and text literals alone (no cell, name or function). */
function literalArithmetic(formula: string): boolean {
  const bare = formula.replace(/"(?:[^"]|"")*"/g, '0').replace(/\d*\.?\d+E[+-]?\d+/gi, '0')
  return bare.trim() !== '' && !/[A-Za-z_$!:#[\]{}\\@']/.test(bare)
}

function checkFormulas(
  sheet: string,
  cells: Cell[],
  names: readonly string[],
  issues: IssueDraft[],
  computed?: ReadonlyMap<string, { isError: boolean; formatted: string } | undefined>,
): void {
  const unevaluated: string[] = []
  for (const c of cells) {
    if (!c.hasFormula) continue
    const at = `${sheet}!${c.ref}`
    const result = c.value === undefined ? computed?.get(`${c.row}|${c.column}`) : undefined
    const stored = c.type === 'e' && c.value ? c.value : undefined
    const error = stored ?? (result?.isError ? result.formatted : undefined)
    if (error) {
      // a stored error is Excel's, and so is one of arithmetic on literals alone (=1/0); an
      // error the local engine computes from cells, names or functions is a warning, as
      // the engine is not Excel (docs/spec/ai.md)
      const certain = stored !== undefined || literalArithmetic(c.formula ?? '')
      issues.push({
        code: 'formula_error',
        level: certain ? 'error' : 'warning',
        path: at,
        sheet,
        cell: c.ref,
        message: certain
          ? `formula evaluates to ${error}`
          : `the local engine computes ${error} for this formula; Excel may compute a result`,
        ...(c.formula ? { context: `=${excerpt(c.formula)}` } : {}),
      })
    } else if (c.value === undefined && !result) {
      unevaluated.push(c.ref)
    }
    if (c.formula) {
      for (const q of missingSheets(c.formula, names)) {
        issues.push({
          code: 'missing_sheet_ref',
          level: 'error',
          path: at,
          sheet,
          cell: c.ref,
          message: `formula references a sheet that does not exist: ${q}`,
          context: `=${excerpt(c.formula)}`,
        })
      }
    }
  }
  if (unevaluated.length) {
    issues.push({
      code: 'formula_not_evaluated',
      level: 'warning',
      path: `${sheet}!${unevaluated[0]}`,
      sheet,
      cell: unevaluated[0]!,
      message: `${unevaluated.length} formula(s) have no cached value; Excel computes them on open, readers without a calc engine see empty cells`,
      context: listCells(unevaluated),
    })
  }
}

function listCells(refs: readonly string[]): string {
  return refs.length > LIST_CAP
    ? `${refs.slice(0, LIST_CAP).join(', ')} … (${refs.length} cells)`
    : refs.join(', ')
}

/** Conditional-format and data-validation formulas live outside sheetData. */
function checkRulesFormulas(sheet: SheetXml, names: readonly string[], issues: IssueDraft[]): void {
  const cf = (sheet.xml.match(/<conditionalFormatting\b/g) ?? []).length
  const dv = (sheet.xml.match(/<dataValidation\b/g) ?? []).length
  if (cf || dv) {
    issues.push({
      code: 'rules_present',
      level: 'info',
      path: sheet.name,
      sheet: sheet.name,
      message: `${cf} conditional format(s), ${dv} data validation(s) already on the sheet; addConditionalFormat and setDataValidation add to them (clearConditionalFormats starts over)`,
    })
  }
  for (const m of sheet.xml.matchAll(
    /<(?:cfRule|dataValidation)\b[^>]*\bsqref="([^"]*)"[^>]*>([\s\S]*?)<\/(?:cfRule|dataValidation)>|<conditionalFormatting\b[^>]*\bsqref="([^"]*)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g,
  )) {
    const range = m[1] ?? m[3] ?? ''
    const body = m[2] ?? m[4] ?? ''
    for (const f of body.matchAll(
      /<(?:formula|formula1|formula2)\b[^>]*>([\s\S]*?)<\/(?:formula|formula1|formula2)>/g,
    )) {
      const formula = unescapeXml(f[1]!)
      for (const q of missingSheets(formula, names)) {
        issues.push({
          code: 'missing_sheet_ref',
          level: 'error',
          path: `${sheet.name}!${range}`,
          sheet: sheet.name,
          range,
          message: `rule formula references a sheet that does not exist: ${q}`,
          context: `=${excerpt(formula)}`,
        })
      }
    }
  }
}

function checkDefinedNames(workbook: string, names: readonly string[], issues: IssueDraft[]): void {
  for (const m of workbook.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)) {
    const name = unescapeXml(/\bname="([^"]*)"/.exec(m[1]!)?.[1] ?? '')
    const formula = unescapeXml(m[2]!)
    if (!name) continue
    const path = `definedName ${name}`
    if (/#REF!/.test(formula)) {
      issues.push({
        code: 'defined_name_broken',
        level: 'error',
        path,
        message: `defined name ${name} points at deleted cells`,
        context: `=${excerpt(formula)}`,
        suggest: { op: 'deleteDefinedName', name },
      })
      continue
    }
    for (const q of missingSheets(formula, names)) {
      issues.push({
        code: 'missing_sheet_ref',
        level: 'error',
        path,
        message: `defined name ${name} references a sheet that does not exist: ${q}`,
        context: `=${excerpt(formula)}`,
      })
    }
  }
}

// ── charts ─────────────────────────────────────────────────────────────

function checkChart(path: string, xml: string, sheets: SheetXml[], issues: IssueDraft[]): void {
  const part = path.replace(/^xl\//, '')
  const seen = new Set<string>()
  for (const m of xml.matchAll(/<c:f>([\s\S]*?)<\/c:f>/g)) {
    const ref = unescapeXml(m[1]!).trim()
    if (seen.has(ref)) continue
    seen.add(ref)
    const split = splitSheetRef(ref)
    if (!split || split.sheetName.includes('[')) continue
    const sheet = sheets.find((s) => s.name.toLowerCase() === split.sheetName.toLowerCase())
    if (!sheet) {
      issues.push({
        code: 'chart_ref',
        level: 'error',
        path: part,
        part: path,
        message: `chart series references a sheet that does not exist: ${split.sheetName}`,
        context: ref,
      })
      continue
    }
    const dim = /<dimension\b[^>]*\bref="([^"]+)"/.exec(sheet.xml)?.[1]
    if (!dim) continue
    try {
      const used = parseRange(dim)
      const area = parseRange(split.range)
      const disjoint =
        area.startRow > used.endRow ||
        area.endRow < used.startRow ||
        area.startColumn > used.endColumn ||
        area.endColumn < used.startColumn
      const beyond =
        area.endRow > used.endRow ||
        area.endColumn > used.endColumn ||
        area.startRow < used.startRow ||
        area.startColumn < used.startColumn
      if (!disjoint && !beyond) continue
      issues.push({
        code: 'chart_ref',
        level: 'warning',
        path: part,
        part: path,
        message: disjoint
          ? `chart series range lies outside the used range of ${split.sheetName} (${dim}); the series plots empty`
          : `chart series range extends beyond the used range of ${split.sheetName} (${dim}); the cells outside it plot empty`,
        context: ref,
      })
    } catch {
      // whole-row/column refs are not chart series ranges
    }
  }
}

// ── grid text ──────────────────────────────────────────────────────────

interface ColumnWidths {
  defaultPx: number
  byColumn: Map<number, { px: number; hidden: boolean }>
}

function parseColumnWidths(xml: string): ColumnWidths {
  const fmt = /<sheetFormatPr\b([^>]*)\/?>/.exec(xml)?.[1] ?? ''
  const defaultChars =
    Number(/\bdefaultColWidth="([\d.]+)"/.exec(fmt)?.[1]) ||
    (Number(/\bbaseColWidth="(\d+)"/.exec(fmt)?.[1]) || 8) + 0.43
  const byColumn = new Map<number, { px: number; hidden: boolean }>()
  for (const m of xml.matchAll(/<col\b([^>]*)\/?>/g)) {
    const a = m[1]!
    const min = Number(/\bmin="(\d+)"/.exec(a)?.[1])
    const max = Number(/\bmax="(\d+)"/.exec(a)?.[1])
    if (!min || !max) continue
    const width = Number(/\bwidth="([\d.]+)"/.exec(a)?.[1])
    const hidden = /\bhidden="(?:1|true)"/.test(a)
    for (let c = min; c <= Math.min(max, min + 2000); c++) {
      byColumn.set(c - 1, {
        px: charsToPx(Number.isFinite(width) && width > 0 ? width : defaultChars),
        hidden,
      })
    }
  }
  return { defaultPx: charsToPx(defaultChars), byColumn }
}

function charsToPx(chars: number): number {
  return Math.round(chars * PX_PER_CHAR + CELL_PADDING_PX)
}

function columnLabel(index: number): string {
  let label = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(64 + ((n - 1) % 26) + 1) + label
  }
  return label
}

function checkOverflow(
  sheet: SheetXml,
  cells: Cell[],
  styles: Styles,
  shared: readonly string[],
  date1904: boolean,
  issues: IssueDraft[],
): void {
  const widths = parseColumnWidths(sheet.xml)
  const hiddenRows = new Set<number>()
  for (const m of sheet.xml.matchAll(/<row\b([^>]*)>/g)) {
    if (!/\bhidden="(?:1|true)"/.test(m[1]!)) continue
    const r = /\br="(\d+)"/.exec(m[1]!)?.[1]
    if (r !== undefined) hiddenRows.add(Number(r) - 1)
  }
  const merged = new Set<string>()
  for (const m of sheet.xml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g)) {
    const r = parseRange(m[1]!)
    for (let row = r.startRow; row <= r.endRow; row++) {
      for (let col = r.startColumn; col <= r.endColumn; col++) merged.add(`${row}:${col}`)
    }
  }
  const worst = new Map<number, { cell: string; text: string; needPx: number; count: number }>()
  for (const c of cells) {
    if (c.type && c.type !== 'n') continue
    if (c.value === undefined || c.value === '' || merged.has(`${c.row}:${c.column}`)) continue
    if (hiddenRows.has(c.row)) continue
    const number = Number(c.value)
    if (!Number.isFinite(number)) continue
    const xf = styles.xfs[c.styleIndex] ?? styles.xfs[0]
    if (xf?.wrap) continue
    const column = widths.byColumn.get(c.column)
    if (column?.hidden) continue
    const availablePx = (column?.px ?? widths.defaultPx) - CELL_PADDING_PX
    const numFmtId = xf?.numFmtId ?? 0
    const format = styles.numFmts.get(numFmtId) ?? builtinNumberFormat(numFmtId)
    const sizePt = styles.fontSizes[xf?.fontId ?? 0] ?? 11
    // General shrinks decimals to fit; only the integer part is fixed
    const text =
      format === undefined || format === 'General'
        ? generalIntegerText(number)
        : displayText(number, format, date1904)
    const needPx = textWidthPx(text, sizePt)
    if (needPx <= availablePx + PX_PER_CHAR / 2) continue
    const entry = worst.get(c.column)
    if (!entry) worst.set(c.column, { cell: c.ref, text, needPx, count: 1 })
    else {
      entry.count++
      if (needPx > entry.needPx) Object.assign(entry, { cell: c.ref, text, needPx })
    }
  }
  for (const [col, entry] of worst) {
    const letter = columnLabel(col)
    const widthPx = (widths.byColumn.get(col)?.px ?? widths.defaultPx) - CELL_PADDING_PX
    const suggested = Math.ceil(entry.needPx) + PX_PER_CHAR
    issues.push({
      code: 'number_overflow',
      level: 'warning',
      path: `${sheet.name}!${letter}:${letter}`,
      sheet: sheet.name,
      range: `${letter}:${letter}`,
      cell: entry.cell,
      message: `${entry.count} numeric cell(s) in column ${letter} show ### (e.g. ${entry.cell} "${entry.text}" needs about ${Math.ceil(entry.needPx)} px, the column is ${widthPx} px)`,
      suggest: { op: 'setColWidth', sheet: sheet.name, column: letter, widthPx: suggested },
    })
  }
}

function generalIntegerText(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e11) return value < 0 ? '-1.00000E+11' : '1.00000E+11'
  return String(Math.trunc(value))
}

// ── text ───────────────────────────────────────────────────────────────

function checkPlaceholders(
  sheet: string,
  cells: Cell[],
  shared: readonly string[],
  issues: IssueDraft[],
): void {
  const hits: { ref: string; text: string }[] = []
  for (const c of cells) {
    const text =
      c.type === 's' && c.value !== undefined
        ? shared[Number(c.value)]
        : c.type === 'inlineStr'
          ? c.inline
          : c.type === 'str'
            ? c.value
            : undefined
    if (text && PLACEHOLDER.test(text)) hits.push({ ref: c.ref, text })
  }
  if (!hits.length) return
  issues.push({
    code: 'unresolved_placeholder',
    level: 'warning',
    path: `${sheet}!${hits[0]!.ref}`,
    sheet,
    cell: hits[0]!.ref,
    message: `${hits.length} cell(s) contain placeholder text (template keys, TODO/TBD, lorem ipsum)`,
    context: listCells(hits.map((h) => `${h.ref} "${excerpt(h.text, 40)}"`)),
  })
}

// ── data types ─────────────────────────────────────────────────────────

/** a cell's text when it holds text (a formula's text result included), else undefined */
function cellText(c: Cell, shared: readonly string[]): string | undefined {
  if (c.type === 's' && c.value !== undefined) return shared[Number(c.value)]
  if (c.type === 'inlineStr') return c.inline
  if (c.type === 'str') return c.value
  return undefined
}

/** number, text or nothing (blank, boolean, error) for the column type checks */
function cellKind(c: Cell, shared: readonly string[]): 'number' | 'text' | undefined {
  const text = cellText(c, shared)
  if (text !== undefined) return text.trim() ? 'text' : undefined
  if (c.type === 'b' || c.type === 'e' || c.value === undefined || c.value === '') return undefined
  return 'number'
}

/**
 * mixed_types: a data column under a text header holding numbers and text; text_numbers: typed
 * text a CSV import would read as a number (docs/spec/ai.md, Checks for scripts and CI).
 */
function checkDataTypes(
  sheet: string,
  cells: Cell[],
  shared: readonly string[],
  styles: Styles,
  issues: IssueDraft[],
): void {
  const filled = cells.filter((c) => cellKind(c, shared) !== undefined)
  if (!filled.length) return
  // the header row: the first row with two filled cells (title rows above it are skipped)
  const perRow = new Map<number, number>()
  for (const c of filled) perRow.set(c.row, (perRow.get(c.row) ?? 0) + 1)
  const rowsInOrder = [...perRow.keys()].sort((a, b) => a - b)
  const headerRow = rowsInOrder.find((r) => perRow.get(r)! >= 2) ?? rowsInOrder[0]!
  const columns = new Map<string, Cell[]>()
  const headers = new Map<string, Cell>()
  const textNumbers: { ref: string; text: string }[] = []
  for (const c of filled) {
    if (c.row < headerRow) continue
    const col = c.ref.replace(/\d+$/, '')
    if (c.row === headerRow) {
      headers.set(col, c)
      continue
    }
    const list = columns.get(col)
    if (list) list.push(c)
    else columns.set(col, [c])
    const text = c.type === 's' || c.type === 'inlineStr' ? cellText(c, shared)?.trim() : undefined
    if (text && !c.hasFormula && isNumericCell(text) && !keptAsText(styles, c.styleIndex))
      textNumbers.push({ ref: c.ref, text })
  }
  for (const [col, list] of columns) {
    const header = headers.get(col)
    if (!header || cellKind(header, shared) !== 'text') continue
    let numbers = 0
    let first = Infinity
    let last = -Infinity
    for (const cell of list) {
      if (cellKind(cell, shared) !== 'number') continue
      numbers++
      first = Math.min(first, cell.row)
      last = Math.max(last, cell.row)
    }
    if (!numbers) continue
    // a stray: text between the column's numbers, in a row with other data (a section label
    // has its row to itself, a repeated header row says the header again; a sub-header above
    // the numbers and footnotes below them are not data)
    const title = cellText(header, shared)?.trim()
    const strays = list.filter(
      (c) =>
        cellKind(c, shared) === 'text' &&
        c.row > first &&
        c.row < last &&
        perRow.get(c.row)! >= 2 &&
        cellText(c, shared)?.trim() !== title,
    )
    const count = numbers + strays.length
    if (
      count < MIXED_MIN_CELLS ||
      strays.length > numbers ||
      strays.length / count < MIXED_MIN_SHARE
    )
      continue
    const range = `${col}${first + 1}:${col}${last + 1}`
    issues.push({
      code: 'mixed_types',
      level: 'warning',
      path: `${sheet}!${range}`,
      sheet,
      range,
      message: `column ${col} (${excerpt(cellText(header, shared) ?? '', 30)}) mixes ${numbers} number(s) and ${strays.length} text cell(s); sums, sorts and filters treat the text apart`,
      context: listCells(strays.map((c) => `${c.ref} "${excerpt(cellText(c, shared) ?? '', 30)}"`)),
    })
  }
  if (textNumbers.length) {
    issues.push({
      code: 'text_numbers',
      level: 'warning',
      path: `${sheet}!${textNumbers[0]!.ref}`,
      sheet,
      cell: textNumbers[0]!.ref,
      message: `${textNumbers.length} cell(s) hold a number stored as text; sums and formulas skip them (codes with leading zeros, Text-formatted and quote-prefixed cells are left alone)`,
      context: listCells(textNumbers.map((t) => `${t.ref} "${excerpt(t.text, 30)}"`)),
    })
  }
}

/** the Text number format (@) or the quote prefix: Excel's own ways of keeping a typed number as text */
function keptAsText(styles: Styles, styleIndex: number): boolean {
  const xf = styles.xfs[styleIndex]
  if (!xf) return false
  return xf.quotePrefix || xf.numFmtId === 49 || styles.numFmts.get(xf.numFmtId) === '@'
}
