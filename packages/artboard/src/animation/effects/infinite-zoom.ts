// SPDX-License-Identifier: Apache-2.0
// Infinite zoom (docs/spec/motion.md, 6.7 and 9.12): the element zooms on into copies of
// itself nested at its focus. Over a period it scales by `ratio` (ratio^p: a constant speed
// into it) about the focus; each copy is `ratio` times smaller than the one before and zooms
// with it, so at the end of a period the first copy fills the box as the element did at the
// start and the loop is seamless. A picture zooms inside its own frame, which clips it (2.4,
// Inside the frame): the picture part and its copies (`copy-1` …, drawn in the frame by
// ImageBody) move, the box never scales. On anything else (a group of nested pictures) the
// element scales, clipped to its own box, and the copies are `ghost` pieces of it.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, Piece } from '../registry'
import { num } from './kit'

const FRAMES = 24
const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0

/** the zoom's ratio and focus (% of the box) */
function zoomOf(params: Record<string, unknown>) {
  return {
    ratio: Math.min(8, Math.max(1.5, num(params.ratio, 3))),
    fx: Math.min(100, Math.max(0, num(params.fx, 50))),
    fy: Math.min(100, Math.max(0, num(params.fy, 50))),
  }
}

/** how many copies: until the last is under 2 % of the box at the end of a period, at most six */
export function zoomCopies(params: Record<string, unknown>): number {
  const { ratio } = zoomOf(params)
  return Math.min(6, Math.ceil(1 + Math.log(50) / Math.log(ratio)) - 1)
}

/** a layer `scale` times the box, its focus kept in place (moved in % of the box) */
const layer = (o: number, scale: number, fx: number, fy: number): MotionKeyframe => ({
  o,
  scale: r3(scale),
  xp: r3((fx - 50) * (1 - scale)),
  yp: r3((fy - 50) * (1 - scale)),
})

/** copy `j` (0: the largest) over a period: `ratio` times smaller than the one before */
const copyFrames = (j: number, ratio: number, fx: number, fy: number): MotionKeyframe[] =>
  Array.from({ length: FRAMES + 1 }, (_, i) => ({
    ...layer(i / FRAMES, ratio ** (i / FRAMES - (j + 1)), fx, fy),
    opacity: 1,
  }))

export const infiniteZoom: MotionEffect = {
  id: 'infinite-zoom',
  kind: 'loop',
  duration: 8000,
  easing: 'linear',
  params: { ratio: 3, fx: 50, fy: 50 },
  keyframes: ({ params, type }) => {
    if (type === 'image') return []
    const { ratio, fx, fy } = zoomOf(params)
    return Array.from({ length: FRAMES + 1 }, (_, i) => {
      const o = i / FRAMES
      const z = ratio ** o
      // what of the element stays inside its own box
      const k = 1 - 1 / z
      return {
        ...layer(o, z, fx, fy),
        inset: [r3(fy * k), r3((100 - fx) * k), r3((100 - fy) * k), r3(fx * k)],
      }
    })
  },
  // a picture: the picture and its copies zoom inside the frame, which clips them
  parts: ({ params, type }) => {
    if (type !== 'image') return {}
    const { ratio, fx, fy } = zoomOf(params)
    const out: Record<string, MotionKeyframe[]> = {
      picture: Array.from({ length: FRAMES + 1 }, (_, i) =>
        layer(i / FRAMES, ratio ** (i / FRAMES), fx, fy),
      ),
    }
    for (let j = 0; j < zoomCopies(params); j++) out[`copy-${j + 1}`] = copyFrames(j, ratio, fx, fy)
    return out
  },
  pieces: ({ params, box, type }) => {
    if (type === 'image') return []
    const { ratio, fx, fy } = zoomOf(params)
    return Array.from({ length: zoomCopies(params) }, (_, j): Piece => ({
      look: 'ghost',
      x: 0,
      y: 0,
      w: box.width,
      h: box.height,
      // a piece waits unseen until its step plays (player.ts): shown throughout
      kf: copyFrames(j, ratio, fx, fy),
    }))
  },
  reduced: 'none',
  pptx: null,
  video: "exact; a picture's copies are parts in its frame, any other element's are pieces (9.8)",
}
