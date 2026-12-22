// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// CSV → minimal xlsx conversion for the open-file path. Values only: cells
/// that look like plain numbers become numeric, everything else stays text
/// (leading zeros survive). The converted file is a fresh workbook.

import JSZip from 'jszip'
import { Buffer } from 'buffer'

import { encodeXlsxEscapes } from './xlsx-escapes'
import { DEFAULT_THEME_XML } from './xlsx-default-theme'
import { MINIMAL_STYLESHEET_XML } from './xlsx-default-styles'
import { validateSheetName } from './xlsx-sheets'
import { decodeText, detectLegacyEncoding } from '@gladoffice/platform/text-legacy'
import { decodeTextAs } from '@gladoffice/platform/text'

/** Excel's sheet bounds; anything past them cannot land in a workbook anyway. */
export const MAX_CSV_ROWS = 1_048_576
export const MAX_CSV_COLS = 16_384

/**
 * Decodes CSV bytes with the platform's text reader (BOM, strict UTF-8, UTF-16 without
 * a BOM, then the legacy encodings Excel writes, scored). `preferred` (from the UI
 * language) breaks the ties those encodings produce: GBK and Shift_JIS both decode the
 * same bytes to plausible-looking but different CJK. Bytes the reader calls binary are
 * still decoded, with the most plausible encoding.
 */
export function decodeCsvBuffer(bytes: Uint8Array, preferred?: string): string {
  return (
    decodeText(bytes, preferred)?.text ??
    decodeTextAs(bytes, detectLegacyEncoding(bytes, preferred)).text
  )
}

/// Excel's own hint line: a first line of exactly `sep=<char>` names the
/// delimiter and is not data. Excel writes it for CSV exports in locales
/// that use ";" and honours it on open.
const SEP_DECLARATION = /^\uFEFF?sep=(.)(?:\r\n|\r|\n)/i

export function splitSepDeclaration(text: string): { text: string; delimiter?: string } {
  const match = SEP_DECLARATION.exec(text)
  if (!match) return { text }
  return { text: text.slice(match[0].length), delimiter: match[1]! }
}

/** The CLI's `--delimiter` names; `auto` (none) is the delimiter rule. */
export const DELIMITER_CHOICES = { comma: ',', semicolon: ';', tab: '\t' } as const
/** The CLI's `--decimal` names; `auto` (none) is the Region's decimal. */
export const DECIMAL_CHOICES = { point: '.', comma: ',' } as const

/** A CSV open chosen by hand (spreadsheet.md, CSV delimiter and CSV decimal separator). */
export interface CsvChoice {
  delimiter?: string | undefined
  decimal?: string | undefined
}

/**
 * What the delimiter rule found; an ambiguous file's other reading is `alternative`, and
 * `commaDecimals` a semicolon file whose commas read as decimals where the region's do not.
 */
export interface CsvDelimiter {
  delimiter: string
  ambiguous: boolean
  alternative?: string
  commaDecimals?: true
}

const isDigit = (character: string | undefined): boolean =>
  character !== undefined && character >= '0' && character <= '9'

