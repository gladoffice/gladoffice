// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './coin-drop'
import { info } from './coin-drop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('coin-drop', () => {
  it('coin-drop passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('coin-drop has separated early table bounces and many faster rim contacts at the end', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const amp = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    for (const onset of [0.196, 0.327, 0.426, 0.502].map(t => t * info.seconds))
      expect(amp(onset, onset + 0.019)).toBeGreaterThan(2 * amp(onset - 0.025, onset - 0.008))
    let bursts = 0
    let previous = 0.005
    for (let at = 0.78; at < 1.3; at += 0.008) {
      const level = amp(at, at + 0.008)
      if (level > 1.75 * previous && level > 0.012) bursts++
      previous = level
    }
    expect(bursts).toBeGreaterThanOrEqual(7)
  })
})
