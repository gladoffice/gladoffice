// SPDX-License-Identifier: Apache-2.0
// A video's film settings (docs/spec/motion/film-post.md, 10.1).
import { describe, expect, it } from 'vitest'
import { createDocument } from '../utils/factory'
import type { ArtboardDocument } from '../types'
import { FILM_DEFAULTS, filmOf, hasLook } from './film'

const video = (film?: unknown): ArtboardDocument =>
  ({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video', film }) as ArtboardDocument

describe('film settings', () => {
  it('film settings default to blur on, 180 degrees, 8 samples and no look', () => {
    const f = filmOf(video())
    expect(f).toEqual(FILM_DEFAULTS)
    expect(f).toMatchObject({ motionBlur: true, shutter: 180, samples: 8, grain: 0 })
    expect(hasLook(f)).toBe(false)
    // a deck or design keeps the field and ignores it
    const deck = { ...video({ grain: 0.5, motionBlur: true }), kind: 'deck' as const }
    expect(filmOf(deck)).toMatchObject({ motionBlur: false, grain: 0 })
  })

  it('film settings clamp out-of-range numbers and ignore wrong types', () => {
    const f = filmOf(
      video({
        motionBlur: 'yes',
        shutter: 720,
        samples: 3.6,
        brightness: 9,
        contrast: Number.NaN,
        saturation: -1,
        temperature: -4,
        grain: '0.4',
        vignette: 0.3,
      }),
    )
    expect(f).toEqual({
      ...FILM_DEFAULTS,
      shutter: 360,
      samples: 4,
      brightness: 1.5,
      saturation: 0,
      temperature: -1,
      vignette: 0.3,
    })
    expect(hasLook(f)).toBe(true)
    expect(filmOf(video({ motionBlur: false })).motionBlur).toBe(false)
    expect(filmOf(video('broken'))).toEqual(FILM_DEFAULTS)
  })
})
