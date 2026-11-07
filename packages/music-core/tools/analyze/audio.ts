// SPDX-License-Identifier: Apache-2.0
/**
 * Audio files for the instrument analysis tools (docs/spec/music.md, Realism): decoding
 * any format ffmpeg reads into mono 44.1 kHz samples, writing WAV, trimming to the onset,
 * and the reference note corpus that analysis and scoring share.
 *
 * The corpus lives outside the repository (licences in ASSET-MODIFICATIONS.md):
 * `<CORPUS>/<instrument>/index.json` lists single notes, each a mono 44.1 kHz WAV that
 * starts 5 ms before its onset.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodeWav } from '../../src/wav'

export const SR = 44_100
/** The sample corpora, outside the repository: GLADOFFICE_SAMPLES, or `samples/` beside the checkout. */
export const SAMPLES =
  process.env.GLADOFFICE_SAMPLES ?? resolve(import.meta.dirname, '../../../../../samples')
export const CORPUS = join(SAMPLES, 'notes')

export type Dynamic = 'pp' | 'mf' | 'ff'
/** The velocity a dynamic marking plays at in our synth. */
export const VELOCITY: Record<Dynamic, number> = { pp: 0.3, mf: 0.6, ff: 1 }

export interface CorpusNote {
  midi: number
  dynamic: Dynamic
  /** file name inside the instrument's folder */
  file: string
  /** where it came from: the original file or URL */
  source: string
}

/** Any audio file as mono samples at 44.1 kHz (channels averaged). */
export function readAudio(path: string): Float64Array {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(SR), '-f', 'f64le', '-'],
    { maxBuffer: 1 << 30 },
  )
  return new Float64Array(raw.buffer, raw.byteOffset, raw.byteLength / 8).slice()
}

export function writeWav(path: string, x: Float64Array | Float32Array, bits: 16 | 24 = 24) {
  writeFileSync(path, encodeWav([Float32Array.from(x)], SR, bits))
}

/**
 * Where the note starts, minus 5 ms: the first 5 ms frame halfway (in dB) between the
 * recording's noise floor and its loudest frame, then back to where the rise began
 * (within 3 dB of the floor). Quiet recordings whose hiss sits only 15-30 dB below the
 * note need the floor: a fixed threshold below the peak fires on the hiss.
 */
export function onset(x: Float64Array): number {
  const w = Math.round(0.005 * SR)
  const db: number[] = []
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += x[j]! * x[j]!
    db.push(10 * Math.log10(s / w + 1e-30))
  }
  if (!db.length) return 0
  const top = Math.max(...db)
  // digital silence (exact zeros between the notes of a run) is not the noise floor
  const sounding = db.filter((v) => v > -250).sort((a, b) => a - b)
  if (!sounding.length) return 0
  const floor = sounding[Math.floor(sounding.length * 0.1)]!
  let k = db.findIndex((v) => v >= (top + floor) / 2)
  while (k > 0 && db[k - 1]! > floor + 3 && db[k - 1]! < db[k]!) k--
  return Math.max(0, (k - 1) * w)
}

/** Seconds until the 50 ms RMS stays below `db` of its peak: how long the note sounds. */
export function soundingSeconds(x: Float64Array, db = -40): number {
  const w = Math.round(0.05 * SR)
  const rms: number[] = []
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += x[j]! * x[j]!
    rms.push(Math.sqrt(s / w))
  }
  const top = Math.max(...rms)
  let last = 0
  rms.forEach((r, i) => {
    if (r >= top * 10 ** (db / 20)) last = i
  })
  return ((last + 1) * w) / SR
}

export function corpusIndex(instrument: string): CorpusNote[] {
  return JSON.parse(readFileSync(join(CORPUS, instrument, 'index.json'), 'utf8'))
}

export const corpusAudio = (instrument: string, note: CorpusNote) =>
  readAudio(join(CORPUS, instrument, note.file))
