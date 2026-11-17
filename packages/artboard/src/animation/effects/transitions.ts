// SPDX-License-Identifier: Apache-2.0
// PowerPoint's slide transitions the show plays (docs/spec/editors.md, Transitions), the
// new page's keyframes as the first player had them. Morph outside the show is a fade;
// `random` picks one from the page's seed.
import { easing } from '../easing'
import { fnv1a, mulberry32 } from '../random'
import type { MotionEffect, PptxMapping } from '../registry'
import { blindsTr, checkerboard, newsflash } from './kitsch-transitions'
import { BATCH2_TRANSITIONS } from './transitions-b2'
import { BATCH3_TRANSITIONS } from './transitions-b3'

const transition = (
  id: string,
  keyframes: MotionEffect['keyframes'],
  easing = 'classic',
): MotionEffect => ({
  id,
  kind: 'transition',
  duration: 600,
  easing,
  keyframes,
  reduced: 'fade',
  pptx: { effect: id },
  video: 'the old page is drawn under the new one',
})

/** the side a page transition comes from (`params.from`), else its own */
const fromOf = (ctx: { params?: Record<string, unknown> } | undefined, own: string) => {
  const from = ctx?.params?.from
  return from === 'left' || from === 'right' || from === 'top' || from === 'bottom' ? from : own
}
/** where the new page starts when it slides in from a side (% of the page) */
const SLIDE_FROM: Record<string, { xp: number; yp: number }> = {
  right: { xp: 100, yp: 0 },
  left: { xp: -100, yp: 0 },
  top: { xp: 0, yp: -100 },
  bottom: { xp: 0, yp: 100 },
}
/** the clip that hides the new page before an edge sweeps in from a side */
const SWEEP_FROM: Record<string, [number, number, number, number]> = {
  left: [0, 100, 0, 0],
  right: [0, 0, 0, 100],
  top: [0, 0, 100, 0],
  bottom: [100, 0, 0, 0],
}

/** a transition with its options' defaults (the Animate panel shows them, 9.18) */
const withParams = (t: MotionEffect, params: Record<string, string>): MotionEffect => ({
  ...t,
  params,
})

export const TRANSITIONS: Record<string, MotionEffect> = {
  // `through: 'black'`: black for the first half, then the new page fades in
  fade: withParams(
    transition('fade', (ctx) =>
      ctx?.params?.through === 'black'
        ? [
            { o: 0, opacity: 0 },
            { o: 0.5, opacity: 0 },
          ]
        : [{ o: 0, opacity: 0 }],
    ),
    { through: 'none' },
  ),
  // the slides and sweeps come from `from` (left, right, top, bottom)
  push: withParams(
    transition('push', (ctx) => [{ o: 0, ...SLIDE_FROM[fromOf(ctx, 'right')]! }]),
    { from: 'right' },
  ),
  zoom: transition('zoom', () => [{ o: 0, opacity: 0, scale: 0.92 }]),
  wipe: withParams(
    transition('wipe', (ctx) => [
      { o: 0, inset: SWEEP_FROM[fromOf(ctx, 'left')]! },
      { o: 1, inset: [0, 0, 0, 0] },
    ]),
    { from: 'left' },
  ),
  split: transition('split', () => [
    { o: 0, inset: [0, 50, 0, 50] },
    { o: 1, inset: [0, 0, 0, 0] },
  ]),
  circle: transition('circle', () => [
    { o: 0, circle: [0, 50, 50] },
    { o: 1, circle: [75, 50, 50] },
  ]),
  cover: withParams(
    transition('cover', (ctx) => [{ o: 0, ...SLIDE_FROM[fromOf(ctx, 'right')]! }]),
    { from: 'right' },
  ),
  uncover: withParams(
    transition('uncover', (ctx) => [
      { o: 0, inset: SWEEP_FROM[fromOf(ctx, 'right')]! },
      { o: 1, inset: [0, 0, 0, 0] },
    ]),
    { from: 'right' },
  ),
  // a dissolve appears in coarse steps, as PowerPoint's speckles do
  dissolve: transition('dissolve', () => [{ o: 0, opacity: 0 }], 'steps(8,end)'),
  // batch 1 (docs/spec/motion.md, 9.7): PowerPoint plays the nearest of its own
  ...batch1(),
  // the kitsch family's (docs/spec/motion.md, 3.12 and 9.8)
  checkerboard: {
    ...transition('checkerboard', checkerboard, 'linear'),
    ...kitsch(900, 'dissolve'),
  },
  'blinds-tr': { ...transition('blinds-tr', blindsTr, 'ease-out'), ...kitsch(800, 'wipe') },
  newsflash: { ...transition('newsflash', newsflash, 'ease-out'), ...kitsch(1000, 'zoom') },
  // batch 2 (docs/spec/motion.md, 2.11 and 9.10): exports carry their CSS when used
  ...BATCH2_TRANSITIONS,
  // batch 3 (docs/spec/motion.md, 9.12): the app transitions and the film burn, when used
  ...BATCH3_TRANSITIONS,
}

