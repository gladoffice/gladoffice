// SPDX-License-Identifier: Apache-2.0
// Explode and callout draw (docs/spec/motion.md, 9.11; escapement's caliber, millefeuille's
// layers, facet's callouts): on a group, the parts (children that are not lines or text)
// start gathered on the group's centre along `axis` and spread to their places in
// overlapping windows (escapement's: 56 % of the part phase each, 8 % apart, nearest
// first), lifted on the way; once they are 80 % settled each leader line draws on and the
// label nearest it fades in with it. `callout-draw` is the callouts alone.
import type { MotionKeyframe } from '../frame'
import type { Kid, Member, MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { centre, r3 } from './kit-gallery'

const isCallout = (k: Kid) => k.type === 'line' || k.type === 'text'

/** the callouts from `start` ms: lines top to bottom, each label with the line nearest it */
function callouts(kids: readonly Kid[], start: number, D: number): Member[] {
  const lines = kids
    .map((k, index) => ({ k, index }))
    .filter(({ k }) => k.type === 'line')
    .sort((a, b) => a.k.y - b.k.y)
  const labels = kids.map((k, index) => ({ k, index })).filter(({ k }) => k.type === 'text')
  const left = Math.max(1, D - start)
  const st = lines.length > 1 ? Math.min(60, (left * 0.4) / (lines.length - 1)) : 0
  const run = Math.max(1, Math.min(700, left - st * Math.max(0, lines.length - 1)))
  const at = new Map<number, number>()
  lines.forEach(({ index }, i) => at.set(index, start + i * st))
  const out: Member[] = lines.map(({ index }) => ({
    index,
    at: at.get(index)!,
    duration: run,
    effect: 'draw-on',
  }))
  labels.forEach(({ k, index }, i) => {
    const c = centre(k)
    let best = -1
    let dist = Infinity
    for (const { k: line, index: li } of lines) {
      const d = Math.hypot(centre(line).x - c.x, centre(line).y - c.y)
      if (d < dist) [best, dist] = [li, d]
    }
    out.push({
      index,
      at: best >= 0 ? at.get(best)! : start + i * st,
      duration: run,
      effect: 'fade',
    })
  })
  return out
}

export const explode: MotionEffect = {
  id: 'explode',
  kind: 'entrance',
  duration: 1800,
  easing: 'glide',
  params: { gather: 0, lift: 10, callouts: true },
  keyframes: ({ kids, params }): MotionKeyframe[] => {
    if (kids) return []
    // a part of an exploded group: from its gathered place, lifted on the way
    if (params.dx === undefined)
      return [
        { o: 0, opacity: 0, scale: 0.94 },
        { o: 0.4, opacity: 1 },
      ]
    const at = Math.min(0.95, Math.max(0, num(params.at, 0)))
    const end = Math.min(1, Math.max(at + 0.01, at + num(params.run, 1)))
    const from = { x: num(params.dx, 0), y: num(params.dy, 0), lift: 0 }
    return [
      { o: 0, ...from },
      ...(at > 0 ? [{ o: r3(at), ...from }] : []),
      { o: r3((at + end) / 2), lift: num(params.lift, 10) },
      { o: r3(end), x: 0, y: 0, lift: 0 },
    ]
  },
  members: ({ kids = [], params, duration, box }) => {
    const D = Math.max(1, duration)
    const withCallouts = params.callouts !== false && params.callouts !== 'false'
    const parts = kids.map((k, index) => ({ k, index })).filter(({ k }) => !isCallout(k))
    const hasCallouts = withCallouts && kids.some(isCallout)
    const P = hasCallouts ? 0.72 * D : D
    const axis = String(params.axis || (box.width >= box.height ? 'x' : 'y'))
    const mid = { x: box.width / 2, y: box.height / 2 }
    const keep = Math.min(1, Math.max(0, num(params.gather, 0)))
    // nearest the centre first: they move least
    parts.sort(
      (a, b) =>
        Math.hypot(centre(a.k).x - mid.x, centre(a.k).y - mid.y) -
          Math.hypot(centre(b.k).x - mid.x, centre(b.k).y - mid.y) || a.index - b.index,
    )
    const n = parts.length
    // escapement's windows: each 0.56 wide, 0.08 apart
    const run = P / (1 + (n - 1) / 7)
    const st = n > 1 ? run / 7 : 0
    const out: Member[] = parts.map(({ k, index }, i) => {
      const c = centre(k)
      const dx = axis === 'y' ? 0 : (mid.x - c.x) * (1 - keep)
      const dy = axis === 'x' ? 0 : (mid.y - c.y) * (1 - keep)
      return {
        index,
        at: 0,
        duration: D,
        params: {
          dx: r3(dx),
          dy: r3(dy),
          lift: num(params.lift, 10),
          at: r3((i * st) / D),
          run: r3(run / D),
        },
      }
    })
    if (!hasCallouts) return out
    // the callouts once the last part is 80 % settled
    return [...out, ...callouts(kids, n ? st * (n - 1) + 0.8 * run : 0, D)]
  },
  reduced: 'fade',
  pptx: lossy('zoom'),
  video: 'exact',
}

export const calloutDraw: MotionEffect = {
  id: 'callout-draw',
  kind: 'entrance',
  duration: 900,
  easing: 'glide',
  keyframes: ({ kids }) =>
    kids
      ? []
      : [
          { o: 0, inset: [0, 100, 0, 0] },
          { o: 1, inset: [0, 0, 0, 0] },
        ],
  members: ({ kids = [], duration }) => callouts(kids, 0, Math.max(1, duration)),
  reduced: 'fade',
  pptx: lossy('wipe', 'left'),
  video: 'exact',
}
