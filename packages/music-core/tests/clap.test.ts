// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { renderClap } from '../src/sfx/clap'
import { CLAP_TYPES } from '../src/sfx/claps'
import { svf } from '../src/sfx/dsp'
import { hash32, mulberry32 } from '../src/synth/prng'

it('a synthesized hand clap has a sharp broadband onset, a short body and little bass', () => {
  for (const sr of [22050, 44100])
    for (const type of CLAP_TYPES) {
      const x = renderClap(type, sr, mulberry32(hash32(`clap:${type.id}`)))
      const energy = (a: ArrayLike<number>) => Array.from(a).reduce((sum, v) => sum + v * v, 0)
      const total = energy(x)
      expect(total).toBeGreaterThan(0)
      expect(energy(x.subarray(0, Math.round(sr * 0.005))) / total).toBeGreaterThan(0.3)
      expect(energy(x.subarray(Math.round(sr * 0.08))) / total).toBeLessThan(0.05)
      expect(energy(svf(x, sr, 'low', 200)) / total).toBeLessThan(0.08)
      expect(energy(svf(x, sr, 'high', 3000)) / total).toBeGreaterThan(0.01)
    }
})