/// The delimiter rule without the prose guard (docs/spec/editors/spreadsheet.md, CSV
/// delimiter), as the engine's `sniff` in csv_import.rs; the shared case table keeps them in step.
function sniff(input: string, decimalComma: boolean): CsvDelimiter {
  const { text, delimiter } = splitSepDeclaration(input)
  // a declared semicolon still looks for comma decimals
  if (delimiter !== undefined && delimiter !== ';') return { delimiter, ambiguous: false }
  const lines = text
    .slice(0, 64 * 1024)
    // a lone CR ends a row too, as in parseCsv
    .split(/\r\n?|\n/)
    .filter((line) => line !== '')
    .slice(0, 20)
  let tabLines = 0
  let semicolonLines = 0
  let commaLines = 0
  let digitCommas = true
  let manyCommas = false
  let records = 0
  // Quote state carries across lines: a quoted field may span line breaks, its delimiters
  // never count, and its lines are one record.
  let quoted = false
  let tabs = 0
  let semicolons = 0
  let commas = 0
  const endRecord = () => {
    if (commas > 1) manyCommas = true
    if (tabs > 0) tabLines += 1
    if (semicolons > 0) semicolonLines += 1
    if (commas > 0) commaLines += 1
    records += 1
    tabs = semicolons = commas = 0
  }
  for (const [at, line] of lines.entries()) {
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index]
      if (character === '"') {
        // An escaped quote ("") stays inside the quoted field; only a lone
        // quote toggles quoting, mirroring parseCsv below.
        if (quoted && line[index + 1] === '"') index += 1
        else quoted = !quoted
      } else if (quoted) continue
      else if (character === '\t') tabs += 1
      else if (character === ';') semicolons += 1
      else if (character === ',') {
        commas += 1
        if (!isDigit(line[index - 1]) || !isDigit(line[index + 1])) digitCommas = false
      }
    }
    if (!quoted || at === lines.length - 1) endRecord()
  }
  const onMostLines = (count: number) => count > 0 && count * 2 >= records && count >= commaLines
  // a point region reads `1,5;2,25` as text: the open offers comma decimals
  const offer = !decimalComma && commaLines > 0 && digitCommas
  const semicolon: CsvDelimiter = {
    delimiter: ';',
    ambiguous: false,
    ...(offer ? { commaDecimals: true as const } : {}),
  }
  if (delimiter !== undefined) return semicolon
  if (onMostLines(tabLines)) return { delimiter: '\t', ambiguous: false }
  if (onMostLines(semicolonLines)) return semicolon
  // only where the decimal is a comma can the other reading hold numbers; Excel's list
  // separator there keeps one column of decimals
  if (decimalComma && commaLines > 0 && digitCommas && !manyCommas)
    return { delimiter: ';', ambiguous: true, alternative: ',' }
  return { delimiter: ',', ambiguous: false }
}

/// The delimiter rule before the prose guard; `decimalComma`: the region's decimal is a comma.
export function sniffDelimiter(input: string, decimalComma = false): string {
  return sniff(input, decimalComma).delimiter
}

/// `keepBreaks`: a CR in a quoted field stays, where a cell takes every line break as LF.
export function parseCsv(
  input: string,
  delimiter = sniffDelimiter(input),
  keepBreaks = false,
): string[][] {
  const stripped = splitSepDeclaration(input).text
  const text = stripped.startsWith('﻿') ? stripped.slice(1) : stripped
  const rows: string[][] = []
  const fail = (msg: string): never => {
    throw new Error(`CSV import rejected: ${msg}`)
  }
  let row: string[] = []
  let field = ''
  const pushField = (): void => {
    row.push(field)
    if (row.length > MAX_CSV_COLS) fail(`too many columns (cap ${MAX_CSV_COLS})`)
    field = ''
  }
  const pushRow = (): void => {
    rows.push(row)
    if (rows.length > MAX_CSV_ROWS) fail(`too many rows (cap ${MAX_CSV_ROWS})`)
    row = []
  }
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else if (character === '\r' && !keepBreaks) {
        if (text[index + 1] === '\n') index += 1
        field += '\n'
      } else {
        field += character
      }
      continue
    }
    if (character === '"' && field === '') {
      quoted = true
    } else if (character === delimiter) {
      pushField()
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      pushField()
      pushRow()
    } else {
      field += character
    }
  }
  if (field !== '' || row.length > 0) {
    pushField()
    pushRow()
  }
  // A trailing newline produces one empty row — drop it.
  while (rows.length > 0 && rows[rows.length - 1]?.every((cell) => cell === '')) rows.pop()
  return rows
}

/// Plain decimal numbers only (".5", "1." and "-.5" count, as in Excel); leading
/// zeros ("007") and a "+" sign ("+86") stay text so codes and phone numbers
/// survive the import. Integers past Excel's 15-digit precision stay text too,
/// so long IDs are not corrupted on open.
export function isNumericCell(value: string): boolean {
  if (!/^-?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value))
    return false
  if (!/[.eE]/.test(value) && value.replace(/^-/, '').length > 15) return false
  return Number.isFinite(Number(value))
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function columnLabel(column: number): string {
  let label = ''
  let remaining = column + 1
  while (remaining > 0) {
    remaining -= 1
    label = String.fromCharCode(65 + (remaining % 26)) + label
    remaining = Math.floor(remaining / 26)
  }
  return label
}

