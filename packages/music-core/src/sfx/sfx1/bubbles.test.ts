// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './bubbles'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('bubbles', () => {
  it('bubbles passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('bubbles contains many separate unevenly spaced rising pockets instead of a single sustained tone', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const step = Math.round(0.005 * sr)
    const env: number[] = []
    for (let i = 0; i + step < x.length; i += step) env.push(rms(x, i, i + step))
    const events: number[] = []
    for (let i = 2; i + 3 < env.length; i++) {
      if (env[i]! > 0.075 && env[i]! >= env[i - 1]! && env[i]! > env[i + 1]! &&
          env[i]! > 1.42 * env[i - 2]! && (!events.length || i - events[events.length - 1]! > 7)) events.push(i)
    }
    expect(events.length).toBeGreaterThan(7)
    const gaps = events.slice(1).map((v, i) => v - events[i]!)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(4)
  })
})
