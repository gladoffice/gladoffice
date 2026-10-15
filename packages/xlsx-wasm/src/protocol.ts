// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Largest materialized XML buffer; larger worksheet parts use streams
 * (`MAX_ENTRY_BYTES` in apps/sheets/native/xlsx-engine/src/browser.rs). */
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
  | 'saveArchive'
  | 'convertWorkbook'
export interface WorkerRequest {
  id: number
  command: Command
  args: unknown[]
}
export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; message: string; fatal: boolean }
