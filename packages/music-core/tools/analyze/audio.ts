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
import { join } from 'node:path'
import { encodeWav } from '../../src/wav'

export const SR = 44_100
export const CORPUS = '../samples/notes'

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
 * The first sample whose 5 ms RMS rises above `db` relative to the loudest 5 ms, minus
 * 5 ms (0 if the file starts loud).
 */
export function onset(x: Float64Array, db = -30): number {
  const w = Math.round(0.005 * SR)
  const rms: number[] = []
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += x[j]! * x[j]!
    rms.push(Math.sqrt(s / w))
  }
  const top = Math.max(...rms)
  const k = rms.findIndex((r) => r >= top * 10 ** (db / 20))
  return Math.max(0, (k - 1) * w)
}

export function corpusIndex(instrument: string): CorpusNote[] {
  return JSON.parse(readFileSync(join(CORPUS, instrument, 'index.json'), 'utf8'))
}

export const corpusAudio = (instrument: string, note: CorpusNote) =>
  readAudio(join(CORPUS, instrument, note.file))
