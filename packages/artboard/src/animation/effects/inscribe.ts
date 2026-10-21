// SPDX-License-Identifier: Apache-2.0
// Inscribe (docs/spec/motion.md, 9.11; arcanum's Inscriber, ephemeris's figures): on a
// group, the children are drawn one after another in document order: a stroke draws on for
// `clamp(length × rate, 150, 900)` ms, the next starting when it is `1 − overlap` done; text
// writes in (26 ms a letter); other children fade in at their turn; the whole fitted to the
// run. With `nib`, a dot of the stroke's colour rides each stroke's head. A lone element
// draws on with the nib.
import { easing } from '../easing'
import type { MotionKeyframe } from '../frame'
import type { Member, MotionEffect, Piece } from '../registry'
import { drawOn } from './draw-on'
import { num } from './kit'
import { r3 } from './kit-gallery'
import { pathPoints } from './path'
import { stroked } from './units'

export const inscribe: MotionEffect = {
  id: 'inscribe',
  kind: 'entrance',
  duration: 2000,
  easing: 'glide',
  params: { rate: 0.9, overlap: 0.45, nib: true, fill: 200 },
  keyframes: (ctx) => (ctx.kids ? [] : drawOn.keyframes!(ctx)),
  parts: (ctx) => (ctx.kids ? {} : drawOn.parts!(ctx)),
  pieces: (ctx): Piece[] => {
    const { route, params, kids } = ctx
    if (kids || !route || !stroked(ctx) || params.nib === false || params.nib === 'false') return []
    // the head is where the glided draw has reached, at each of 24 moments
    const points = pathPoints(route, 48)
    const glide = easing('glide')
    const r = 3.5
    const at = (q: number) => {
      const f = glide(q) * (points.length - 1)
      const i = Math.min(points.length - 2, Math.floor(f))
      const k = f - i
      return {
        x: points[i]!.x + (points[i + 1]!.x - points[i]!.x) * k,
        y: points[i]!.y + (points[i + 1]!.y - points[i]!.y) * k,
      }
    }
    const start = points[0]!
    const end = Math.max(0.5, 1 - num(params.fill, 200) / Math.max(1, ctx.duration))
    const kf: MotionKeyframe[] = Array.from({ length: 25 }, (_, j) => {
      const p = at(j / 24)
      return { o: r3((j / 24) * end), x: r3(p.x - start.x), y: r3(p.y - start.y) }
    })
    kf[0]!.opacity = 0
    kf[1]!.opacity = 1
    kf[23]!.opacity = 1
    kf[24]!.opacity = 0
    return [
      {
        look: 'dot',
        x: r3(start.x - r),
        y: r3(start.y - r),
        w: 2 * r,
        h: 2 * r,
        ...(typeof params.ink === 'string' && params.ink ? { color: params.ink } : {}),
        kf,
      },
    ]
  },
  members: ({ kids = [], params, duration }) => {
    const rate = num(params.rate, 0.9)
    const overlap = Math.min(0.9, Math.max(0, num(params.overlap, 0.45)))
    const list = kids.map((k, index) => {
      const strokes = (k.type === 'line' || k.type === 'shape') && k.length !== undefined
      const d = strokes
        ? Math.min(900, Math.max(150, k.length! * rate))
        : k.type === 'text'
          ? 0
          : 320
      return { index, at: 0, d, strokes, text: k.type === 'text', ink: k.ink }
    })
    // text writes at 26 ms a letter
    for (const m of list)
      if (m.text) m.d = Math.min(900, Math.max(150, (kids[m.index]!.chars ?? 8) * 26))
    let t = 0
    for (const m of list) {
      m.at = t
      t += m.d * (1 - overlap)
    }
    const total = Math.max(1, (list.at(-1)?.at ?? 0) + (list.at(-1)?.d ?? 0) + 380)
    const k = Math.max(0.05, duration) / total
    return list.map((m): Member => ({
      index: m.index,
      at: m.at * k,
      duration: m.d * k,
      ...(m.strokes
        ? {
            params: {
              nib: params.nib !== false && params.nib !== 'false',
              ...(m.ink ? { ink: m.ink } : {}),
            },
          }
        : { effect: m.text ? 'wipe' : 'fade' }),
    }))
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
