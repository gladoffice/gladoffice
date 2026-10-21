// SPDX-License-Identifier: Apache-2.0
// Torn reveal (docs/spec/motion.md, 2.4 and 9.9): a torn paper edge (seeded teeth of about
// `tooth` px) rips across from `from`; a light fibre band rides just behind the edge.
import { cssEasing } from '../easing'
import { mulberry32 } from '../random'
import type { EffectContext, MotionEffect } from '../registry'
import { num, polygonCss, sideOf, sweepPolygon, sweepSize, wipeFrom } from './kit'

/** the torn edge: its offsets along the sweep (shares of it) at evenly spaced points across */
function edge(ctx: EffectContext): { teeth: number[]; depth: number } {
  const from = sideOf(ctx.params.from)
  const { along, across } = sweepSize(ctx.box, from)
  const tooth = Math.max(4, num(ctx.params.tooth, 14))
  const n = Math.max(3, Math.min(80, Math.ceil(across / tooth) + 1))
  const rand = mulberry32(ctx.seed)
  const depth = (tooth * 0.9) / along
  const wave = rand() * 6
  return {
    teeth: Array.from(
      { length: n },
      (_, i) => depth * (0.5 * (rand() - 0.5) + 0.3 * Math.sin(wave + (i / n) * 5)),
    ),
    depth,
  }
}

/** the revealed part: everything behind the edge standing at `x` */
function torn(ctx: EffectContext, x: number): number[] {
  const { teeth, depth } = edge(ctx)
  const n = teeth.length
  return sweepPolygon(
    [
      [-depth - 0.02, 0],
      ...teeth.map((t, i): [number, number] => [x + t, i / (n - 1)]),
      [-depth - 0.02, 1],
    ],
    sideOf(ctx.params.from),
  )
}

const ends = (ctx: EffectContext) => {
  const { depth } = edge(ctx)
  return [-depth, 1 + depth * 1.6 + 0.02]
}

export const tornReveal: MotionEffect = {
  id: 'torn-reveal',
  kind: 'entrance',
  duration: 1000,
  easing: 'reveal',
  params: { from: 'left', tooth: 14 },
  keyframes: (ctx) => {
    const [a, b] = ends(ctx)
    return [
      { o: 0, polygon: torn(ctx, a!) },
      { o: 1, polygon: torn(ctx, b!) },
    ]
  },
  runtime: (ctx) => {
    const { teeth, depth } = edge(ctx)
    const from = sideOf(ctx.params.from)
    const n = teeth.length
    const rand = mulberry32(ctx.seed ^ 0x5f3759df)
    const fuzz = teeth.map(() => depth * (0.5 + 0.7 * rand()))
    // the fibre band: from the edge back by a ragged width
    const band = (x: number) =>
      polygonCss(
        sweepPolygon(
          [
            ...teeth.map((t, i): [number, number] => [x + t, i / (n - 1)]),
            ...teeth.map((t, i): [number, number] => [x + t - fuzz[i]!, i / (n - 1)]).reverse(),
          ],
          from,
        ),
      )
    const [a, b] = ends(ctx)
    return {
      ov: [
        {
          st: 'inset:0;background:rgba(255,255,255,.82)',
          kf: [
            {
              offset: 0,
              clipPath: band(a!),
              easing: cssEasing(ctx.easing ?? 'reveal') ?? 'linear',
            },
            { offset: 1, clipPath: band(b! + depth * 1.3) },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: wipeFrom('left'),
  video: 'exact',
}
