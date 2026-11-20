// SPDX-License-Identifier: Apache-2.0
// High-pass and low-pass filters and de-click (docs/spec/audio.md, More effects › Filters
// and de-click).
import { describe, expect, it } from 'vitest'
import { declick, passFilter } from '../src/filters'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { peak, sine, tone } from './helpers'

const RATE = 44100
const mixOf = (...parts: Float32Array[]) =>
  parts[0]!.map((_, i) => parts.reduce((sum, p) => sum + p[i]!, 0))
const settled = (x: Float32Array, freq: number) => tone(x, freq, RATE, RATE / 4, x.length)

describe('filters and de-click', () => {
  it('the high-pass cuts the lows and keeps the highs, the steeper slope cutting more', () => {
    const input = () => mixOf(sine(50, 1, RATE, 0.4), sine(2000, 1, RATE, 0.4))
    const [gentle] = passFilter([input()], RATE, 'high', 400, 12)
    const [steep] = passFilter([input()], RATE, 'high', 400, 48)
    // 50 Hz is three octaves under 400 Hz: about 36 dB down at 12 dB/oct
    expect(settled(gentle!, 50)).toBeLessThan(0.4 * 10 ** (-30 / 20))
    // on the low tone alone (the high one leaks into the measure): 36 dB more down
    const [low12] = passFilter([sine(50, 1, RATE, 0.4)], RATE, 'high', 400, 12)
    const [low48] = passFilter([sine(50, 1, RATE, 0.4)], RATE, 'high', 400, 48)
    expect(peak(low48!, RATE / 2)).toBeLessThan(peak(low12!, RATE / 2) / 30)
    expect(settled(gentle!, 2000)).toBeCloseTo(0.4, 1)
    expect(settled(steep!, 2000)).toBeCloseTo(0.4, 1)
    // at the cutoff a Butterworth filter is 3 dB down
    const [corner] = passFilter([sine(400, 1, RATE, 0.4)], RATE, 'high', 400, 24)
    expect(settled(corner!, 400)).toBeCloseTo(0.4 * Math.SQRT1_2, 1)
  })

  it('the low-pass cuts the highs and keeps the lows', () => {
    const [out] = passFilter(
      [mixOf(sine(100, 1, RATE, 0.4), sine(8000, 1, RATE, 0.4))],
      RATE,
      'low',
      1000,
      24,
    )
    expect(settled(out!, 100)).toBeCloseTo(0.4, 1)
    expect(settled(out!, 8000)).toBeLessThan(0.4 * 10 ** (-40 / 20))
  })

  it('de-click repairs short clicks and leaves the tone and longer bursts', () => {
    const clean = sine(440, 1, RATE, 0.3)
    const left = clean.slice()
    // three one-frame clicks and a two-frame pop
    for (const at of [5000, 15000, 30000]) left[at]! += 0.5
    left[20000]! -= 0.4
    left[20001]! -= 0.4
    // a 10 ms burst of noise is sound, not a click
    for (let i = 40000; i < 40441; i++) left[i]! += i % 2 ? 0.3 : -0.3
    const right = left.slice()
    const [out, other] = declick([left, right], RATE, { threshold: 10, maxLengthMs: 2 })
    for (const at of [5000, 15000, 20000, 20001, 30000])
      expect(Math.abs(out![at]! - clean[at]!), `frame ${at}`).toBeLessThan(0.02)
    expect(
      peak(
        out!.map((v, i) => v - clean[i]!),
        0,
        39000,
      ),
    ).toBeLessThan(0.02)
    expect(
      peak(
        out!.map((v, i) => v - clean[i]!),
        40000,
        40441,
      ),
    ).toBeGreaterThan(0.2)
    expect([...other!]).toEqual([...out!])
    // a clean tone keeps every sample
    const [same] = declick([clean.slice()], RATE, { threshold: 10, maxLengthMs: 2 })
    expect([...same!]).toEqual([...clean])
  })

  it('high-pass, low-pass and de-click ops run on the range as one undo step', async () => {
    const left = sine(440, 2, RATE, 0.3)
    left[RATE / 2]! += 0.6
    const doc = AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
    const result = await applyAudioOps(doc, [
      { op: 'declick', from: 0, to: 1 },
      // without a range and no select: the whole track (an op's own from/to is not the next op's range)
      { op: 'highPass', frequency: 100, slope: 12 },
      { op: 'lowPass', from: 1, frequency: 4000 },
    ])
    expect('failure' in result ? result.failure : null).toBeNull()
    if ('failure' in result) return
    expect(result.summary).toEqual([
      expect.stringMatching(/^removed clicks from 0–1 s of Voice/),
      expect.stringMatching(/^high-pass at 100 Hz on 0–2 s .*\(the whole track\)$/),
      expect.stringMatching(/^low-pass at 4000 Hz on 1–2 s/),
    ])
    const [out] = doc.renderTrack(doc.tracks[0]!.id, 0, doc.length)
    expect(Math.abs(out![RATE / 2]!)).toBeLessThan(0.35)
    expect(doc.undo()).toBe(true)
    expect(doc.canUndo).toBe(false)
  })
})
