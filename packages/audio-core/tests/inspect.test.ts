// SPDX-License-Identifier: Apache-2.0
// The sections audio_read lists per track (docs/spec/audio.md, AI, Sections).
import { describe, expect, it } from 'vitest'
import { describeAudio } from '../src/inspect'
import { AudioDoc } from '../src/model'
import { noise, sine } from './helpers'

const RATE = 16000

/** amplitude of a sine with the given RMS in dBFS */
const amp = (db: number) => Math.SQRT2 * 10 ** (db / 20)

/**
 * The evaluation take: 1.5 s silence, 4 s quiet tone (-22 dB RMS), 0.8 s of clicks
 * (peaks about 0.6), 4 s louder tone (-12 dB RMS), 1.7 s silence.
 */
function take(): Float32Array {
  const x = new Float32Array(12 * RATE)
  x.set(sine(440, 4, RATE, amp(-22)), 1.5 * RATE)
  // a click every 30 ms: a short decaying spike over a faint hiss
  const from = 5.5 * RATE
  x.set(noise(0.8 * RATE, 0.002), from)
  for (let t = from + 50; t < from + 0.8 * RATE - 40; t += Math.round(0.03 * RATE))
    for (let i = 0; i < 24; i++) x[t + i] = 0.6 * Math.exp(-i / 4) * (i % 2 ? -1 : 1)
  x.set(sine(440, 4, RATE, amp(-12)), 6.3 * RATE)
  return x
}

describe('sections', () => {
  it('sections split a take into silence, quiet tone, clicks, loud tone and silence', () => {
    const d = AudioDoc.fromChannels([take()], RATE, 'Take')
    const track = describeAudio(d).tracks[0]!
    const s = track.sections
    expect(s.map((x) => !!x.clicks)).toEqual([false, false, true, false, false])
    const edges = [0, 1.5, 5.5, 6.3, 10.3, 12]
    s.forEach((x, i) => {
      expect(Math.abs(x.from - edges[i]!)).toBeLessThanOrEqual(0.25)
      expect(Math.abs(x.to - edges[i + 1]!)).toBeLessThanOrEqual(0.25)
    })
    expect(s[0]!.rmsDb).toBeNull()
    expect(s[4]!.rmsDb).toBeNull()
    expect(s[1]!.rmsDb).toBeCloseTo(-22, 0)
    expect(s[3]!.rmsDb).toBeCloseTo(-12, 0)
    expect(s[2]!.peakDb!).toBeGreaterThan(-6)
    expect(s[2]!.peakDb! - s[2]!.rmsDb!).toBeGreaterThan(18)
    // no gaps
    for (let i = 1; i < s.length; i++) expect(s[i]!.from).toBe(s[i - 1]!.to)
    expect(JSON.stringify(s).length).toBeLessThan(500)
  })

  it('a tone with tremolo stays one section and clicks between tones are flagged', () => {
    // the evaluation's take.wav (44.1 kHz): tones with a 3 Hz wobble (0.6 + 0.4 sin), clicks
    // of 20 samples of noise at ±0.6 every 400 samples with zeros between
    const rate = 44100
    const x = new Float32Array(12 * rate)
    const tone = (from: number, to: number, freq: number, a: number) => {
      for (let i = Math.round(from * rate); i < Math.round(to * rate); i++) {
        const t = i / rate - from
        x[i] = a * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)) * Math.sin(2 * Math.PI * freq * t)
      }
    }
    tone(1.5, 5.5, 220, 0.12)
    for (let i = 5.5 * rate, k = 1; i + 20 <= 6.3 * rate; i += 400, k++)
      x.set(noise(20, 0.6, k), i)
    tone(6.3, 10.3, 330, 0.35)
    const s = describeAudio(AudioDoc.fromChannels([x], rate, 'Take')).tracks[0]!.sections
    expect(s.map((p) => !!p.clicks)).toEqual([false, false, true, false, false])
    const edges = [0, 1.5, 5.5, 6.3, 10.3, 12]
    s.forEach((p, i) => {
      expect(Math.abs(p.from - edges[i]!)).toBeLessThanOrEqual(0.1)
      expect(Math.abs(p.to - edges[i + 1]!)).toBeLessThanOrEqual(0.1)
    })
    expect(s[0]!.rmsDb).toBeNull()
    expect(s[1]!.rmsDb!).toBeLessThan(s[3]!.rmsDb! - 6)
    expect(s[2]!.peakDb!).toBeGreaterThan(-6)
  })

  it('a long file keeps at most 16 sections', () => {
    const rate = 8000
    const x = new Float32Array(30 * 60 * rate)
    // 30 minutes of 7-second stretches at -10, -30 and -50 dB, and silence
    const levels = [-10, -30, -50, -Infinity]
    for (let k = 0, t = 0; t < x.length; k++, t += 7 * rate) {
      const db = levels[k % levels.length]!
      if (db > -Infinity) x.set(sine(220, 7, rate, amp(db)).subarray(0, x.length - t), t)
    }
    const d = AudioDoc.fromChannels([x], rate, 'Long')
    const s = describeAudio(d).tracks[0]!.sections
    expect(s.length).toBeGreaterThan(1)
    expect(s.length).toBeLessThanOrEqual(16)
    expect(s[0]!.from).toBe(0)
    expect(s.at(-1)!.to).toBe(1800)
    for (let i = 1; i < s.length; i++) expect(s[i]!.from).toBe(s[i - 1]!.to)
  })
})
