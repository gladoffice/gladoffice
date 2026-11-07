// SPDX-License-Identifier: Apache-2.0
/** Measure erhu phrase pitch tracks and sustained-note vibrato from the approved CC0 files. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readAudio, SAMPLES, SR } from './audio'
import { yin } from './split'

const ROOT = join(SAMPLES, 'free/erhu')
export interface PitchFrame {
  t: number
  midi: number
  periodicity: number
  db: number
}

/** Ten-millisecond YIN track; times refer to the centre of the analysis window. */
export function erhuPitchTrack(x: Float64Array): PitchFrame[] {
  const out: PitchFrame[] = []
  const hop = Math.round(SR * 0.01)
  for (let at = 0; at + 1500 < x.length; at += hop) {
    const { f, aperiodicity } = yin(x, at, 190, 1600)
    let energy = 0
    for (let i = at; i < at + 1024; i++) energy += x[i]! ** 2
    out.push({
      t: (at + 512) / SR,
      midi: f > 0 ? 69 + 12 * Math.log2(f / 440) : 0,
      periodicity: 1 - aperiodicity,
      db: 10 * Math.log10(energy / 1024 + 1e-20),
    })
  }
  return out
}

function main() {
  const files = [
    '748144.Erhu_120bpm_recording.hq.ogg',
    '477169.Erhu_sample.hq.ogg',
    '569838._4_Erhu_E4.hq.ogg',
    '569839._3_Erhu_C4.hq.ogg',
    '569840._2_Erhu_G_3.hq.ogg',
    '569841._1_Erhu_D3.hq.ogg',
  ]
  const tracks = files.map((file) => {
    const frames = erhuPitchTrack(readAudio(join(ROOT, file)))
    console.log(file, frames.length, 'frames')
    return { file, frames }
  })
  writeFileSync(process.argv[2]!, JSON.stringify(tracks))
}

if (process.argv[1]?.endsWith('erhu-expression.ts')) main()
