// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  blankXlsxBuffer,
  DECIMAL_CHOICES,
  decodeCsv,
  decodeCsvBuffer,
  DELIMITER_CHOICES,
  type CsvChoice,
  parseCsvAuto,
} from '@gladoffice/xlsx-gateway/glad/csv-import'
import { TEXT_ENCODING_LABELS } from '@gladoffice/platform/text'
import { dedupeSheetName } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { regionCsvReading } from '@gladoffice/sheets-core/csv-amounts'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { CliError, EXIT, type Warning } from '../result'
import { flagString, type ParsedArgs } from '../args'

interface CsvInfo {
  rows: number
  columns: number
  delimiter: string
}

/**
 * `--delimiter auto|comma|semicolon|tab` and `--decimal auto|point|comma` as the choice a CSV
 * open takes; auto is none, the delimiter rule and the Region's decimal (spreadsheet.md, CSV
 * delimiter and CSV decimal separator).
 */
export function csvChoiceFlags(args: ParsedArgs): CsvChoice {
  const pick = <T extends Record<string, string>>(flag: string, names: T) => {
    const choice = flagString(args, flag)
    if (choice === undefined || choice === 'auto') return undefined
    if (!Object.hasOwn(names, choice))
      throw new CliError(
        EXIT.usage,
        `--${flag} ${choice}: ${['auto', ...Object.keys(names)].join(', ')}`,
      )
    return names[choice]
  }
  return {
    delimiter: pick('delimiter', DELIMITER_CHOICES),
    decimal: pick('decimal', DECIMAL_CHOICES),
  }
}

export function csvInfo(bytes: Uint8Array): CsvInfo {
  const text = decodeCsvBuffer(bytes)
  const {
    rows,
    delimiter: { delimiter },
  } = parseCsvAuto(text)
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
 * columns past Excel's limits are not opened and warn `csv_truncated`. `choice` pins the
 * split (`--delimiter`, a .tsv) and the decimal (`--decimal`); none: the rule and the Region.
 */
export async function csvToXlsx(
  bytes: Uint8Array,
  sheetName: string,
  warn: (warning: Warning) => void,
  { delimiter, decimal }: CsvChoice = {},
): Promise<Uint8Array> {
  const { text, encoding, lossy } = decodeCsv(bytes)
  // `convert --region` reads the fields as that region writes them; taken before any await,
  // as one MCP server runs many conversions
  const reading = regionCsvReading(text, decimal)
  const region = reading && { marks: reading.marks, shortDate: regionFormats().shortDate }
  const { XlsxEngineClient } = await import('./xlsx-engine')
  const client = new XlsxEngineClient()
  if (lossy)
    warn({
      code: 'invalid_bytes',
      message: `some bytes of the CSV are not ${TEXT_ENCODING_LABELS[encoding]} text; each becomes U+FFFD`,
    })
  try {
    const opened = await client.openCsv(
      new TextEncoder().encode(text),
      new Uint8Array(await blankXlsxBuffer(sheetName, reading?.formats)),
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
  return stem ? dedupeSheetName(stem) : 'Sheet1'
}

/** The warning codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const CSV_WARNING_CODES = [
  'csv_truncated',
  'invalid_bytes',
  'other_sheets_not_exported',
] as const
