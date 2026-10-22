// SPDX-License-Identifier: Apache-2.0
// Sheen (docs/spec/motion.md, 2.8, 9.7 and 9.18): a light band sweeps across the element
// once in 900 ms; as a loop, once every period. At rest the band is outside the element.
// On text it lights the glyphs line by line (`sheen-text`, MotionParts' copy of the text):
// each run's background, clipped to its glyphs, grows (`mark`) until its band has left it.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { r3 } from './units'

/** the share of a run's background the band takes at its right end (`band`, 5–40 %) */
export const sheenShare = (band: unknown) => Math.min(0.4, Math.max(0.05, num(band, 0.14)))

export const sheen: MotionEffect = {
  id: 'sheen',
  kind: 'emphasis',
  duration: 900,
  easing: 'ease-in-out',
  // `band`: the band's width as a share of the element's; `angle` in degrees
  params: { angle: 25, band: 0.14 },
  parts: (ctx): Record<string, MotionKeyframe[]> => {
    const end = r3(Math.min(1, 900 / Math.max(1, ctx.duration)))
    const hold = <T extends object>(last: T) => (end < 1 ? [{ o: 1, ...last }] : [])
    const box = [{ o: 0, xp: -100 }, { o: end, xp: 100 }, ...hold({ xp: 100 })]
    if (ctx.type !== 'text') return { sheen: box }
    // the background grows until the band at its right end has left the run, with a
    // quarter to spare for a slanted band's lower corner
    const out = Math.ceil(1250 / (1 - sheenShare(ctx.params.band))) / 1000
    return {
      sheen: box,
      'sheen-text': [{ o: 0, mark: 0 }, { o: end, mark: out }, ...hold({ mark: out })],
    }
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
