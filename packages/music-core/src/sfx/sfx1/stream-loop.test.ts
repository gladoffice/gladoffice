// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './stream-loop'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('stream-loop', () => {
  it('stream-loop passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('stream-loop keeps a midrange babbling bed and many local changes rather than two beach swells', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const step = Math.round(0.04 * sr)
    const windows: number[] = []
    const brightness: number[] = []
    for (let off = 0; off + step <= x.length; off += step) {
      const r = rms(x, off, off + step)
      windows.push(r)
      brightness.push(slopeRms(x, off, off + step) / r)
    }
    const overall = rms(x)
    expect(Math.min(...windows)).toBeGreaterThan(0.50 * overall)
    expect(Math.max(...windows)).toBeLessThan(1.8 * overall)
    let dipsAndRises = 0
    for (let i = 1; i + 1 < windows.length; i++) {
      if (windows[i]! > 1.09 * windows[i - 1]! && windows[i]! > 1.09 * windows[i + 1]!) dipsAndRises++
    }
    expect(dipsAndRises).toBeGreaterThan(8)
    const sorted = brightness.sort((a, b) => a - b)
    expect(sorted[Math.floor(sorted.length * 0.1)]!).toBeGreaterThan(0.08)
    expect(sorted[Math.floor(sorted.length * 0.9)]!).toBeLessThan(0.4)
  })
})
