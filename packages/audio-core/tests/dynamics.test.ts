// SPDX-License-Identifier: Apache-2.0
// The compressor and the limiter (docs/spec/audio.md, More effects › Compressor and limiter).
import { describe, expect, it } from 'vitest'
import { compress, limit } from '../src/dynamics'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { peak, sine } from './helpers'

const RATE = 8000
const db = (x: number) => 20 * Math.log10(x)
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]))
const level = (length: number, value: number) => new Float32Array(length).fill(value)

describe('compressor', () => {
  it('the compressor turns a loud part down by the ratio above the threshold and leaves a quiet part', () => {
    const settings = { thresholdDb: -20, ratio: 4, attackMs: 0.1, releaseMs: 2000, makeupDb: 0 }
    // 0 dBFS is 20 dB over: 15 dB down, so the peaks land at -20 + 20 / 4 = -15 dBFS
    const [loud] = compress([sine(440, 1, RATE, 1)], RATE, settings)
    expect(db(peak(loud!, RATE / 2))).toBeCloseTo(-15, 0)
    // a part under the threshold keeps every sample
    const quiet = sine(440, 1, RATE, 0.05)
    const [out] = compress([quiet.slice()], RATE, settings)
    expect([...out!]).toEqual([...quiet])
    // the makeup gain raises it all after
    const [raised] = compress([quiet.slice()], RATE, { ...settings, makeupDb: 6 })
    expect(peak(raised!)).toBeCloseTo(0.05 * 10 ** (6 / 20), 4)
  })

  it("the compressor's attack and release follow their times and the channels share one gain", () => {
    const settings = { thresholdDb: -20, ratio: 4, attackMs: 10, releaseMs: 100, makeupDb: 0 }
    const second = RATE
    const left = join(level(second, 0.01), level(second, 1), level(second, 0.01))
    const right = new Float32Array(left.length)
    const [l, r] = compress([left, right], RATE, settings)
    // one attack time after the jump the reduction has gone 63 % of its 15 dB
    const atAttack = second + (10 / 1000) * RATE
    expect(-db(l![atAttack]!)).toBeCloseTo(15 * (1 - Math.exp(-1)), 0)
    expect(-db(l![2 * second - 1]!)).toBeCloseTo(15, 1)
    // one release time after the drop 37 % is left
    const atRelease = 2 * second + (100 / 1000) * RATE
    expect(-db(l![atRelease]! / 0.01)).toBeCloseTo(15 * Math.exp(-1), 0)
    // the silent right channel took the left's gain: it stays silent, never raised
    expect(peak(r!)).toBe(0)
  })
})

describe('limiter', () => {
  it('the limiter keeps every sample under the ceiling and leaves quiet sound alone', () => {
    const half = RATE / 2
    const quiet = sine(440, 0.5, RATE, 0.1)
    const input = join(quiet, sine(440, 0.5, RATE, 1), sine(440, 1, RATE, 0.1))
    const [out] = limit([input.slice()], RATE, { gainDb: 0, ceilingDb: -1, releaseMs: 50 })
    const ceiling = 10 ** (-1 / 20)
    expect(peak(out!)).toBeLessThanOrEqual(ceiling)
    expect(peak(out!, half, 2 * half)).toBeGreaterThan(0.85)
    // before the lookahead the sound is untouched, and long after the release again
    const lookahead = (5 / 1000) * RATE
    for (let i = 0; i < half - lookahead - 1; i++) expect(out![i]).toBe(input[i])
    for (let i = 3 * half; i < input.length; i++) expect(out![i]).toBeCloseTo(input[i]!, 4)
    // the input gain raises a quiet sound up to the ceiling and no further
    const [raised] = limit([sine(440, 1, RATE, 0.5)], RATE, {
      gainDb: 12,
      ceilingDb: -3,
      releaseMs: 50,
    })
    expect(peak(raised!)).toBeLessThanOrEqual(10 ** (-3 / 20))
    expect(peak(raised!)).toBeGreaterThan(0.69)
  })

  it('compressor and limiter ops run on the range as one undo step', async () => {
    const left = sine(440, 2, RATE, 1)
    const doc = AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
    const result = await applyAudioOps(doc, [
      { op: 'compressor', from: 0, to: 1, thresholdDb: -20, ratio: 4, attackMs: 0.1 },
      { op: 'limiter', from: 1, ceilingDb: -6 },
    ])
    expect('failure' in result ? result.failure : null).toBeNull()
    if ('failure' in result) return
    expect(result.summary[0]).toMatch(/^compressed 4:1 above -20 dBFS on 0–1 s of Voice/)
    expect(result.summary[1]).toMatch(/^limited to -6 dBFS on 1–2 s/)
    const [out] = doc.renderTrack(doc.tracks[0]!.id, 0, doc.length)
    expect(db(peak(out!, RATE / 2, RATE))).toBeLessThan(-14)
    expect(peak(out!, RATE)).toBeLessThanOrEqual(10 ** (-6 / 20))
    expect(doc.undo()).toBe(true)
    expect(doc.canUndo).toBe(false)
  })
})
