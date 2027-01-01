// SPDX-License-Identifier: Apache-2.0
// The bytes of a CSV, TSV or JSON save (docs/spec/editors/spreadsheet.md, CSV and TSV Save).
// Loaded on the save that needs it. What such a save loads it loads from here, the opening only
// calls it: so the build finds every part of a save (docs/spec/shell.md, Idle preload).
import { TEXT_ENCODING_LABELS, type DecodedText } from '@gladoffice/platform/text'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { decodeCsv } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { isTooLargeToLoad } from '../renderer/after-full-load'
import { settleEdits } from '../renderer/calc-settle'
import { activeSheetCsvRequest, type CsvExportContext } from '../renderer/csv-export'
import { t } from '../renderer/i18n/locale'
import { MAX_CSV_EXPORT_CHARS } from '../shared/ipc-channels'
import type { WorkbookFile } from '../shared/desktop-api'
import { csvBytes } from './csv-bytes'
import type { CsvSource } from './importable'
export { chooseDelimitedSave } from '../chrome/delimited-save'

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

const TOO_LARGE = {
  csv: 'appCsvExportTooLarge',
  tsv: 'appTsvExportTooLarge',
  json: 'appJsonExportTooLarge',
} as const

/** The active sheet as text, or why not; `source`: the text the tab opened from. A workbook the
 *  grid has a part of is loaded in full first, by `fullLoad`. */
export async function textRequest(
  context: CsvExportContext,
  format: Format,
  source: string | undefined,
  fullLoad: () => Promise<void>,
) {
  const partly = context.lazyWorkbookRef.current
  if (partly && !partly.flags.preloadComplete) {
    if (!partly.flags.preloadRunning && isTooLargeToLoad(partly)) {
      const runtime = context.univerRef.current
      let content: string | undefined
      if (runtime && source !== undefined && format !== 'json' && partly.file.textDelimiter) {
        if (!(await settleEdits(runtime, partly)))
          throw new Error(t(format === 'csv' ? 'appCsvExportFailed' : 'appTsvExportFailed'))
        const { editedCsv } = await import('../renderer/csv-source')
        content = editedCsv(runtime, partly, source, format)
      }
      if (content === undefined || content.length > MAX_CSV_EXPORT_CHARS)
        return t(TOO_LARGE[format])
      return { fileName: `${partly.file.name.replace(/\.[^.]+$/, '')}.${format}`, content }
    }
    await fullLoad()
  }
  if (format === 'json')
    return (await import('../renderer/table-export')).activeSheetJsonRequest(context, source)
  const state = context.lazyWorkbookRef.current
  const file = state?.file
  const workbook = context.univerRef.current?.univerAPI.getActiveWorkbook()
  const sheetId = workbook?.getActiveSheet()?.getSheetId()
  const form =
    source !== undefined && file?.textDelimiter
      ? (await import('../renderer/csv-source')).csvForm(source, file, format, () =>
          sheetId === file.sheets[0]?.id
            ? (state?.editJournal.cellMoves.get(sheetId ?? '') ?? [])
            : undefined,
        )
      : undefined
  return activeSheetCsvRequest(context, format, form, settleEdits)
}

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
