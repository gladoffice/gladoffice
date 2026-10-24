// SPDX-License-Identifier: Apache-2.0
/**
 * Scores the analysed recipes against their reference recordings (score.ts) and, with an
 * output folder, writes each render beside its reference as WAV for listening.
 *
 *   bun scripts/sfx-models/compare.ts <refs folder> [out folder]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SFX_FILE_RATE, renderSfx, type SfxId } from '../../src/sfx'
import { finish, svf } from '../../src/sfx/dsp'
import { renderClap, type ClappersRecipe } from '../../src/sfx/modelled'
import { MODELS } from '../../src/sfx/models'
import { hash32, mulberry32 } from '../../src/synth/prng'
import { encodeWav } from '../../src/wav'
import { distance } from './score'

const IDS: SfxId[] = ['applause', 'camera', 'cash-register', 'hammer', 'page-turn']

/** a 16-bit mono WAV's samples */
function read(path: string): Float64Array {
  const b = readFileSync(path)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let at = 12
  while (String.fromCharCode(...b.subarray(at, at + 4)) !== 'data')
    at += 8 + v.getUint32(at + 4, true)
  return Float64Array.from(
    { length: v.getUint32(at + 4, true) / 2 },
    (_, i) => v.getInt16(at + 8 + 2 * i, true) / 32767,
  )
}

/** claps a second, by ear: peaks of the 2 ms level above 1 kHz standing 6 dB over the 20 ms around */
function onsetsPerSecond(x: ArrayLike<number>, sr: number): number {
  const hp = svf(Float64Array.from(x), sr, 'high', 1000)
  const w = Math.round(0.002 * sr)
  const level: number[] = []
  for (let i = 0; i + w <= hp.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += hp[j]! * hp[j]!
    level.push(10 * Math.log10(s / w + 1e-20))
  }
  let count = 0
  for (let i = 5; i < level.length - 5; i++) {
    const around = [...level.slice(i - 5, i), ...level.slice(i + 1, i + 6)].sort((a, b) => a - b)
    if (level[i]! >= level[i - 1]! && level[i]! > level[i + 1]! && level[i]! - around[5]! > 6)
      count++
  }
  return count / (x.length / sr)
}

const [refs, out] = process.argv.slice(2)
if (!refs) throw new Error('usage: bun scripts/sfx-models/compare.ts <refs> [out]')
for (const id of IDS) {
  const reference = read(join(refs, `${id}.wav`))
  const ours = renderSfx(id, SFX_FILE_RATE)
  const d = distance(ours, reference, SFX_FILE_RATE)
  console.log(
    `${id}: envelope ${d.envelope.toFixed(2)} dB, mfcc ${d.mfcc.toFixed(2)}, texture ${d.texture.toFixed(2)} dB`,
  )
  if (id === 'applause')
    console.log(
      `  claps a second by ear: ours ${onsetsPerSecond(ours, SFX_FILE_RATE).toFixed(1)}, reference ${onsetsPerSecond(reference, SFX_FILE_RATE).toFixed(1)}`,
    )
  if (out) writeFileSync(join(out, `${id}-ours.wav`), encodeWav([ours], SFX_FILE_RATE))
}

// the single clap: the first clap type (BigSoundBank 1765) against one of its claps
const crowd = MODELS.applause as ClappersRecipe
const clapRef = read(join(refs, 'clap.wav'))
const clap = finish(
  renderClap(
    crowd.templates[0]!,
    0,
    0,
    SFX_FILE_RATE,
    crowd.q,
    mulberry32(hash32('sfx:clap')),
  ).subarray(0, clapRef.length),
  SFX_FILE_RATE,
)
const c = distance(clap, clapRef, SFX_FILE_RATE)
console.log(
  `clap: envelope ${c.envelope.toFixed(2)} dB, mfcc ${c.mfcc.toFixed(2)}, texture ${c.texture.toFixed(2)} dB`,
)
if (out) writeFileSync(join(out, 'clap-ours.wav'), encodeWav([clap], SFX_FILE_RATE))
