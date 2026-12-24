// SPDX-License-Identifier: Apache-2.0
// The bytes of a CSV, TSV or JSON save (docs/spec/editors/spreadsheet.md, CSV and TSV Save).
// Loaded on the save that needs it.
import { TEXT_ENCODING_LABELS, type DecodedText } from '@gladoffice/platform/text'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { decodeCsv } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { t } from '../renderer/i18n/locale'
import type { WorkbookFile } from '../shared/desktop-api'
import { csvBytes } from './csv-bytes'
import type { CsvSource } from './importable'

type Format = CsvSource['options']['kind']
type Opened = { csv?: CsvSource | undefined; metadata: WorkbookFile }

/** The text the tab opened from, for the cells nobody edited; one the sheet cut is not read again. */
export const openedText = ({ csv, metadata }: Opened, target: Format): DecodedText | undefined =>
  csv &&
  (csv.options.kind === 'json') === (target === 'json') &&
  !metadata.truncatedRows &&
  !metadata.truncatedColumns
    ? decodeCsv(csv.raw, csv.options.charset)
    : undefined

/** `source`: the text of the tab's own file, whose encoding and byte-order mark the save keeps. */
export function textBytes(content: string, target: Format, source?: DecodedText | false) {
  // JSON is UTF-8 without a byte-order mark (RFC 8259)
  if (target === 'json') return { bytes: new TextEncoder().encode(content) }
  // plain ASCII states no encoding, and Excel reads UTF-8 without a byte-order mark wrong
  const beyondAscii = /[\u0080-\uffff]/
  const marks = (was: DecodedText) =>
    was.encoding === 'utf-8' && !beyondAscii.test(was.text) && beyondAscii.test(content)
  const bytes = source && encodeText(content, source.encoding, source.bom || marks(source))
  if (bytes) return { bytes }
  const encoding = source && TEXT_ENCODING_LABELS[source.encoding]
  const notices = encoding && { notices: [t('appCsvSavedUtf8', { encoding })] }
  return { bytes: csvBytes(content), ...notices }
}
