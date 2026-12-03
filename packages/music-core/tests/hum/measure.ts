// SPDX-License-Identifier: Apache-2.0
/**
 * Accuracy of hum to score on a synthetic hum (docs/spec/music/hum.md): frame pitch,
 * note pitch, onsets and rhythm against the hum's ground truth.
 */
import { TICKS_PER_QUARTER } from '../../src/model'
import { transcribeHum, type HumOptions, type HumResult } from '../../src/hum'
import { ODE, synthHum, type Hum, type HumVoice, type MelodyNote } from './synth-hum'

/** Share of the truly voiced frames whose detected pitch is within `cents`. */
function framePitchAccuracy(hum: Hum, result: HumResult, cents = 50): number {
  const track = result.track!
  let hit = 0
  let all = 0
  for (let i = 0; i < hum.truth.length; i++) {
    const f = hum.truth[i]!
    // skip frames next to an unvoiced one: onset and release frames are ambiguous
    if (!f || !hum.truth[i - 2] || !hum.truth[i + 2]) continue
    all++
    const got = track.f0[Math.round((i * 0.01 + 0.005) / track.hop)] ?? 0
    if (got > 0 && Math.abs(1200 * Math.log2(got / f)) <= cents) hit++
  }
  return hit / all
}

/** Note-level scores: written pitch right, and onset and length right on the grid. */
function noteScores(hum: Hum, result: HumResult) {
  const heard = hum.notes.map(
    (truth) =>
      result.notes.reduce<{ o: number; n?: HumResult['notes'][number] }>(
        (acc, n) => {
          const o = Math.min(n.end, truth.end) - Math.max(n.start, truth.start)
          return o > acc.o ? { o, n } : acc
        },
        { o: 0 },
      ).n,
  )
  const right = (shift: number) =>
    hum.notes.filter((t, i) => heard[i]?.midi === t.midi + shift).length
  let onset = 0
  let rhythm = 0
  for (const truth of hum.notes) {
    const q = result.quantized.find(
      (n) => n.startTick === Math.round(truth.beat * TICKS_PER_QUARTER),
    )
    if (!q) continue
    onset++
    if (q.ticks === Math.round(truth.beats * TICKS_PER_QUARTER)) rhythm++
  }
  const n = hum.notes.length
  return {
    /** notes at the written pitch */
    pitch: right(0) / n,
    /** notes right after the best whole transposition (a drifting singer's key is a guess) */
    relative: Math.max(...[-2, -1, 0, 1, 2].map(right)) / n,
    onset: onset / n,
    /** onset and length on the grid */
    rhythm: rhythm / n,
    found: result.quantized.length,
    n,
  }
}

export const BPM = 100

/** Sing `melody` with `voice` to a 4/4 metronome at 100 BPM and score the transcription. */
export function measureHum(
  voice: HumVoice,
  melody: MelodyNote[] = ODE,
  options: Partial<HumOptions> = {},
) {
  const hum = synthHum(melody, BPM, voice)
  const result = transcribeHum(hum.samples, hum.sampleRate, {
    bpm: BPM,
    timeSig: [4, 4],
    downbeat: hum.downbeat,
    ...options,
  })
  return { hum, result, frames: framePitchAccuracy(hum, result), ...noteScores(hum, result) }
}