/**
 * Text cells go to `sharedStrings` (each distinct text once, in order of first use) and
 * the cell holds its index: inline strings would grow a sheet of a few hundred thousand
 * rows past the engine's 64 MiB part limit.
 */
export function buildWorksheetXml(
  rows: readonly (readonly string[])[],
  sharedStrings: Map<string, number> = new Map(),
): string {
  const lines: string[] = []
  let maxColumns = 1
  rows.forEach((row, rowIndex) => {
    const cells: string[] = []
    row.forEach((value, columnIndex) => {
      if (value === '') return
      maxColumns = Math.max(maxColumns, columnIndex + 1)
      const reference = `${columnLabel(columnIndex)}${rowIndex + 1}`
      if (isNumericCell(value)) {
        cells.push(`<c r="${reference}"><v>${Number(value)}</v></c>`)
        return
      }
      let index = sharedStrings.get(value)
      if (index === undefined) {
        index = sharedStrings.size
        sharedStrings.set(value, index)
      }
      cells.push(`<c r="${reference}" t="s"><v>${index}</v></c>`)
    })
    if (cells.length > 0) lines.push(`<row r="${rowIndex + 1}">${cells.join('')}</row>`)
  })
  const dimension = `A1:${columnLabel(maxColumns - 1)}${Math.max(rows.length, 1)}`
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="${dimension}"/><sheetData>${lines.join('')}</sheetData></worksheet>`
  )
}

/** the shared strings part for the texts `buildWorksheetXml` collected, in index order */
export function buildSharedStringsXml(sharedStrings: ReadonlyMap<string, number>): string {
  const items: string[] = []
  for (const text of sharedStrings.keys())
    items.push(`<si><t xml:space="preserve">${escapeXml(encodeXlsxEscapes(text))}</t></si>`)
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    `count="${items.length}" uniqueCount="${items.length}">${items.join('')}</sst>`
  )
}

export async function csvToXlsxBuffer(csvText: string, sheetName = 'Sheet1'): Promise<Buffer> {
  const { rows } = parseCsvAuto(csvText)
  if (rows.length === 0) throw new Error('The CSV file has no data rows.')
  return xlsxBufferFromRows(rows, sheetName)
}

/**
 * Open-path conversion. `delimiter` pins the split for callers that already
 * know the format (a .tsv); leaving it unset lets the sniffer and its
 * prose-shatter guard decide, which is right for a bare .csv but unreliable
 * for a tab-delimited file whose fields hold enough commas to out-count tabs.
 */
export async function csvToXlsxBufferForOpen(
  csvText: string,
  sheetName = 'Sheet1',
  delimiter?: string,
): Promise<{ buffer: Buffer; empty: boolean }> {
  const rows = delimiter === undefined ? parseCsvAuto(csvText).rows : parseCsv(csvText, delimiter)
  return { buffer: await xlsxBufferFromRows(rows, sheetName), empty: rows.length === 0 }
}

/**
 * Delimiter for the open-file path. The sniffer counts raw occurrences, so a
 * single-column prose file whose notes hold more semicolons/tabs than commas
 * ("hello; world") mis-sniffs and shatters into phantom columns — the same
 * trap sheetCsvToXlsxBuffer avoids by pinning comma for the AI grid path.
 * Guard: when the sniffed delimiter opens a single-field header row, the
 * body rows do not agree on a field count, and a comma parse stays
 * single-column throughout, the file is prose, not delimited data — keep it
 * one column. A genuine table keeps its delimiter: multi-field header, or a
 * title row over body rows that mostly share the same width (a comma-free
 * `;`/tab table must not collapse just because its first line is a title).
 * A `sep=` line is Excel's own declaration and skips the guard.
 */
export function resolveImportDelimiter(csvText: string, decimalComma = false): string {
  return csvDelimiter(csvText, decimalComma).delimiter
}

/**
 * The CSV delimiter rule with its prose guard (docs/spec/editors/spreadsheet.md, CSV
 * delimiter), as the engine's `resolve`: what every CSV reader outside the engine calls.
 */
export function csvDelimiter(csvText: string, decimalComma = false): CsvDelimiter {
  return resolveDelimiter(csvText, decimalComma).delimiter
}

/** The rows under the delimiter rule: the prose guard's own parse when it made one. */
export function parseCsvAuto(
  csvText: string,
  decimalComma = false,
): { rows: string[][]; delimiter: CsvDelimiter } {
  const { delimiter, rows } = resolveDelimiter(csvText, decimalComma)
  return { rows: rows ?? parseCsv(csvText, delimiter.delimiter), delimiter }
}

function resolveDelimiter(
  csvText: string,
  decimalComma: boolean,
): { delimiter: CsvDelimiter; rows?: string[][] } {
  const sniffed = sniff(csvText, decimalComma)
  const { delimiter } = sniffed
  if (
    sniffed.ambiguous ||
    delimiter === ',' ||
    splitSepDeclaration(csvText).delimiter !== undefined
  )
    return { delimiter: sniffed }
  const rows = parseCsv(csvText, delimiter)
  if (rows.length === 0 || rows[0]!.length !== 1 || bodyRowsAgreeOnWidth(rows.slice(1)))
    return { delimiter: sniffed, rows }
  const commaRows = parseCsv(csvText, ',')
  if (commaRows.every((row) => row.length === 1))
    return { delimiter: { delimiter: ',', ambiguous: false }, rows: commaRows }
  return { delimiter: sniffed, rows }
}

const TABLE_WIDTH_AGREEMENT = 0.6

function bodyRowsAgreeOnWidth(rows: readonly (readonly string[])[]): boolean {
  const widths = new Map<number, number>()
  for (const row of rows)
    if (row.length > 1) widths.set(row.length, (widths.get(row.length) ?? 0) + 1)
  const dominant = Math.max(0, ...widths.values())
  return dominant >= 2 && dominant >= rows.length * TABLE_WIDTH_AGREEMENT
}

/**
 * xlsx from the app's OWN comma-serialized sheet grid (AI create_document):
 * unlike the import path above, the delimiter is fixed to comma — cell text
 * may legitimately hold more semicolons/tabs than commas (the caller's grid
 * need not quote them), and sniffing would then split the wrong columns — and an
 * all-empty grid becomes a valid blank workbook instead of an import error.
 */
export async function sheetCsvToXlsxBuffer(csvText: string, sheetName = 'Sheet1'): Promise<Buffer> {
  return xlsxBufferFromRows(parseCsv(csvText, ','), sheetName)
}

/**
 * minimal empty workbook: the backing file for a "new blank spreadsheet" tab; `shortDateStyle`
 * adds a second cell style, format 14, for the dates a region's CSV import reads
 */
export async function blankXlsxBuffer(
  sheetName = 'Sheet1',
  shortDateStyle = false,
): Promise<Buffer> {
  return xlsxBufferFromRows([], sheetName, shortDateStyle)
}

async function xlsxBufferFromRows(
  rows: readonly (readonly string[])[],
  sheetName: string,
  shortDateStyle = false,
): Promise<Buffer> {
  validateSheetName(sheetName)
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
      '</Relationships>',
  )
  zip.file('xl/theme/theme1.xml', DEFAULT_THEME_XML)
  zip.file(
    'xl/styles.xml',
    shortDateStyle
      ? MINIMAL_STYLESHEET_XML.replace(
          /<cellXfs count="1">(.*?)<\/cellXfs>/,
          '<cellXfs count="2">$1<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>',
        )
      : MINIMAL_STYLESHEET_XML,
  )
  const sharedStrings = new Map<string, number>()
  zip.file('xl/worksheets/sheet1.xml', buildWorksheetXml(rows, sharedStrings))
  zip.file('xl/sharedStrings.xml', buildSharedStringsXml(sharedStrings))
  return Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }))
}
