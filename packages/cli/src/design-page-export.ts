// SPDX-License-Identifier: Apache-2.0
// The page side of a headless export (formats/headless-export.ts): an export function on the
// design page keeps its file here (`keepExport`) and reports its progress
// (`exportProgress`); the CLI polls `gladofficeExportProgress()` and reads the file back with
// `gladofficeExportChunk(start, length)` in base64 pieces, under the DevTools message limit.
// A file the CLI hands in (a sound or a video to convert) comes the other way, in base64
// pieces through `gladofficeFileIn` (formats/headless-export.ts, `handFileIn`).
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

let file: Uint8Array | undefined
let progress = { done: 0, total: 0 }
let input: Uint8Array[] = []

/** Adds a base64 piece of the file handed in; `null` starts a new file. */
function fileIn(piece: string | null): number {
  if (piece === null) input = []
  else input.push(fromBase64(piece))
  return input.length
}

/** The file handed in, whole; the pieces are let go. */
export function takeFileIn(): Uint8Array {
  const whole = new Uint8Array(input.reduce((n, piece) => n + piece.length, 0))
  input.reduce((at, piece) => (whole.set(piece, at), at + piece.length), 0)
  input = []
  return whole
}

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
  gladofficeFileIn: fileIn,
  gladofficeExportProgress: () => progress,
  gladofficeExportChunk: (start: number, length: number): string =>
    toBase64(file!.subarray(start, start + length)),
})
