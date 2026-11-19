// SPDX-License-Identifier: Apache-2.0
// The page side of a headless export (formats/headless-export.ts): an export function on the
// design page keeps its file here (`keepExport`) and reports its progress
// (`exportProgress`); the CLI polls `gladofficeExportProgress()` and reads the file back with
// `gladofficeExportChunk(start, length)` in base64 pieces, under the DevTools message limit.
import { toBase64 } from '@gladoffice/platform/base64'

let file: Uint8Array | undefined
let progress = { done: 0, total: 0 }

/** Starts an export: no file yet, no progress. */
export function startExport(): void {
  file = undefined
  progress = { done: 0, total: 0 }
}

/** `done` of `total` steps (frames, pages): the CLI stops an export whose count stalls. */
export function exportProgress(done: number, total: number): void {
  progress = { done, total }
}

/** Keeps the finished file for the CLI to read; its size in bytes. */
export function keepExport(bytes: Uint8Array): number {
  file = bytes
  return bytes.length
}

Object.assign(globalThis, {
  gladofficeExportProgress: () => progress,
  gladofficeExportChunk: (start: number, length: number): string =>
    toBase64(file!.subarray(start, start + length)),
})
