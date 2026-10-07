// SPDX-License-Identifier: Apache-2.0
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
export interface ArchiveChanges {
  replacements?: readonly BytesEntry[]
  removals?: readonly string[]
  additions?: readonly BytesEntry[]
}
export type Command =
  | 'prewarm'
  | 'open'
  | 'readRange'
  | 'readFormulaCells'
  | 'readMedia'
  | 'recalcCells'
  | 'close'
  | 'archiveManifest'
  | 'readEntries'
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
