// SPDX-License-Identifier: Apache-2.0
// Neon strike (docs/spec/motion.md, 9.13; nightmarket's sign, with nightdrive's,
// quarterworld's and palimpsest's tube strikes): each letter strikes in nightmarket's stepped
// pattern (seeded moments and depths), letters 120–260 ms apart, one seeded letter gutters
// twice more once lit; the glow steps with the light. Never more than three flashes a
// second for any letter. A picture or shape strikes as one.
import type { MotionFrame, MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import type { SegmentCell } from '../pieces'
import { lossy, num } from './kit'

/** nightmarket's `strike`: 620 ms of held levels (moment, level) */
const STRIKE: [number, number][] = [
  [0, 0],
  [0.08, 0.85],
  [0.12, 0.06],
  [0.29, 0.6],
  [0.34, 0.03],
  [0.56, 1],
  [0.64, 0.35],
  [0.71, 1],
]
const RUN = 620

/**
 * One letter's held levels (ms from the effect's start, level 0–1): dark until `start`,
 * the strike with seeded moments and depths, and with `dying` two gutters once lit, the
 * first a second after the strike's first flash (≤ 3 flashes in any second).
 */
function levels(start: number, run: number, rand: () => number, dying: boolean) {
  const out: [number, number][] = [[0, 0]]
  let at = start
  STRIKE.forEach(([m, v], i) => {
    if (!i) return
    const span = (m - STRIKE[i - 1]![0]) * run * (0.8 + 0.4 * rand())
    at += span
    // a dip's depth varies; the full light stays full
    out.push([at, v === 1 ? 1 : Math.min(0.9, v * (0.8 + 0.4 * rand()))])
  })
  if (dying) {
    const first = out[1]![0]
    const gutter = Math.max(first + 1010, at + 300)
    out.push([gutter, 0.07], [gutter + 100, 1], [gutter + 220, 0.4], [gutter + 300, 1])
  }
  return out
}

/** held levels as keyframes over the effect (`o`: share of `D`); the glow steps with them */
function frames(list: [number, number][], D: number, glow: number): MotionKeyframe[] {
  const r = (n: number) => Math.round(n * 1e5) / 1e5
  const kf: MotionKeyframe[] = list
    .filter(([t]) => t <= D)
    .map(([t, v], i, all) => ({
      o: r(Math.min(1, t / D)),
      opacity: Math.round(v * 100) / 100,
      // the last step is the sign as designed
      glow: i === all.length - 1 ? 0 : Math.round(glow * v * 100) / 100,
    }))
  kf.push({ o: 1, opacity: 1, glow: 0 })
  return kf
}

/** when each letter strikes and which one gutters, fitted to the run */
function plan(n: number, D: number, seed: number) {
  const rand = mulberry32(seed)
  const run = Math.min(RUN, D)
  const gaps = Array.from({ length: n }, (_, i) => (i ? 120 + rand() * 140 : 0))
  const span = gaps.reduce((a, b) => a + b, 0)
  const k = span > 0 ? Math.min(1, Math.max(0, D - run * 1.25) / span) : 0
  let at = 0
  const starts = gaps.map((g) => (at += g * k))
  // the dying letter: one whose gutters still fit in the run
  const fits = starts.flatMap((s, i) => (s + 1600 <= D && n > 1 ? [i] : []))
  const dying = fits.length ? fits[Math.floor(rand() * fits.length)]! : -1
  return { run, starts, dying, rand }
}

export const neonStrike: MotionEffect = {
  id: 'neon-strike',
  kind: 'entrance',
  duration: 1600,
  easing: 'linear',
  params: { dying: true, glow: 10 },
  sample: (p, { duration, seed, params, type, text }) => {
    if (type === 'text' && text) return {}
    const D = Math.max(1, duration)
    const { run, rand } = plan(1, D, seed)
    const list = levels(0, run, rand, false)
    const now = p * D
    let v = 0
    for (const [t, level] of list) if (t <= now) v = level
    const lit = p >= 1 || now >= list.at(-1)![0]
    const f: MotionFrame = { opacity: p >= 1 ? 1 : v }
    f.glow = lit ? 0 : Math.round(num(params.glow, 10) * v * 100) / 100
    return f
  },
  runtime: (ctx) => {
    if (ctx.type !== 'text' || !ctx.text) return {}
    const by = ctx.split === 'word' || ctx.split === 'line' ? 'word' : 'grapheme'
    const segs = animatedSegments(ctx.text, by)
    const D = Math.max(1, ctx.duration)
    const { run, starts, dying, rand } = plan(segs.length, D, ctx.seed)
    const glow = num(ctx.params.glow, 10)
    const die = ctx.params.dying !== false && ctx.params.dying !== 'false'
    const per: SegmentCell[] = segs.map((_, i) => ({
      k: frames(levels(starts[i]!, run, rand, die && i === dying), D, glow),
      e: 'steps(1,end)',
    }))
    return { seg: { by, n: segs.length, per } }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
