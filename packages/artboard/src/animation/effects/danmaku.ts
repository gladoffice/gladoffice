// SPDX-License-Identifier: Apache-2.0
// Danmaku (docs/spec/motion.md, 2.3 H and 9.8): a text box's paragraphs are on-screen
// comments flying right to left across the page, each in a seeded lane of the box at a
// seeded speed, one starting every `density` ms. A loop; livestream pages keep it going.
// The period is long enough for the slowest line to cross the page (else its speed would be
// lost to the period), but a `stop` keeps it within the stop (or the element's own time).
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'
import { EPS, r2, rng } from './humour'
import { num } from './kit'

/** the page's px a line flies: from the page's right edge until past its left one */
const crossing = ({ box, page }: EffectContext) => page.width + box.width

/** ms of one period: a whole crossing at the slowest seeded speed takes 95 % of it */
const period = (ctx: EffectContext) => {
  const slowest = Math.max(20, num(ctx.params.speed, 220) - 40) * (ctx.page.width / 1920)
  const need = Math.ceil(((crossing(ctx) / slowest) * 1000) / 0.95)
  const stop = num(ctx.params.stop, 0)
  return Math.max(ctx.duration, stop > 0 ? Math.min(need, stop) : need)
}

export const danmaku: MotionEffect = {
  id: 'danmaku',
  kind: 'loop',
  duration: 8000,
  easing: 'linear',
  paragraphs: true,
  // a livestream effect: it loops until the page leaves (docs/spec/motion.md, 9.5)
  params: { lanes: 6, speed: 220, density: 600, stop: 0 },
  period,
  keyframes: ({ box, page, params, seed, part, duration }) => {
    const { index, count } = part ?? { index: 0, count: 1 }
    const next = rng(seed, `line ${index}`)
    const lanes = Math.max(1, Math.round(num(params.lanes, 6)))
    // the line's own place, and the lane it flies in (both in the box)
    const rest = box.y + ((index + 0.5) * box.height) / count
    const lane = box.y + ((Math.floor(next() * lanes) + 0.5) * box.height) / lanes
    const speed = (Math.max(20, num(params.speed, 220) - 40 + next() * 80) * page.width) / 1920
    // from the page's right edge until past its left one
    const from = page.width - box.x
    const to = -(box.x + box.width)
    const flight = Math.min(0.95, ((from - to) / Math.max(1, speed) / duration) * 1000)
    const start = ((index * num(params.density, 600) + next() * 200) % duration) / duration
    const x = (o: number) => r2(from + (to - from) * (o / flight))
    const y = r2(lane - rest)
    const line = (o: number, x: number, opacity: number): MotionKeyframe => ({ o, x, y, opacity })
    const end = start + flight
    if (end <= 1)
      return [
        line(0, from, 0),
        line(Math.max(0, start - EPS), from, 0),
        line(start, from, 1),
        line(end, to, 1),
        line(Math.min(1, end + EPS), from, 0),
        line(1, from, 0),
      ]
    // the flight wraps round the end of the period
    const wrap = end - 1
    return [
      line(0, x(1 - start), 1),
      line(wrap, to, 1),
      line(wrap + EPS, from, 0),
      line(start - EPS, from, 0),
      line(start, from, 1),
      line(1, x(1 - start), 1),
    ]
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; loops for the time of the page',
}
