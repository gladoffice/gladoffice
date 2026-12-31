// SPDX-License-Identifier: Apache-2.0
// An agent's search of the built-in sounds (docs/spec/sound-effects.md, Agents).
import { expect, it } from 'vitest'
import { findSounds } from './find'
import { SFX, SFX_CATEGORIES } from './list'
import { SFX_META } from './meta'

it('finds sounds by a word with their length, peak and band', async () => {
  const lines = (await findSounds('rain')).split('\n')
  expect(lines.some((l) => l.startsWith('rain-loop: Rain, nature, 8 s, a seamless loop, '))).toBe(
    true,
  )
  const { seconds, peak, band } = SFX_META.applause
  expect((await findSounds('applause')).split('\n')[0]).toBe(
    `applause: Applause, people, ${seconds} s, peak at ${peak} s, ${band[0]}–${band[1]} Hz`,
  )
  // a category finds its sounds, at most `limit`, and says how many more there are
  const nature = SFX.filter((s) => s.category === 'nature').length
  const few = (await findSounds('nature', 2)).split('\n')
  expect(few).toHaveLength(3)
  expect(Number(/^and (\d+) more/.exec(few[2]!)![1])).toBeGreaterThanOrEqual(nature - 2)
})

it('without a match it gives the categories with their counts', async () => {
  const all = await findSounds('')
  expect(all).toContain(`${SFX.length} built-in sounds`)
  for (const c of SFX_CATEGORIES) {
    const n = SFX.filter((s) => s.category === c).length
    expect(all.includes(`${c} (${n})`)).toBe(n > 0)
  }
  expect(await findSounds('qqqq')).toContain('No sound matches "qqqq"')
})
