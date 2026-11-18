// SPDX-License-Identifier: Apache-2.0
// The Beta effects of the Effects menu, applied through their dialogs and checked by the
// sound they leave (docs/spec/audio.md, More effects).
import { describe, expect, it } from 'vitest'
import {
  RATE,
  applyEffect,
  click,
  open,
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

async function withSound(left: Float32Array) {
  await open(soundFile([left, left.slice()]))
  return left
}

describe('audio Effects menu, more effects', () => {
  it('Compressor and Limiter apply from the Effects menu as one undo step', async () => {
    await withSound(sine(440, 2, 1))
    selectFrames(0, RATE)
    // Threshold, Ratio, Attack, Release, Makeup gain
    await applyEffect('effect.compressor', [-20, 4, 0.1, 2000, 0])
    let [out] = await saved()
    expect(20 * Math.log10(peak(out!, RATE / 2, RATE))).toBeCloseTo(-15, 0)
    expect(peak(out!, RATE + 100)).toBeCloseTo(1, 2)
    // Input gain, Ceiling, Release: on the whole track
    selectFrames(0, 0)
    await applyEffect('effect.limiter', [6, -3, 50])
    ;[out] = await saved()
    // 24-bit rounding may land one step above
    expect(peak(out!)).toBeLessThanOrEqual(10 ** (-3 / 20) + 1e-6)
    click('quick.undo')
    ;[out] = await saved()
    expect(peak(out!, RATE + 100)).toBeCloseTo(1, 2)
  })
})
