// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Largest materialized XML buffer; larger worksheet parts use streams
 * (`MAX_ENTRY_BYTES` in apps/sheets/native/xlsx-engine/src/glad/browser.rs). */
export const MAX_ENTRY_BYTES = 64 * 1024 * 1024
export interface CellRange {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}
export interface RecalcEdit {
  sheet: string
  row: number
  column: number
  input: string
}
export interface RecalcRead {
  sheet: string
  range: CellRange
}
export interface BytesEntry {
  name: string
  bytes: Uint8Array
}
export interface ArchiveEntry {
  name: string
  crc32: number
  compressedSize: number
  uncompressedSize: number
}
/** A CSV opened as a workbook (`XlsxWorkerClient.openCsv`). */
export interface CsvOpenResult<T = unknown> {
  metadata: T
  /** the workbook package behind the session: what an unedited save writes */
  bytes: Uint8Array
  /** rows past Excel's last row that held data and were not opened */
  truncatedRows: number
  /** some row held data past Excel's last column */
  truncatedColumns: boolean
  /** the delimiter the text was split at */
  delimiter: string
  /** an ambiguous file's other reading (spreadsheet.md, CSV delimiter) */
  alternative?: string
  /** a semicolon file whose commas read as decimals (spreadsheet.md, CSV decimal separator) */
  commaDecimals?: true
}
export interface XmlSlice {
  start: number
  end: number
  xml: string
}
export interface SheetRows {
  dimension: string
  prefix: XmlSlice
  suffix: XmlSlice
  rows: Array<XmlSlice & { row: number }>
}
export interface PartPatch {
  name: string
  patches: Array<{ start: number; end: number; bytes: Uint8Array }>
}
export interface ArchiveChanges {
  patches?: readonly PartPatch[]
  replacements?: readonly BytesEntry[]
  removals?: readonly string[]
  additions?: readonly BytesEntry[]
}
export type Command =
  | 'prewarm'
  | 'open'
  | 'openCsv'
  | 'readRange'
  | 'readFormulaCells'
  | 'readMedia'
  | 'recalcCells'
  | 'close'
  | 'archiveManifest'
  | 'readEntries'
  | 'readSheetRows'
  | 'scanEntries'
  | 'arrayRanges'
  | 'saveArchive'
  | 'convertWorkbook'
  /** drops held archives by handle; no reply */
  | 'release'
/**
 * An archive held in the worker (`XlsxWorkerClient.hold`): its bytes cross once, with
 * the first request that names it; later requests name it by its handle alone.
 */
export interface ArchiveRef {
  held: number
  bytes?: Uint8Array
}
export interface WorkerRequest {
  id: number
  /** an engine command, or a task the host added (`serveEngine`) */
  command: Command | (string & {})
  args: unknown[]
  /** the handle under which the worker holds the archive the request writes */
  keep?: number
}
export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; message: string; fatal: boolean }
  /** a task finished a step */
  | { id: number; progress: true }
