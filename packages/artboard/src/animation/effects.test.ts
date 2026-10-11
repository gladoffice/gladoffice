// SPDX-License-Identifier: Apache-2.0
// A clip that starts with the slide (docs/spec/editors.md, Video and audio).
import { expect, it } from 'vitest'
import { createMedia } from '../media/media'
import type { ElementAnimation } from '../types'
import { effectsOf, playsWithSlide, setPlaysWithSlide } from './effects'

const fade: ElementAnimation = {
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
}

it('Start automatically sees a Play with the page whatever effect comes first', () => {
  const clip = createMedia({ kind: 'video', src: 'blob:clip', mimeType: 'video/mp4' })
  clip.animation = { ...fade }
  expect(playsWithSlide(clip)).toBe(false)
  setPlaysWithSlide(clip, true, 1)
  expect(playsWithSlide(clip)).toBe(true)
  // the entrance it had stays
  expect(effectsOf(clip).map((a) => a.effect)).toEqual(['play', 'fade'])
  // an Animate-panel Play that runs with the page, after the entrance, counts too
  setPlaysWithSlide(clip, false, 0)
  clip.animations = [{ ...fade, effect: 'play', duration: 0, order: 2 }]
  expect(playsWithSlide(clip)).toBe(true)
  setPlaysWithSlide(clip, false, 0)
  expect(playsWithSlide(clip)).toBe(false)
  expect(effectsOf(clip).map((a) => a.effect)).toEqual(['fade'])
})
