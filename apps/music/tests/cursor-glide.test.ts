// SPDX-License-Identifier: Apache-2.0
// The playing score cursor glides between its placements only when the music moves on
// (docs/testing/background-tabs.md, In front: Music playing).
import { expect, it } from 'vitest'
import { glides } from '../src/score-hit'

const at = (system: number, x: number) => ({ system, x, top: 0, height: 40 })

it('a playing cursor glides forward on its system and jumps on a loop wrap, a seek back or a new system', () => {
  expect(glides(at(0, 100), at(0, 112))).toBe(true)
  // a count-in: placed where it stands
  expect(glides(at(0, 100), at(0, 100))).toBe(true)
  // a loop's wrap or a seek back on the same system
  expect(glides(at(0, 300), at(0, 40))).toBe(false)
  // the next system, or one before it
  expect(glides(at(0, 600), at(1, 20))).toBe(false)
  expect(glides(at(2, 20), at(1, 500))).toBe(false)
  // shown or hidden
  expect(glides(null, at(0, 10))).toBe(false)
  expect(glides(at(0, 10), null)).toBe(false)
})
