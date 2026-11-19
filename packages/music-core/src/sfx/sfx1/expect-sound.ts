// SPDX-License-Identifier: Apache-2.0
/**
 * The common expectations of an SFX1 recipe's unit test (TASK.md, section 6): the checks of
 * measure.ts pass at 44.1 kHz and 22.05 kHz, and the sound renders the same every time.
 */
import { expect } from 'vitest'
import { checkSound } from './measure'
import { renderSfx1 } from './render'
import type { Sfx1Module } from './types'

export function expectSound(sound: Sfx1Module): void {
  for (const sr of [44_100, 22_050]) {
    const { errors } = checkSound(sound, sr)
    expect(errors, `${sound.info.id} at ${sr} Hz`).toEqual([])
  }
  const one = renderSfx1(sound, 44_100)
  const two = renderSfx1(sound, 44_100)
  expect(two.length).toBe(one.length)
  expect(two.every((v, i) => v === one[i])).toBe(true)
}
