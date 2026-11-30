// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { decay, fadeIn, mtof, release, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, pitchOf } from './family'

/** Reference voices the harness must accept: a held sine-plus-harmonics and a struck one. */
const tone = (struck: boolean): Voice => ({
  group: 'synth',
  author: 'Claude Opus 5.5 medium',
  range: [24, 108],
  params: { release: { default: 0.1, min: 0.01, max: 2, step: 0.01, unit: 's' } },
  seconds: (p, hold) => (struck ? Math.min(hold, 3) : hold) + p.release!,
  render({ f, hold, p, sr, n }) {
    const out = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const t = (2 * Math.PI * f * i) / sr
      out[i] = 0.5 * Math.sin(t) + (2 * f < sr / 2 ? 0.2 * Math.sin(2 * t) : 0)
    }
    if (struck) decay(out, sr, 2)
    fadeIn(out, sr, 0.003)
    release(out, sr, struck ? Math.min(hold, 3) : hold, p.release!)
    return out
  },
})

checkFamily(
  'reference',
  { held: tone(false), struck: tone(true) },
  {
    budget: 30,
    sustained: ['held'],
  },
)

it('pitch estimate is within 2 cents on a sawtooth and a missing fundamental', () => {
  const sr = 44_100
  for (const m of [21, 40, 69, 96, 108]) {
    const f = mtof(m)
    const saw = new Float64Array(sr)
    const hollow = new Float64Array(sr)
    for (let k = 1; k * f < sr / 2 && k < 40; k++)
      for (let i = 0; i < sr; i++) {
        const v = Math.sin((2 * Math.PI * k * f * i) / sr) / k
        saw[i] = saw[i]! + v
        if (k > 1) hollow[i] = hollow[i]! + v
      }
    expect(Math.abs(cents(pitchOf(saw, f), f)), `saw ${m}`).toBeLessThan(2)
    if (m <= 96) expect(Math.abs(cents(pitchOf(hollow, f), f)), `hollow ${m}`).toBeLessThan(2)
  }
})
