// SPDX-License-Identifier: Apache-2.0
// The variable-axis text effects (docs/spec/motion.md, 2.14 and 9.14). `axis-morph`: the
// text's weight, width and axes move from `from` to its own while it fades in (as a loop: it
// breathes to `from` and back). `axis-lens`: letters swell near a lens that follows the
// pointer, or drifts on a seeded path as a loop (lens.ts). `axis-wave`: a crest passes
// through the letters in reading order, loop after loop, by the same runtime.
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { mulberry32 } from '../random'
import type { LensPlan } from '../lens'
import { lossy, num } from './kit'

/** axes as an effect names them: weight, width (%) and other axes by tag */
interface Axes {
  w?: number
  s?: number
  v: Record<string, number>
}

const TAG = /^[A-Za-z0-9]{4}$/
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** `"wght 200, wdth 75, CASL 0"` as axes: weight 1–1000, width 50–200 %, other four-letter tags */
export function parseAxes(text: unknown): Axes {
  const out: Axes = { v: {} }
  for (const part of String(text ?? '').split(',')) {
    const [tag, value] = part.trim().split(/\s+/)
    const n = Number(value)
    if (!tag || !TAG.test(tag) || value === undefined || !Number.isFinite(n) || tag === 'ital')
      continue
    if (tag === 'wght') out.w = clamp(n, 1, 1000)
    else if (tag === 'wdth') out.s = clamp(n, 50, 200)
    else out.v[tag] = n
  }
  return out
}

export const axisMorph: MotionEffect = {
  id: 'axis-morph',
  kind: 'entrance',
  duration: 1200,
  easing: (ctx) => (ctx.loop ? 'glide' : 'reveal'),
  params: { from: 'wght 200, wdth 75' },
  keyframes: (ctx) =>
    ctx.loop
      ? [
          { o: 0, ax: 1 },
          { o: 0.5, ax: 0 },
          { o: 1, ax: 1 },
        ]
      : [
          { o: 0, opacity: 0, ax: 0 },
          { o: 0.35, opacity: 1 },
          { o: 1, ax: 1 },
        ],
  runtime: (ctx) => ({
    sty: {
      p: 'axes',
      e: (ctx.easing && ctx.ease) || cssEasing(ctx.loop ? 'glide' : 'reveal')!,
      from: parseAxes(ctx.params.from),
      k: ctx.loop
        ? [
            [0, 1],
            [0.5, 0],
            [1, 1],
          ]
        : [
            [0, 0],
            [1, 1],
          ],
    },
  }),
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'the frame renderer sets the axes at the sampler’s ax (from `from` to the text’s own)',
}

export const axisLens: MotionEffect = {
  id: 'axis-lens',
  kind: 'hover',
  duration: 8000,
  easing: 'linear',
  params: { axes: 'wght 900, wdth 125', radius: 0.14, lift: 0.04, color: '' },
  keyframes: (ctx) =>
    ctx.loop
      ? [
          { o: 0, ph: 0 },
          { o: 1, ph: 1 },
        ]
      : [],
  runtime: (ctx) => {
    const r = mulberry32(ctx.seed)
    const color = String(ctx.params.color ?? '')
    const lens: LensPlan = {
      ...parseAxes(ctx.params.axes),
      r: clamp(num(ctx.params.radius, 0.14), 0.02, 1),
      l: clamp(num(ctx.params.lift, 0.04), 0, 0.5),
      sd: [Math.round(r() * 1e3) / 1e3, Math.round(r() * 1e3) / 1e3],
      d: Math.max(1000, ctx.duration),
    }
    if (/^#[0-9a-f]{6}$/i.test(color)) lens.c = color
    if (ctx.loop) lens.loop = 1
    return { lens }
  },
  reduced: 'none',
  pptx: null,
  video: 'as a loop: the frame renderer places the lens at lens.ts point(plan, t)',
}

export const axisWave: MotionEffect = {
  id: 'axis-wave',
  kind: 'loop',
  duration: 3000,
  easing: 'linear',
  params: { axes: 'wght 900' },
  keyframes: () => [
    { o: 0, ph: 0 },
    { o: 1, ph: 1 },
  ],
  runtime: (ctx) => ({
    lens: {
      ...parseAxes(ctx.params.axes),
      r: 0,
      l: 0,
      sd: [0, 0],
      d: Math.max(1000, ctx.duration),
      loop: 1,
      wave: 1,
    },
  }),
  reduced: 'none',
  pptx: null,
  video: 'the frame renderer places the crest at lens.ts crest(plan, t, at)',
}
