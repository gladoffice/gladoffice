// SPDX-License-Identifier: Apache-2.0
import { cutText } from '@gladoffice/platform/cut-text'
import type { OfficeFile } from '@gladoffice/platform'
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { LEGACY_ENCODING_BY_LANG } from '@gladoffice/platform/text'
import { isGladsheetPackage } from '@gladoffice/platform/zip-head'
import type { TextOpenOptions } from './engine-tasks'
import { getLang, t } from '../renderer/i18n/locale'
import {
  isConvertedFormat,
  mimeTypeFor,
  type ConvertedFormat,
  type OpenedFormat,
} from './sheets-converter'

export const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** A `.gladsheet` by its name, or a misnamed one by its stored `mimetype` (gladsheet.md). */
export const isGladsheet = (file: Pick<OfficeFile, 'name' | 'bytes'>) =>
  /\.gladsheet$/i.test(file.name) || isGladsheetPackage(file.bytes)

/** A CSV, TSV or JSON file the engine worker opens from its raw bytes. */
export interface CsvSource {
  raw: Uint8Array
  options: TextOpenOptions
}
/** What a workbook opens from: its file, or for a CSV the text it is built from. */
export interface Source {
  generated?: boolean
  /** The intermediate package written by a split save. */
  saved?: boolean
  file: OfficeFile
  csv?: CsvSource | undefined
  /** a merged .gladsheet's cells to review (docs/spec/gladsheet.md, The check on open) */
  review?: string[]
  /** those that stay until the reference is fixed (missing-sheet, dangling-ref) */
  lasting?: string[]
  /** a newer GladOffice's .gladsheet: read-only until Save As (docs/spec/shell.md) */
  newer?: boolean
  /** converted from another format (or a .gladsheet with its cache sidecar): its stored
   * formula values are not Excel's, so every save leaves them out (spreadsheet.md,
   * Conversions) */
  converted?: boolean
}

/**
 * A file the engine cannot open as it is, as xlsx (docs/spec/architecture.md, File
 * formats). xls and ods go through the office converter (`toXlsx`, styles kept) and stay
 * the file itself (its id and name, so Save writes them back in their own format) when
 * `keeps` says the converter writes that format back here (editors/spreadsheet.md). Else
 * the result is a new xlsx copy, so its first save asks where and the original stays as
 * it was: xls and ods the converter only reads, those it cannot run for, and xlsb,
 * through the engine's own converter (it brings an xlsb's values, formulas and date formats
 * only), and Numbers, which only the office converter reads (docs/spec/viewers.md, More formats). CSV and TSV
 * keep their identity through the engine's text import, which builds the sheet itself
 * (editors/spreadsheet.md, Large CSVs), so the result carries the raw bytes the engine worker decodes
 * and opens; JSON does too, opened as the CSV of its records, and JSON that is not a
 * table fails to open (docs/spec/conversions.md, 6). Anything else opens as it is.
 */
export async function importable(
  file: OfficeFile,
  client: XlsxWorkerClient,
  toXlsx: (bytes: Uint8Array, from: OpenedFormat) => Promise<Uint8Array | null>,
  keeps: (format: ConvertedFormat) => Promise<boolean> = async () => false,
): Promise<Source> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const stem = file.name.replace(/\.[^.]+$/, '')
  let bytes: Uint8Array | undefined
  // a .gladsheet opens as the Excel package it holds, itself (its id and name, so Save
  // writes a .gladsheet again); the codec loads only now (docs/spec/gladsheet.md)
  if (isGladsheet(file)) {
    const { openGladsheet } = await import('./gladsheet-format')
    const { xlsx, review, lasting, newer } = openGladsheet(file.bytes)
    return {
      file: { ...file, bytes: xlsx },
      generated: true,
      review,
      lasting,
      converted: true,
      ...(newer ? { newer } : {}),
    }
  }
  if (isConvertedFormat(extension)) {
    const converted = await toXlsx(file.bytes, extension)
    if (converted && (await keeps(extension)))
      return { file: { ...file, bytes: converted }, generated: true, converted: true }
    bytes = converted ?? (await client.convertWorkbook(file.bytes))
  } else if (extension === 'numbers') bytes = (await toXlsx(file.bytes, 'numbers')) ?? undefined
  else if (extension === 'xlsb') bytes = await client.convertWorkbook(file.bytes)
  else if (extension === 'csv' || extension === 'tsv' || extension === 'json') {
    // Excel names the sheet after the file; a sheet name has at most 31 characters
    const sheet =
      cutText(stem.replace(/[\\/?*[\]:]/g, ' '), 31).trim() || t('appDefaultSheet', { n: 1 })
    // the engine worker decodes, converts and encodes the text (spreadsheet.md, Off the
    // page); a JSON list opens as the CSV of its records (docs/spec/conversions.md, 6)
    const options = {
      kind: extension,
      name: file.name,
      sheet,
      charset: LEGACY_ENCODING_BY_LANG[getLang()],
    } as const
    return {
      file: { ...file, mimeType: mimeTypeFor(extension) },
      csv: { raw: file.bytes, options },
    }
  }
  if (!bytes) return { file }
  return {
    generated: true,
    file: {
      id: crypto.randomUUID(),
      name: `${stem}.xlsx`,
      bytes,
      mimeType: MIME,
      lastModified: Date.now(),
    },
    converted: true,
  }
}