/** a kitsch transition's own time and PowerPoint's nearest transition (the notice lists it) */
function kitsch(duration: number, nearest: string): { duration: number; pptx: PptxMapping } {
  return { duration, pptx: { effect: nearest, lossy: true } }
}

/** the kitsch transitions: `random` never picks them; exports carry their CSS when used */
export const KITSCH_TRANSITIONS = ['checkerboard', 'blinds-tr', 'newsflash']

/** what `random` picks from: PowerPoint's own (not the kitsch ones, not batch 1's) */
export const PLAYED_TRANSITIONS = [
  'fade',
  'push',
  'zoom',
  'wipe',
  'split',
  'circle',
  'cover',
  'uncover',
  'dissolve',
]

/** the batch 1 transitions (docs/spec/motion.md, 9.7), each with PowerPoint's nearest */
function batch1(): Record<string, MotionEffect> {
  const nearest = (
    id: string,
    duration: number,
    easing: string,
    effect: 'push' | 'wipe',
    keyframes: MotionEffect['keyframes'],
  ): MotionEffect => ({
    ...transition(id, keyframes, easing),
    duration,
    pptx: { effect, lossy: true },
  })
  const r3 = (n: number) => Math.round(n * 1000) / 1000
  // a ragged bristle edge, the same every time (the CSS is generated once)
  const random = mulberry32(fnv1a('brush-wipe'))
  const bristles = Array.from({ length: 11 }, () => r3(random() * 14 - 7))
  /** a clip whose edge, at `at` (% across), has `offsets` down its height */
  const sweep = (at: number, offsets: number[]) => [
    -1,
    0,
    ...offsets.flatMap((d, j) => [r3(at + d), r3((100 * j) / (offsets.length - 1))]),
    -1,
    100,
  ]
  // an eraser's rounded strokes: four bumps down the page
  const strokes = Array.from({ length: 21 }, (_, j) =>
    r3(6 * Math.abs(Math.sin((Math.PI * 4 * j) / 20))),
  )
  /** six columns rising one after another, 60 ms apart in 800 ms, as one comb-shaped clip */
  const columns = (o: number) => {
    const n = 6
    const lag = 0.075
    const settle = easing('settle')
    const out = [0, 100]
    for (let i = 0; i < n; i++) {
      const u = Math.min(1, Math.max(0, (o - i * lag) / (1 - (n - 1) * lag)))
      const top = r3(100 * (1 - settle(u)))
      const x0 = r3((100 * i) / n)
      const x1 = r3((100 * (i + 1)) / n)
      out.push(x0, 100, x0, top, x1, top, x1, 100)
    }
    return [...out, 100, 100]
  }
  return {
    'parallax-push': nearest('parallax-push', 1000, 'glide', 'push', () => [
      { o: 0, xp: 100, yp: 0 },
    ]),
    'brush-wipe': nearest('brush-wipe', 900, 'reveal', 'wipe', () => [
      { o: 0, polygon: sweep(-8, bristles) },
      { o: 1, polygon: sweep(108, bristles) },
    ]),
    'plate-slide': nearest('plate-slide', 900, 'settle', 'push', () => [
      { o: 0, opacity: 0, xp: 3, yp: -2, plates: [14, -8] },
      { o: 0.45, opacity: 1, xp: -0.5, yp: 0.3, plates: [6, -3] },
      { o: 0.75, xp: 0.15, yp: 0, plates: [1.5, -1] },
      { o: 1, xp: 0, yp: 0, plates: [0, 0] },
    ]),
    // an eraser reveals the new page fully: only the clip moves (motion/build-foundation.md)
    'eraser-wipe': nearest('eraser-wipe', 800, 'glide', 'wipe', () => [
      { o: 0, polygon: sweep(-7, strokes) },
      { o: 1, polygon: sweep(101, strokes) },
    ]),
    'grid-push': nearest('grid-push', 800, 'linear', 'push', () =>
      Array.from({ length: 17 }, (_, k) => ({ o: r3(k / 16), polygon: columns(k / 16) })),
    ),
  }
}
