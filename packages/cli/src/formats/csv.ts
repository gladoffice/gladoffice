// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  blankXlsxBuffer,
  csvDelimiter,
  decodeCsvBuffer,
  DELIMITER_CHOICES,
  parseCsv,
} from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionCsvMarks, regionFormats } from '@gladoffice/sheets-core/region-formats'
import { CliError, EXIT, type Warning } from '../result'

interface CsvInfo {
  rows: number
  columns: number
  delimiter: string
}

let chosenDelimiter: string | undefined

/**
 * `--delimiter auto|comma|semicolon|tab` for the CSVs this command opens (spreadsheet.md, CSV
 * delimiter); set and cleared around the command, as `--region` is.
 */
export function useCsvDelimiter(choice: string | undefined): void {
  if (choice === undefined || choice === 'auto') {
    chosenDelimiter = undefined
    return
  }
  if (!Object.hasOwn(DELIMITER_CHOICES, choice))
    throw new CliError(EXIT.usage, `--delimiter ${choice}: auto, comma, semicolon or tab`)
  chosenDelimiter = DELIMITER_CHOICES[choice as keyof typeof DELIMITER_CHOICES]
}

export function csvInfo(bytes: Uint8Array): CsvInfo {
  const text = decodeCsvBuffer(bytes)
  const { delimiter } = csvDelimiter(text)
  const rows = parseCsv(text, delimiter)
  return {
    rows: rows.length,
    columns: rows.reduce((max, r) => Math.max(max, r.length), 0),
    delimiter,
  }
}

/**
 * A CSV as the one-sheet workbook Sheets opens it as (docs/spec/conversions.md, CSV to a
 * workbook in the CLI): the text decoded as the app decodes it, then the spreadsheet engine's
 * `open_csv` on the blank package (apps/sheets/src/web/bridge.ts), in English. Rows and
 * columns past Excel's limits are not opened and warn `csv_truncated`.
 */
export async function csvToXlsx(
  bytes: Uint8Array,
  sheetName: string,
  warn: (warning: Warning) => void,
): Promise<Uint8Array> {
  // `convert --region` reads the fields as that region writes them; taken before any await,
  // as one MCP server runs many conversions (and `--delimiter` likewise)
  const marks = regionCsvMarks()
  const region = marks === undefined ? undefined : { marks, shortDate: regionFormats().shortDate }
  const delimiter = chosenDelimiter
  const { XlsxEngineClient } = await import('./xlsx-engine')
  const client = new XlsxEngineClient()
  try {
    const opened = await client.openCsv(
      new TextEncoder().encode(decodeCsvBuffer(bytes)),
      new Uint8Array(await blankXlsxBuffer(sheetName, region !== undefined)),
      `${sheetName}.csv`,
      region,
      delimiter,
    )
    if (opened.truncatedRows || opened.truncatedColumns)
      warn({
        code: 'csv_truncated',
        message: `the CSV is larger than a sheet holds: ${opened.truncatedRows ? `${opened.truncatedRows} row(s) past row 1,048,576` : ''}${opened.truncatedRows && opened.truncatedColumns ? ' and ' : ''}${opened.truncatedColumns ? 'columns past XFD' : ''} were left out`,
        suggestion: 'split the CSV into several files',
      })
    return opened.bytes
  } finally {
    client.stop()
  }
}

/** Excel sheet name from a file stem: forbidden characters become `_`, edge apostrophes go, 31 chars max. */
export function sheetNameFromStem(stem: string): string {
  const name = stem
    .replace(/[\\/?*[\]:]/g, '_')
    .replace(/^'+|'+$/g, '')
    .slice(0, 31)
    .replace(/'+$/, '')
  return name || 'Sheet1'
}

/** The warning codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const CSV_WARNING_CODES = ['csv_truncated'] as const
