// SPDX-License-Identifier: Apache-2.0
/**
 * Makes the reference recordings the analysed recipes are tuned against
 * (docs/spec/sound-effects.md, Analysed recipes) from their CC0 sources: decode (ffmpeg) to
 * mono 22,050 Hz, cut, DC block, fade and level to the common loudness (-16 LUFS, peak at
 * most -1 dBFS), as 16-bit WAV. Neither the sources nor the results are in the
 * repository or the product.
 *
 *   bun scripts/sfx-recordings.ts <sources folder> <output folder>
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CEILING, TARGET_LUFS, loudness } from '../src/sfx/dsp'
import { SFX_FILE_RATE } from '../src/sfx/ids'
import { encodeWav } from '../src/wav'

/** each recording's source file, cut (seconds) and fades (ms) */
const CUTS: Record<
  string,
  { file: string; from: number; to: number; fadeIn: number; fadeOut: number }
> = {
  applause: { file: '583130_6549161.ogg', from: 0.05, to: 3.25, fadeIn: 60, fadeOut: 1200 },
  camera: { file: 'bigsoundbank-2394.flac', from: 0, to: 0.37, fadeIn: 2, fadeOut: 20 },
  'cash-register': { file: '452572_612689.ogg', from: 32.25, to: 33.95, fadeIn: 5, fadeOut: 250 },
  hammer: { file: '118341_1535323.ogg', from: 0.85, to: 1.49, fadeIn: 2, fadeOut: 60 },
  'page-turn': { file: 'bigsoundbank-2211.flac', from: 0.03, to: 1.3, fadeIn: 5, fadeOut: 100 },
}

const [dir, out] = process.argv.slice(2)
if (!dir || !out) throw new Error('usage: bun scripts/sfx-recordings.ts <sources> <output>')
const SR = SFX_FILE_RATE

for (const [id, c] of Object.entries(CUTS)) {
  const raw = execFileSync(
    'ffmpeg',
    [
      ...['-loglevel', 'error', '-i', join(dir, c.file)],
      ...['-ss', String(c.from), '-t', String(c.to - c.from)],
      ...['-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'],
    ],
    { maxBuffer: 1 << 26 },
  )
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const x = Float64Array.from(all.subarray(0, Math.round((c.to - c.from) * SR)))
  // DC blocker at 20 Hz
  const r = Math.exp((-2 * Math.PI * 20) / SR)
  let x1 = 0
  let y1 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    y1 = v - x1 + r * y1
    x1 = v
    x[i] = y1
  }
  const fade = (ms: number, at: (j: number) => number) => {
    const n = Math.min(x.length, Math.round((ms / 1000) * SR))
    for (let j = 0; j < n; j++) x[at(j)] = x[at(j)]! * (0.5 - 0.5 * Math.cos((Math.PI * j) / n))
  }
  fade(c.fadeIn, (j) => j)
  fade(c.fadeOut, (j) => x.length - 1 - j)
  x[0] = 0
  x[x.length - 1] = 0
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  const gain = Math.min(10 ** ((TARGET_LUFS - loudness(x, SR)) / 20), CEILING / peak)
  const samples = Float32Array.from(x, (v) => v * gain)
  const wav = encodeWav([samples], SR, 16)
  writeFileSync(join(out, `${id}.wav`), wav)
  console.log(id, (samples.length / SR).toFixed(3), 's, gain', gain.toFixed(2))
}
