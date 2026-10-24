// SPDX-License-Identifier: Apache-2.0
/** Replaces every measured onset with a new clap, retaining the reference timing and levels. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CLAP_TYPES } from '../../src/sfx/claps'
import { renderClap } from '../../src/sfx/clap'
import { mix, finish } from '../../src/sfx/dsp'
import { mulberry32, hash32 } from '../../src/synth/prng'
import { encodeWav } from '../../src/wav'
import { distance, onsetsPerSecond } from './score'

/** Equal RMS and one shared peak ceiling make each listening pair comparable. */
function listeningPair(name: string, real: Float64Array, ours: Float64Array) {
  const normalize = (x: Float64Array) => {
    let power = 0
    for (const v of x) power += (v * v) / x.length
    return x.map((v) => v / Math.sqrt(power))
  }
  const a = normalize(real),
    b = normalize(ours)
  let peak = 0
  for (const x of [a, b]) for (const v of x) peak = Math.max(peak, Math.abs(v))
  const gain = 10 ** (-1 / 20) / peak
  writeFileSync(
    join(folder, `${name}-real-listen.wav`),
    encodeWav([Float32Array.from(a, (v) => v * gain)], sr),
  )
  writeFileSync(
    join(folder, `${name}-ours-listen.wav`),
    encodeWav([Float32Array.from(b, (v) => v * gain)], sr),
  )
}

const sr = 22050
const folder = process.argv[2]!
const summaryReal = new Float64Array(sr * 5)
const summaryOurs = new Float64Array(sr * 5)
for (const type of CLAP_TYPES) {
  const data = JSON.parse(readFileSync(join(folder, `clap-${type.id}.json`), 'utf8')) as {
    seconds: number
    onsets: number[]
    levels: number[]
  }
  const b = readFileSync(join(folder, `clap-${type.id}-real.wav`))
  // scipy's mono PCM output has a 44-byte header.
  const real = Float64Array.from(
    { length: (b.length - 44) / 2 },
    (_, i) => b.readInt16LE(44 + 2 * i) / 32767,
  )
  const ours = new Float64Array(Math.round(data.seconds * sr))
  const rng = mulberry32(hash32(`clap:${type.id}`))
  data.onsets.forEach((t, k) => {
    const clap = renderClap(type, sr, rng)
    let sum = 0
    for (let i = 0; i < Math.round(0.025 * sr); i++) sum += clap[i]! ** 2
    const gain = data.levels[k]! / Math.sqrt(sum / Math.round(0.025 * sr))
    mix(ours, clap, sr, t, gain)
    if (k < 3) {
      const at = (type.id - 1765) * 1.6 + 0.15 + k * 0.45
      mix(summaryReal, real.subarray(Math.round(t * sr), Math.round((t + 0.24) * sr)), sr, at)
      mix(summaryOurs, clap, sr, at, gain)
    }
  })
  listeningPair(`clap-${type.id}`, real, ours)
  const score = distance(ours, real, sr)
  console.log(type.id, score, 'prominent claps/s', {
    ours: onsetsPerSecond(ours, sr),
    reference: onsetsPerSecond(real, sr),
  })
  writeFileSync(join(folder, `clap-${type.id}-ours.wav`), encodeWav([finish(ours, sr)], sr))
}
listeningPair('clap', summaryReal, summaryOurs)
console.log('varied claps', distance(summaryOurs, summaryReal, sr))
writeFileSync(join(folder, 'clap-real.wav'), encodeWav([finish(summaryReal, sr)], sr))
writeFileSync(join(folder, 'clap-ours.wav'), encodeWav([finish(summaryOurs, sr)], sr))
