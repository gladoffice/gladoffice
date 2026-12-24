// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  eq,
  fadeIn,
  fadeOut,
  gain,
  loudness,
  loudnessMeter,
  matchLoudness,
  normalize,
  removeSilence,
  reverse,
} from '../src/effects'
import { reduceNoise } from '../src/noise'
import { pitch, tempo } from '../src/stretch'
import { frequency, noise, peak, rms, sine, tone } from './helpers'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'

const RATE = 48000
const db = (x: number) => 20 * Math.log10(x)

describe('effects', () => {
  it('gain and normalize reach the asked peak', () => {
    const [a] = gain([sine(440, 0.5, RATE, 0.5)], 6)
    expect(peak(a!)).toBeCloseTo(0.5 * 10 ** (6 / 20), 3)
    const [b, c] = normalize([sine(440, 0.5, RATE, 0.2), sine(330, 0.5, RATE, 0.1)], -1)
    expect(db(Math.max(peak(b!), peak(c!)))).toBeCloseTo(-1, 3)
    // both channels move by the same gain
    expect(peak(c!) / peak(b!)).toBeCloseTo(0.5, 2)
  })

  it('fades start and end at zero', () => {
    const [a] = fadeIn([new Float32Array(1000).fill(0.8)])
    expect(a![0]).toBe(0)
    expect(a![999]).toBeCloseTo(0.8, 2)
    const [b] = fadeOut([new Float32Array(1000).fill(0.8)])
    expect(b![0]).toBeCloseTo(0.8, 5)
    expect(b![999]).toBe(0)
  })

  it('loudness match lands within 0.5 LU of the target', () => {
    // a 1 kHz sine at -20 dBFS reads -23 LUFS in one channel, -20 LUFS in two (BS.1770)
    expect(Math.abs(loudness([sine(1000, 4, RATE, 0.1)], RATE) + 23)).toBeLessThan(0.3)
    const quiet = [sine(1000, 4, RATE, 0.1), sine(1000, 4, RATE, 0.1)]
    expect(Math.abs(loudness(quiet, RATE) + 20)).toBeLessThan(0.3)
    const loud = matchLoudness(quiet, RATE, -16)
    expect(Math.abs(loudness(loud, RATE) + 16)).toBeLessThan(0.5)
    // silence and gating: a quiet stretch does not pull the reading down
    const gapped = [new Float32Array(RATE * 8)]
    gapped[0]!.set(sine(1000, 4, RATE, 0.1))
    expect(
      Math.abs(loudness(gapped, RATE) - loudness([sine(1000, 4, RATE, 0.1)], RATE)),
    ).toBeLessThan(0.5)
  })

  it('the streamed meter reads what the whole-buffer meter reads', () => {
    const left = noise(3 * RATE, 0.2)
    const right = sine(220, 3, RATE, 0.3)
    const whole = loudness([left.slice(), right.slice()], RATE)
    const meter = loudnessMeter(RATE, 2)
    // windows of odd lengths, as an export's mix comes
    for (let at = 0; at < left.length; at += 7001)
      meter.add([left.subarray(at, at + 7001), right.subarray(at, at + 7001)])
    expect(meter.lufs()).toBeCloseTo(whole, 6)
    expect(loudnessMeter(RATE, 2).lufs()).toBe(-Infinity)
  })

  it('remove silence drops quiet stretches longer than the minimum', () => {
    const x = new Float32Array(RATE * 3)
    x.set(sine(440, 1, RATE), 0)
    // 0.2 s gap (kept, shorter than the minimum), then a 0.5 s gap (dropped)
    x.set(sine(440, 0.5, RATE), RATE * 1.2)
    x.set(sine(440, 0.8, RATE), RATE * 2.2)
    const [out] = removeSilence([x], RATE, -50, 0.3)
    const length = out!.length / RATE
    expect(length).toBeGreaterThan(2.45)
    expect(length).toBeLessThan(2.6)
  })

  it('tempo changes the length and keeps the pitch of a sine', () => {
    const x = sine(440, 2, RATE)
    const [faster] = tempo([x], RATE, 1.25)
    expect(faster!.length / x.length).toBeCloseTo(1 / 1.25, 2)
    expect(frequency(faster!, RATE, RATE * 0.2, RATE * 1.4)).toBeCloseTo(440, -1)
    const [slower] = tempo([x], RATE, 0.8)
    expect(slower!.length / x.length).toBeCloseTo(1.25, 2)
    expect(Math.abs(frequency(slower!, RATE, RATE * 0.2, RATE * 2) - 440)).toBeLessThan(3)
  })

  it('tempo keeps the level of channels that cancel each other', () => {
    const x = sine(440, 2, RATE)
    const [left] = tempo([x, x.map((v) => -v)], RATE, 1.25)
    const [alone] = tempo([x], RATE, 1.25)
    expect(left).toEqual(alone)
    // from halfway only, where a sum of the whole sound still has power
    const level = (y: Float32Array) =>
      10 * Math.log10(y.slice(RATE, RATE * 1.4).reduce((sum, v) => sum + v * v, 0))
    for (const factor of [0.8, 1.1, 1.25])
      for (const freq of [220, 300, 440, 523.25, 700]) {
        const s = sine(freq, 2, RATE)
        const [part] = tempo([s, s.map((v, i) => (i < RATE ? v : -v))], RATE, factor)
        const [mono] = tempo([s], RATE, factor)
        expect(Math.abs(level(part!) - level(mono!)), `${freq} Hz at ${factor}`).toBeLessThan(0.3)
      }
  })

  it('tempo ends at a rate too low for its frames', () => {
    expect(tempo([new Float32Array(100).fill(0.1)], 20, 1.25)[0]).toHaveLength(80)
  })

  it("pitch moves a sine's frequency and keeps the length", () => {
    const x = sine(440, 2, RATE)
    const [up] = pitch([x], RATE, 12)
    expect(up!.length).toBe(x.length)
    expect(Math.abs(frequency(up!, RATE, RATE * 0.2, RATE * 1.8) - 880)).toBeLessThan(5)
    const [down] = pitch([x], RATE, -5)
    expect(
      Math.abs(frequency(down!, RATE, RATE * 0.2, RATE * 1.8) - 440 * 2 ** (-5 / 12)),
    ).toBeLessThan(3)
  })

  it('noise reduction lowers the noise floor and keeps the tone', () => {
    const length = RATE * 3
    const hiss = noise(length, 0.05, 7)
    const x = new Float32Array(length)
    // one second of hiss alone, then a tone over the hiss
    for (let i = 0; i < length; i++)
      x[i] = hiss[i]! + (i >= RATE ? 0.3 * Math.sin((2 * Math.PI * 440 * i) / RATE) : 0)
    const profile = [x.slice(0, RATE)]
    const [out] = reduceNoise([x], RATE, profile)
    expect(out!.length).toBe(length)
    const before = rms(x, RATE * 0.2, RATE * 0.8)
    const after = rms(out!, RATE * 0.2, RATE * 0.8)
    expect(db(after / before)).toBeLessThan(-10)
    const toneBefore = tone(x, 440, RATE, RATE * 1.5, RATE * 2.5)
    const toneAfter = tone(out!, 440, RATE, RATE * 1.5, RATE * 2.5)
    expect(Math.abs(db(toneAfter / toneBefore))).toBeLessThan(1)
  })

  it('the EQ boosts its band and leaves the others', () => {
    // inside each band: below the low shelf, the peaks' centres, above the high shelf
    const freqs = [30, 400, 1500, 5000, 16000]
    for (let band = 0; band < 5; band++) {
      const gains = [0, 0, 0, 0, 0]
      gains[band] = 9
      for (let f = 0; f < 5; f++) {
        const x = sine(freqs[f]!, 1, RATE, 0.1)
        const [y] = eq([x.slice()], RATE, gains)
        const change = db(
          tone(y!, freqs[f]!, RATE, RATE * 0.5) / tone(x, freqs[f]!, RATE, RATE * 0.5),
        )
        if (f === band) expect(change).toBeGreaterThan(7)
        else expect(Math.abs(change)).toBeLessThan(2)
      }
    }
  })

  it('reverse turns the samples round', () => {
    const [a] = reverse([Float32Array.of(1, 2, 3)])
    expect([...a!]).toEqual([3, 2, 1])
  })

  it('noise reduction, tempo and pitch report their share done up to 1', async () => {
    const part = [sine(440, 0.5, RATE, 0.3), sine(440, 0.5, RATE, 0.3)]
    const shares = (run: (progress: (share: number) => void) => unknown) => {
      const seen: number[] = []
      run((share) => seen.push(share))
      return seen
    }
    for (const seen of [
      shares((p) => reduceNoise(part, RATE, [noise(RATE / 5, 0.01)], 24, p)),
      shares((p) => tempo(part, RATE, 1.25, p)),
      shares((p) => pitch(part, RATE, 3, p)),
    ]) {
      expect(seen.length).toBeGreaterThan(2)
      expect(seen.every((share, i) => share >= (seen[i - 1] ?? 0) && share <= 1)).toBe(true)
      expect(seen.at(-1)).toBe(1)
    }
    // the ops pass the batch's progress on
    const doc = AudioDoc.fromChannels(part, RATE, 'tone')
    const seen: number[] = []
    const result = await applyAudioOps(doc, [{ op: 'tempo', speed: 120 }], {
      progress: (share) => seen.push(share),
    })
    expect('failure' in result).toBe(false)
    expect(seen.at(-1)).toBe(1)
  })
})
