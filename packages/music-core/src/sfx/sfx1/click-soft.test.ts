// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './click-soft'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('click-soft', () => {
  it('click-soft passes common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('click-soft has one damped low-mid knock rather than a bright tick', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const end = Math.round(sr * 0.013)
    const level = rms(x, 0, end)
    const equivalentHz = sr * slopeRms(x, 0, end) / (2 * Math.PI * level)
    expect(equivalentHz).toBeGreaterThan(300)
    expect(equivalentHz).toBeLessThan(750)
    expect(level).toBeGreaterThan(7 * rms(x, Math.round(sr * 0.033), x.length))
  })
})
