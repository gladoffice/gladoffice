// SPDX-License-Identifier: Apache-2.0
// The true-peak meter and loudnessMatch's ceiling (docs/spec/audio.md, AI › Length, gaps
// and the loudness ceiling).
import { describe, expect, it } from 'vitest'
import { loudness } from '../src/effects'
import { mix } from '../src/mix'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { TRUE_PEAK_CONTEXT, truePeak } from '../src/true-peak'
import { noise, peak, sine } from './helpers'

const RATE = 44100
const db = (x: number) => 20 * Math.log10(x)

/** a film's mix in two tracks: a quiet bed and short loud hits (crest factor near 20 dB) */
function peakyFilm(seconds = 10) {
  const bed = sine(110, seconds, RATE, 0.04)
  const pad = sine(330, seconds, RATE, 0.03)
  for (let i = 0; i < bed.length; i++) bed[i]! += pad[i]!
  const doc = AudioDoc.fromChannels([bed, bed.slice()], RATE, 'Music')
  const hits = new Float32Array(seconds * RATE)
  for (const t of [1.5, 2.1, 3, 4.8, 5.4, 6.3, 8.1, 9.2]) {
    const burst = noise(Math.round(0.25 * RATE), 0.9, Math.round(t * 10))
    const start = Math.round(t * RATE)
    for (let i = 0; i < burst.length; i++) {
      const decay = Math.exp(-i / (0.03 * RATE))
      hits[start + i] = burst[i]! * decay + 0.6 * Math.sin((2 * Math.PI * 60 * i) / RATE) * decay
    }
  }
  return { doc, hits }
}

describe('true peak', () => {
  it('true peak finds the peak between samples', () => {
    // a sine at a quarter of the rate, sampled 45° off its crests: samples reach 0.707
    const x = Float32Array.from({ length: 4800 }, (_, i) =>
      Math.sin((Math.PI / 2) * i + Math.PI / 4),
    )
    expect(peak(x)).toBeCloseTo(Math.SQRT1_2, 3)
    expect(db(truePeak([x]))).toBeGreaterThan(-0.4)
    expect(db(truePeak([x]))).toBeLessThan(0.3)
    // a low tone's true peak is its sample peak
    const low = sine(100, 0.2, RATE, 0.5)
    expect(truePeak([low, low])).toBeCloseTo(0.5, 2)
    expect(truePeak([new Float32Array(100)])).toBe(0)
  })

  it('the pieces of a sound read the same true peak as the whole', () => {
    // cut at its crests, where silence at the cut reads as a peak
    const x = Float32Array.from({ length: 4800 }, (_, i) => Math.cos((2 * Math.PI * i) / 48))
    const framed = new Float32Array(TRUE_PEAK_CONTEXT + x.length + TRUE_PEAK_CONTEXT)
    framed.set(x, TRUE_PEAK_CONTEXT)
    const peaks: number[] = []
    for (let i = 0; i < x.length; i += 240)
      peaks.push(
        truePeak(
          [framed.subarray(i, i + 240 + (i + 240 < x.length ? 1 : 2) * TRUE_PEAK_CONTEXT)],
          true,
        ),
      )
    expect(Math.max(...peaks)).toBe(truePeak([x]))
    // inside the sound, away from its own start and end, a cosine of 1 peaks at 1
    expect(Math.max(...peaks.slice(1, -1))).toBeLessThan(1.01)
    expect(truePeak([x.subarray(240, 480)])).toBeGreaterThan(1.03)
  })

  it('loudnessMatch with a true-peak ceiling lands within 0.3 LU and under the ceiling on a peaky mix', async () => {
    const { doc, hits } = peakyFilm()
    const added = await applyAudioOps(doc, [{ op: 'addTrack', name: 'Hits', file: 'hits.wav' }], {
      load: async () => [hits, hits],
    })
    if ('failure' in added) throw new Error(added.failure.error)
    const before = mix(doc)
    // without a limiter the target would put the hits well over 0 dBTP
    const plainGain = -14 - loudness(before, RATE)
    expect(db(truePeak(before)) + plainGain).toBeGreaterThan(2)
    const result = await applyAudioOps(doc, [
      { op: 'loudnessMatch', lufs: -14, truePeakCeilingDb: -1.5 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const out = mix(doc)
    const lufs = loudness(out, RATE)
    const tp = db(truePeak(out))
    expect(Math.abs(lufs - -14)).toBeLessThanOrEqual(0.3)
    expect(tp).toBeLessThanOrEqual(-1.5 + 1e-6)
    expect(result.summary[0]).toContain('true peak')
    // the tracks keep their clips' places and the length
    expect(doc.length).toBe(10 * RATE)
    console.info(
      `loudness ceiling accuracy: ${lufs.toFixed(2)} LUFS (target -14), ${tp.toFixed(2)} dBTP (ceiling -1.5)`,
    )
  })

  it('loudnessMatch with a ceiling on a range limits only the range', async () => {
    const { hits } = peakyFilm()
    const bed = sine(220, 10, RATE, 0.05)
    for (let i = 0; i < hits.length; i++) bed[i]! += hits[i]!
    const doc = AudioDoc.fromChannels([bed, bed.slice()], RATE, 'Mix')
    const untouched = doc.renderTrack('t1', 8 * RATE, 10 * RATE)[0]!
    const result = await applyAudioOps(doc, [
      { op: 'loudnessMatch', from: 0, to: 7, lufs: -16, truePeakCeilingDb: -1 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const range = doc.renderTrack('t1', 0, 7 * RATE)
    expect(Math.abs(loudness(range, RATE) - -16)).toBeLessThanOrEqual(0.3)
    expect(db(truePeak(range))).toBeLessThanOrEqual(-1 + 1e-6)
    expect([...doc.renderTrack('t1', 8 * RATE, 10 * RATE)[0]!]).toEqual([...untouched])
    expect(doc.length).toBe(10 * RATE)
    // the ceiling's range is checked
    const bad = await applyAudioOps(doc, [{ op: 'loudnessMatch', truePeakCeilingDb: -12 }])
    expect('failure' in bad && bad.failure.error).toContain('truePeakCeilingDb')
  })
})
