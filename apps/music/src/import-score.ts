// SPDX-License-Identifier: Apache-2.0
/**
 * Notation files into a score (docs/spec/music.md, Interchange): MusicXML, MXL, MIDI and
 * ABC by their extension. File › Import converts in a short-lived Worker that Cancel
 * terminates (Editor wiring); a file opened directly converts on the main thread.
 */
import { importAbc, importMidi, importMusicXml, type ImportResult } from '@gladoffice/music-core'
import { runWorkerTask, untilAborted } from '@gladoffice/platform/worker-task'

export const sourceBase = (name: string) => name.replace(/\.[^.]+$/, '')

export async function importScore(file: {
  name: string
  bytes: Uint8Array
}): Promise<ImportResult> {
  const options = { title: sourceBase(file.name) }
  if (/\.abc$/i.test(file.name)) return importAbc(file.bytes, options)
  return /\.midi?$/i.test(file.name)
    ? importMidi(file.bytes, options)
    : importMusicXml(file.bytes, options)
}

/** The conversion in a Worker; aborting `signal` terminates it and rejects as a cancellation. */
export function importInWorker(
  file: { name: string; bytes: Uint8Array },
  signal: AbortSignal,
): Promise<ImportResult> {
  // no Worker (tests, very old browsers): on this thread, its answer dropped on Cancel
  if (typeof Worker === 'undefined') return untilAborted(importScore(file), signal)
  const worker = new Worker(new URL('./import-worker.ts', import.meta.url), { type: 'module' })
  return runWorkerTask<ImportResult>(
    worker,
    { name: file.name, bytes: file.bytes },
    { signal, failure: 'The importer failed.' },
  )
}
