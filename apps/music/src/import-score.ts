// SPDX-License-Identifier: Apache-2.0
/**
 * Notation files into a score (docs/spec/music.md, Interchange): MusicXML, MXL, MuseScore,
 * MIDI and ABC by their extension. Open and File › Import convert in a short-lived Worker, which
 * Import's Cancel terminates (Editor wiring); without a Worker, on the main thread. The
 * score out to those formats too (File › Export): this module loads on first use, so the
 * ABC and MIDI converters stay out of the editor's first open (quality.md, First-open time).
 */
import {
  exportAbc,
  exportMidi,
  exportMusicXml,
  importAbc,
  importMidi,
  importMusicXml,
  MusicFileError,
  type ImportResult,
  type InterchangeNote,
  type MusicDoc,
  type openMusicFile,
} from '@gladoffice/music-core'
import { runWorkerTask, untilAborted } from '@gladoffice/platform/worker-task'
import { SCORE_IMPORT_EXTENSIONS } from './formats'

export { clipFromMusicXml } from '@gladoffice/music-core'

/** Bounds for a score supplied to an agent, before reading or converting its bytes. */
export function checkAgentScore(name: string, size: number): void {
  if (!SCORE_IMPORT_EXTENSIONS.some((ext) => name.toLowerCase().endsWith('.' + ext)))
    throw new Error('Choose a MusicXML, MXL, MuseScore, MIDI or ABC score file.')
  if (!size || size > 16 * 1024 * 1024)
    throw new Error('Choose a non-empty score file of at most 16 MiB.')
}

/** What the Worker reads: `own` is a .gladmusic file, checked and not converted. */
export interface WorkerFile {
  name: string
  bytes: Uint8Array
  own?: boolean
  /** answer with nothing but that it opens */
  checkOnly?: boolean
}
export type OpenedScore = Awaited<ReturnType<typeof openMusicFile>>
/** the Worker's answer: the result, or the refusal with its name, limit and path */
export type WorkerAnswer<T> = T | Refused
interface Refused {
  failed: { name: string; message: string; limit?: number; path?: string }
}

export async function importScore(file: {
  name: string
  bytes: Uint8Array
}): Promise<ImportResult> {
  const options = { title: file.name.replace(/\.[^.]+$/, '') }
  if (/\.abc$/i.test(file.name)) return importAbc(file.bytes, options)
  return /\.midi?$/i.test(file.name)
    ? importMidi(file.bytes, options)
    : importMusicXml(file.bytes, options)
}

/** The score as a MusicXML, ABC or MIDI file's bytes, with what the format could not keep. */
export function exportNotation(
  doc: MusicDoc,
  format: 'musicxml' | 'abc' | 'mid',
): { bytes: Uint8Array; report: InterchangeNote[] } {
  if (format === 'mid') return exportMidi(doc)
  const { text, report } = format === 'abc' ? exportAbc(doc) : exportMusicXml(doc)
  return { bytes: new TextEncoder().encode(text), report }
}

async function inWorker<T extends object>(file: WorkerFile, signal?: AbortSignal): Promise<T> {
  const worker = new Worker(new URL('./import-worker.ts', import.meta.url), { type: 'module' })
  const answer = await runWorkerTask<WorkerAnswer<T>>(worker, file, {
    signal,
    failure: 'The importer failed.',
  })
  if (!('failed' in answer)) return answer as T
  const { name, message, limit, path } = (answer as Refused).failed
  // the message has its path in front already
  const error = path === undefined ? new Error(message) : new MusicFileError(message, '')
  throw Object.assign(
    error,
    { name },
    limit === undefined ? {} : { limit },
    path === undefined ? {} : { path },
  )
}

/**
 * The conversion in a Worker; aborting `signal` terminates it and rejects as a cancellation.
 * The answer is the converters' validated document as it is, not parsed again here.
 */
export async function importInWorker(
  file: { name: string; bytes: Uint8Array },
  signal?: AbortSignal,
): Promise<ImportResult> {
  // no Worker (tests, very old browsers): on this thread, its answer dropped on Cancel
  if (typeof Worker === 'undefined') return untilAborted(importScore(file), signal)
  return inWorker({ name: file.name, bytes: file.bytes }, signal)
}

/** `openMusicFile` in the Worker, for a file whose check would hold the page. */
export const openInWorker = (file: { name: string; bytes: Uint8Array }): Promise<OpenedScore> =>
  inWorker({ name: file.name, bytes: file.bytes, own: true })

/** Rejects where a file of ours would not open; the score itself is not sent back. */
export const checkInWorker = (bytes: Uint8Array): Promise<object> =>
  inWorker({ name: '', bytes, own: true, checkOnly: true })
