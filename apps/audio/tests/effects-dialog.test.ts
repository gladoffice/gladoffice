// SPDX-License-Identifier: Apache-2.0
// Each effect of the Effects menu applied through its dialog with its settings, checked by
// the sound it leaves (docs/spec/audio.md, Effects). Without a Worker the effect runs inline.
import { describe, expect, it } from 'vitest'
import {
  RATE,
  applyEffect,
  click,
  open,
  ramp,
  saved,
  selectFrames,
  setup,
  sine,
  soundFile,
} from './harness'

setup()

const peak = (x: Float32Array, from = 0, to = x.length) => {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(x[i]!))
  return m
}
const rms = (x: Float32Array, from = 0, to = x.length) => {
  let s = 0
  for (let i = from; i < to; i++) s += x[i]! ** 2
  return Math.sqrt(s / (to - from))
}
/** the strength of one frequency (Goertzel), as an amplitude */
const tone = (x: Float32Array, freq: number, from = 0, to = x.length) => {
  const w = (2 * Math.PI * freq) / RATE
  let re = 0
  let im = 0
  for (let i = from; i < to; i++) {
    re += x[i]! * Math.cos(w * i)
    im -= x[i]! * Math.sin(w * i)
  }
  return (2 * Math.hypot(re, im)) / (to - from)
}

async function withSound(left: Float32Array) {
  await open(soundFile([left, left.slice()]))
  return left
}

describe('audio Effects dialog', () => {
  it('Gain raises the selected part by its dB, one undo step', async () => {
    await withSound(sine(440, 2, 0.2))
    selectFrames(4000, 12000)
    await applyEffect('effect.gain', [6])
    const [out] = await saved()
    expect(peak(out!, 4000, 12000)).toBeCloseTo(0.2 * 10 ** (6 / 20), 2)
    expect(peak(out!, 0, 3900)).toBeCloseTo(0.2, 2)
    click('quick.undo')
    expect(peak((await saved())[0]!, 4000, 12000)).toBeCloseTo(0.2, 2)
  })

  it('Normalize brings the whole track to the peak asked', async () => {
    await withSound(sine(440, 1, 0.1))
    await applyEffect('effect.normalize', [-3])
    expect(peak((await saved())[0]!)).toBeCloseTo(10 ** (-3 / 20), 2)
  })

  it('Fade in starts the selection at silence and Fade out ends it there', async () => {
    await withSound(new Float32Array(2 * RATE).fill(0.5))
    selectFrames(0, 4000)
    await applyEffect('effect.fadeIn')
    selectFrames(12000, 16000)
    await applyEffect('effect.fadeOut')
    const [out] = await saved()
    expect(out![0]).toBeCloseTo(0, 3)
    expect(out![2000]).toBeGreaterThan(0.05)
    expect(out![2000]).toBeLessThan(0.45)
    expect(out![8000]).toBeCloseTo(0.5, 4)
    expect(Math.abs(out![15999]!)).toBeLessThan(0.01)
  })

  it('Loudness match raises a quiet sound toward its target', async () => {
    await withSound(sine(440, 2, 0.02))
    await applyEffect('effect.loudness', [-14])
    expect(rms((await saved())[0]!)).toBeGreaterThan(0.1)
  })

  it('Noise reduction cleans the track with the profile taken from the noise alone', async () => {
    // a second of hiss, then the hiss under a tone
    let seed = 7
    const hiss = Float32Array.from({ length: 2 * RATE }, () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return (seed / 0x7fffffff - 0.5) * 0.1
    })
    const voice = sine(440, 2, 0.4)
    const mixed = hiss.map((v, i) => (i < RATE ? v : v + voice[i]!))
    await withSound(mixed)
    click('effect.noise')
    selectFrames(0, RATE)
    click('dialog.effect.takeProfile')
    selectFrames(0, 0)
    click('dialog.effect.apply')
    await expect
      .poll(() => document.querySelector('[role="dialog"]'), { timeout: 10000 })
      .toBeNull()
    const [out] = await saved()
    expect(rms(out!, 1000, 7000)).toBeLessThan(rms(mixed, 1000, 7000) / 3)
    expect(tone(out!, 440, RATE + 2000, 2 * RATE - 2000)).toBeGreaterThan(0.3)
  })

  it('Remove silence drops a quiet stretch longer than the minimum', async () => {
    const t = sine(440, 0.5)
    await withSound(Float32Array.from([...t, ...new Float32Array(RATE), ...t]))
    await applyEffect('effect.removeSilence', [-50, 0.5])
    const length = (await saved())[0]!.length
    expect(length).toBeLessThan(1.6 * RATE)
    expect(length).toBeGreaterThanOrEqual(RATE)
  })

  it('Pitch raises the frequency by its semitones and keeps the length', async () => {
    await withSound(sine(440, 1))
    await applyEffect('effect.pitch', [12])
    const [out] = await saved()
    expect(out!.length).toBe(RATE)
    expect(tone(out!, 880, 2000, 6000)).toBeGreaterThan(4 * tone(out!, 440, 2000, 6000))
  })

  it('Tempo at 200 % halves the length', async () => {
    await withSound(sine(440, 2))
    await applyEffect('effect.tempo', [200])
    expect(Math.abs((await saved())[0]!.length - RATE)).toBeLessThanOrEqual(RATE / 50)
  })

  it('EQ raises the band its field names', async () => {
    await withSound(sine(1500, 1, 0.1))
    // Low, Low mid, Mid, High mid, High: the mid band +9 dB
    await applyEffect('effect.eq', [0, 0, 9, 0, 0])
    const [out] = await saved()
    expect(tone(out!, 1500, 2000, 6000)).toBeGreaterThan(0.2)
  })

  it('Reverse turns the selected part round', async () => {
    const left = await withSound(ramp(1))
    selectFrames(1000, 2000)
    await applyEffect('effect.reverse')
    const [out] = await saved()
    expect(out![1000]).toBeCloseTo(left[1999]!, 4)
    expect(out![1999]).toBeCloseTo(left[1000]!, 4)
    expect(out![2000]).toBeCloseTo(left[2000]!, 4)
  })
})
