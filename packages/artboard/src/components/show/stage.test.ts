// SPDX-License-Identifier: Apache-2.0
// What the show's windows share (docs/spec/editors.md, Presenter view; docs/spec/sound-effects.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Step } from '../../animation/timeline'
import { showSounds, soundWindow } from './stage'

afterEach(() => vi.useRealTimers())

const step = (delay: number, sound?: string) => ({ id: 'a', delay, sound }) as unknown as Step

describe('show stage', () => {
  it("the show's sounds play in the audience window while it is open, else in the presenter's", () => {
    const presenter = { closed: false } as Window
    const audience = { closed: false } as Window
    expect(soundWindow(audience, presenter)).toBe(audience)
    expect(soundWindow(null, presenter)).toBe(presenter)
    expect(soundWindow({ closed: true } as Window, presenter)).toBe(presenter)
  })

  it('each sounding step plays once, at its summed delay, and a new page drops the rest', () => {
    vi.useFakeTimers()
    const played: unknown[] = []
    const sounds = showSounds(
      { play: (s) => played.push(s) },
      'full',
      () =>
        new Map([
          ['pop', 'pop'],
          ['coin', 'coin'],
        ]),
    )
    sounds.steps([step(0, 'pop'), step(300), step(200, 'coin')])
    vi.advanceTimersByTime(100)
    expect(played).toEqual(['pop'])
    sounds.quiet()
    vi.advanceTimersByTime(1000)
    expect(played).toEqual(['pop'])
    sounds.steps([step(0, 'coin')])
    vi.advanceTimersByTime(0)
    expect(played).toEqual(['pop', 'coin'])
  })

  it('without motion no effect sound is scheduled', () => {
    vi.useFakeTimers()
    const played: unknown[] = []
    const sounds = showSounds(
      { play: (s) => played.push(s) },
      'off',
      () => new Map([['pop', 'pop']]),
    )
    sounds.steps([step(0, 'pop')])
    vi.advanceTimersByTime(100)
    expect(played).toEqual([])
  })
})
