// SPDX-License-Identifier: Apache-2.0
// Sheets' side of the office converter (docs/spec/editors.md, Sheets, Through the
// office converter): xls and ods open as xlsx through LibreOffice's Calc module and
// Save As writes them back. The converter loads only when a file or a save needs it.
import type { SaveFormat } from '@gladoffice/platform'
import { GLADSHEET_MIMETYPE } from '@gladoffice/platform/zip-head'
import { getLang } from '../renderer/i18n/locale'

export type SheetsConvertApi = Pick<
  typeof import('@gladoffice/office-convert'),
  'convert' | 'available' | 'ConverterUnavailableError'
>
/** How the bridge gets the converter: a dynamic import, never part of Sheets' start. */
export type LoadConverter = () => Promise<SheetsConvertApi>
export const loadOfficeConvert: LoadConverter = () => import('@gladoffice/office-convert')

/** The formats only the converter writes. */
export type ConvertedFormat = 'xls' | 'ods'
export const CONVERTED_TYPES: Record<ConvertedFormat, string> = {
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
}
export const isConvertedFormat = (format: string | undefined): format is ConvertedFormat =>
  format === 'xls' || format === 'ods'
/** Apple Numbers: the converter only reads it, so a workbook opens as a new xlsx copy. */
export type OpenedFormat = ConvertedFormat | 'numbers'

const XLSX_TYPES: Record<'xlsx' | 'xlsm', string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
}

/** Save as type's folder form of `.gladsheet`, encoded as `gladsheet` (docs/spec/gladsheet.md) */
export const GLADSHEET_FOLDER = 'gladsheet_folder'

/** The media type of a format Sheets writes. */
export const mimeTypeFor = (format: string): string =>
  format === 'gladsheet'
    ? GLADSHEET_MIMETYPE
    : format === 'csv'
      ? 'text/csv'
      : format === 'tsv'
        ? 'text/tab-separated-values'
        : format === 'json'
          ? 'application/json'
          : isConvertedFormat(format)
            ? CONVERTED_TYPES[format]
            : XLSX_TYPES[format as 'xlsx' | 'xlsm']

/** The workbook's own package format: xlsm for a macro-enabled one, else xlsx. */
export const packageFormat = (name: string): 'xlsx' | 'xlsm' =>
  /\.xlsm$/i.test(name) ? 'xlsm' : 'xlsx'

/** How long the mount waits for the converter's answers before listing the formats. */
const PROBE_MS = 5_000

/** The formats the converter can write here, asked once, answered within PROBE_MS. */
export async function writableFormats(load: LoadConverter): Promise<ConvertedFormat[]> {
  const writable = new Set<ConvertedFormat>()
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    load().then(
      (api) =>
        Promise.all(
          (['xls', 'ods'] as const).map((format) =>
            api.available('xlsx', format).then(
              (yes) => void (yes && writable.add(format)),
              () => {},
            ),
          ),
        ),
      () => {},
    ),
    new Promise((resolve) => (timer = setTimeout(resolve, PROBE_MS))),
  ])
  clearTimeout(timer)
  return (['xls', 'ods'] as const).filter((format) => writable.has(format))
}

/**
 * Save as type: the workbook's own format (a CSV, TSV or JSON file's own text format
 * first), `.gladsheet` (a file, and a folder where the shell can write one:
 * docs/spec/gladsheet.md), JSON (the active sheet's records, docs/spec/conversions.md, 6),
 * then what the converter writes here. A workbook with macros (an xlsm, or a .gladsheet that
 * holds a VBA project) lists `.xlsm` and `.xlsx`, which drops them (docs/spec/gladsheet.md, Macros).
 */
export function sheetsSaveFormats(
  name: string,
  writable: ConvertedFormat[],
  macros = false,
): SaveFormat[] {
  const own = macros ? 'xlsm' : packageFormat(name)
  const text = name.split('.').pop()?.toLowerCase()
  // the text and converter types drop the macros too: the caution after their own notice
  // (docs/spec/conversions.md, 11)
  const also = macros ? { macros: true as const } : {}
  return [
    ...(text === 'csv' || text === 'tsv' || text === 'json'
      ? [{ id: text, extensions: [text], mimeType: mimeTypeFor(text) }]
      : []),
    { id: own, extensions: [own], mimeType: XLSX_TYPES[own] },
    ...(macros
      ? [{ id: 'xlsx', extensions: ['xlsx'], mimeType: XLSX_TYPES.xlsx, notice: 'macros' as const }]
      : []),
    // full fidelity: the tab reopens on the saved file; the shell lists the folder form only
    // where it can write folders
    { id: 'gladsheet', extensions: ['gladsheet'], mimeType: GLADSHEET_MIMETYPE },
    { id: GLADSHEET_FOLDER, extensions: ['gladsheet'], mimeType: GLADSHEET_MIMETYPE, folder: true },
    // the text formats keep the active sheet's values; Save asks first what they lose
    // (docs/spec/editors.md, Sheets, Formats and output; conversions.md, 6), and they are
    // written as copies: the tab keeps its workbook (shell.md, Save as type)
    ...(['json', 'csv', 'tsv'] as const)
      .filter((format) => format !== text)
      .map((format) => ({
        id: format,
        extensions: [format],
        mimeType: mimeTypeFor(format),
        notice: 'lossy' as const,
        ...also,
        export: true as const,
      })),
    ...writable.map((id) => ({
      id,
      extensions: [id],
      mimeType: CONVERTED_TYPES[id],
      notice: 'converter' as const,
      ...also,
    })),
  ]
}

export type Phase = 'download' | 'start' | 'convert'

/**
 * `bytes` from one format to another through the converter, or null where it cannot run
 * (not deployed, the page not cross-origin isolated). Numbers has no other way in, so
 * there that failure is the opening's own (docs/spec/viewers.md, More formats). A converter
 * that did not arrive always fails the opening: values alone would lose the formatting unsaid.
 */
export async function convertThrough(
  load: LoadConverter,
  bytes: Uint8Array,
  from: 'xlsx' | OpenedFormat,
  to: 'xlsx' | ConvertedFormat,
  options: { signal?: AbortSignal; onProgress?(phase: Phase, fraction?: number): void },
): Promise<Uint8Array | null> {
  const api = await load()
  if (to === 'xls') {
    const { tablesAsCells } = await import('@gladoffice/xlsx-gateway/glad/tables-as-cells')
    bytes = await tablesAsCells(bytes)
  }
  try {
    const result = await api.convert(bytes.slice(), from, to, options)
    if (result.format !== to) throw new Error(`The converter returned ${result.format}.`)
    return result.bytes
  } catch (error) {
    if (error instanceof api.ConverterUnavailableError && from !== 'numbers') return null
    const { refusalIn } = await import('@gladoffice/office-convert')
    throw await refusalIn(getLang(), error)
  }
}
