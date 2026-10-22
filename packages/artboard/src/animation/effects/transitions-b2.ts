// SPDX-License-Identifier: Apache-2.0
// The batch-2 page transitions (docs/spec/motion.md, 2.11): keyframes on the new page, as
// the kept ones are. Seeded ones take their seed from their id, so the CSS generated once
// from them is the same everywhere. `pptx` is the PowerPoint 2007 transition written (as
// the fallback of a native one, else alone: `lossy`, listed in the export notice).
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, PptxMapping } from '../registry'
import { fnv1a, mulberry32, valueNoise } from '../random'
import { baked, round } from './kit-b2'

const transition = (
  id: string,
  duration: number,
  pptx: PptxMapping,
  keyframes: () => MotionKeyframe[],
  easing = 'linear',
  origin?: string,
): MotionEffect => ({
  id,
  kind: 'transition',
  duration,
  easing,
  keyframes,
  reduced: 'fade',
  pptx,
  video: 'the old page is drawn under the new one',
  ...(origin ? { origin } : {}),
})

/** the part of the box with x + y ≥ c (in %), as five points: a corner growing from bottom right */
function corner(c: number): number[] {
  if (c >= 100) return [c - 100, 100, 100, 100, 100, c - 100, 100, c - 100, c - 100, 100]
  return [0, 100, 100, 100, 100, 0, c, 0, 0, c]
}

/** the opening between draped curtains, `w` its half width at the bottom (%) */
function drapes(w: number): number[] {
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i <= 6; i++) {
    const y = (100 * i) / 6
    // gathered at the top, falling open towards the floor
    const half = w * (0.55 + 0.45 * (y / 100) ** 1.5)
    left.push(round(50 - half), round(y))
    right.unshift(round(50 + half), round(y))
  }
  return [...left, ...right]
}

/** a seeded blot of ink about (cx, cy), radius r (%); batch 3's film burn shares it */
export function blot(seed: number, cx: number, cy: number, r: number): number[] {
  const out: number[] = []
  for (let i = 0; i < 28; i++) {
    const a = (2 * Math.PI * i) / 28
    const k = r * (1 + 0.3 * (valueNoise(seed, i / 3) - 0.5))
    out.push(round(cx + k * Math.cos(a)), round(cy + k * Math.sin(a)))
  }
  return out
}

/** a seeded jagged tear down the page at `x` (%): the part left of it */
function tear(offsets: number[], x: number): number[] {
  const out = [-1, -1]
  offsets.forEach((d, i) => out.push(round(x + d), round((100 * i) / (offsets.length - 1))))
  out.push(-1, 101)
  return out
}

/** a six-bladed aperture of radius `r` (%) turned by `turn` degrees */
function aperture(r: number, turn: number): number[] {
  const out: number[] = []
  for (let i = 0; i < 6; i++) {
    const a = ((60 * i + turn) * Math.PI) / 180
    out.push(round(50 + r * Math.cos(a)), round(50 + r * Math.sin(a)))
  }
  return out
}

/**
 * Blocks of a 16 × 9 grid shown in `steps` seeded steps: each step's blocks as one even-odd
 * polygon (runs of shown blocks per row, joined to the corner by zero-width bridges).
 */
function blocks(seed: number, steps: number): number[][] {
  const rand = mulberry32(seed)
  const cols = 16
  const rows = 9
  const step = Array.from({ length: cols * rows }, () => Math.floor(rand() * steps))
  return Array.from({ length: steps + 1 }, (_, k) => {
    const out = [0, 0]
    for (let y = 0; y < rows; y++) {
      let x = 0
      while (x < cols) {
        if (step[y * cols + x]! >= k) {
          x++
          continue
        }
        const from = x
        while (x < cols && step[y * cols + x]! < k) x++
        const [x0, x1] = [round((100 * from) / cols), round((100 * x) / cols)]
        const [y0, y1] = [round((100 * y) / rows), round((100 * (y + 1)) / rows)]
        out.push(x0, y0, x1, y0, x1, y1, x0, y1, x0, y0, 0, 0)
      }
    }
    return out.length > 2 ? out : [0, 0, 0, 0, 0, 0]
  })
}

const seedOf = (id: string) => fnv1a(`transition:${id}`)

export const BATCH2_TRANSITIONS: Record<string, MotionEffect> = {
  'zoom-through': transition(
    'zoom-through',
    1100,
    { effect: 'zoom' },
    () => [
      { o: 0, scale: 0.6, circle: [0, 50, 50], opacity: 0 },
      { o: 0.2, opacity: 1 },
      { o: 1, scale: 1, circle: [75, 50, 50] },
    ],
    'cubic-bezier(0.7,0,0.2,1)',
  ),
  'page-curl': transition('page-curl', 1000, { effect: 'wipe' }, () =>
    baked(10, 'cubic-bezier(0.45,0,0.2,1)', (q) => ({
      polygon: corner(200 * (1 - q)).map((n) => round(n)),
    })),
  ),
  curtains: transition('curtains', 1600, { effect: 'split' }, () => [
    { o: 0, polygon: drapes(0) },
    // closed for a moment, then the curtains part
    ...baked(8, 'cubic-bezier(0.65,0,0.35,1)', (q) => ({ polygon: drapes(110 * q) })).map((f) => ({
      ...f,
      o: round(0.2 + 0.8 * f.o, 1e4),
    })),
  ]),
  ripple: transition('ripple', 1200, { effect: 'circle' }, () =>
    baked(12, 'linear', (q) => ({
      circle: [round(75 * (1 - (1 - q) ** 3) + 4 * Math.sin(4 * Math.PI * q) * (1 - q)), 50, 50],
      scale: round(1 + 0.03 * Math.sin(3 * Math.PI * q) * (1 - q), 1e4),
    })),
  ),
  gallery: transition(
    'gallery',
    1200,
    { effect: 'push' },
    () => [
      { o: 0, xp: 105, ry: -40, scale: 0.7, pz: 1600 },
      { o: 0.65, xp: 0, ry: 0, scale: 0.8, pz: 1600 },
      { o: 1, scale: 1 },
    ],
    'cubic-bezier(0.65,0,0.35,1)',
  ),
  conveyor: transition(
    'conveyor',
    1200,
    { effect: 'push' },
    () => [
      { o: 0, xp: 100, rx: 25, scale: 0.85, pz: 1600 },
      { o: 0.7, xp: 0, rx: 25, scale: 0.85 },
      { o: 1, rx: 0, scale: 1, pz: 1600 },
    ],
    'cubic-bezier(0.65,0,0.35,1)',
  ),
  cube: transition(
    'cube',
    1000,
    { effect: 'push' },
    () => [
      { o: 0, xp: 100, ry: 90, pz: 1600 },
      { o: 0.5, scale: 0.85 },
      { o: 1, xp: 0, ry: 0, pz: 1600 },
    ],
    'cubic-bezier(0.65,0,0.35,1)',
    '0% 50%',
  ),
  'ink-wipe': transition('ink-wipe', 1200, { effect: 'fade', lossy: true }, () => {
    const seed = seedOf('ink-wipe')
    const rand = mulberry32(seed)
    const [cx, cy] = [30 + 40 * rand(), 30 + 40 * rand()]
    return baked(12, 'ink', (q) => ({ polygon: blot(seed, cx, cy, 150 * q) }))
  }),
  'torn-paper': transition(
    'torn-paper',
    1000,
    { effect: 'split', lossy: true },
    () => {
      const rand = mulberry32(seedOf('torn-paper'))
      // teeth of ±2.5 % along the tear
      const offsets = Array.from(
        { length: 19 },
        (_, i) => (i % 2 ? 1.5 : -1.5) + (rand() - 0.5) * 2,
      )
      return [
        { o: 0, polygon: tear(offsets, -4) },
        { o: 1, polygon: tear(offsets, 104) },
      ]
    },
    'cubic-bezier(0.5,0,0.3,1)',
  ),
  press: transition(
    'press',
    1000,
    { effect: 'wipe' },
    () => [
      // the tack: the print holds for 120 ms before it lifts
      { o: 0, inset: [0, 0, 100, 0], scale: 1.02 },
      { o: 0.12, inset: [0, 0, 100, 0], scale: 1.02 },
      { o: 1, inset: [0, 0, 0, 0], scale: 1 },
    ],
    'settle',
  ),
  'pop-up-page': transition(
    'pop-up-page',
    1200,
    { effect: 'fade' },
    () => [
      { o: 0, rx: 80, pz: 1600, opacity: 0 },
      { o: 0.2, opacity: 1 },
      { o: 0.8, rx: -6 },
      { o: 1, rx: 0, pz: 1600 },
    ],
    'cubic-bezier(0.34,1.2,0.64,1)',
    '50% 100%',
  ),
  seam: transition(
    'seam',
    1000,
    { effect: 'split', lossy: true },
    () => [
      // the stitch runs across, then the page is pulled open along it
      { o: 0, inset: [49.5, 100, 49.5, 0] },
      { o: 0.4, inset: [49.5, 0, 49.5, 0] },
      { o: 1, inset: [0, 0, 0, 0] },
    ],
    'cubic-bezier(0.65,0,0.35,1)',
  ),
  shutter: transition('shutter', 700, { effect: 'circle', lossy: true }, () =>
    baked(10, 'cubic-bezier(0.22,1,0.36,1)', (q) => ({ polygon: aperture(90 * q, 60 * (1 - q)) })),
  ),
  'pixel-dissolve': transition(
    'pixel-dissolve',
    700,
    { effect: 'dissolve', lossy: true },
    () =>
      blocks(seedOf('pixel-dissolve'), 8).map((polygon, k) => ({ o: round(k / 8, 1e4), polygon })),
    'steps(1,end)',
  ),
  'scroll-roll': transition(
    'scroll-roll',
    1200,
    { effect: 'wipe', lossy: true },
    () => [
      { o: 0, inset: [100, 0, 0, 0] },
      { o: 1, inset: [0, 0, 0, 0] },
    ],
    'cubic-bezier(0.65,0,0.35,1)',
  ),
  'whip-pan': transition(
    'whip-pan',
    450,
    { effect: 'push', lossy: true },
    () => [
      { o: 0, xp: 100, blur: 24 },
      { o: 0.75, xp: -1.5, blur: 4 },
      { o: 1, xp: 0, blur: 0 },
    ],
    'cubic-bezier(0.7,0,0.2,1)',
  ),
}

/** the batch-2 transitions PowerPoint 2010 or 2013 plays natively (pptx-artboard writes them) */
export const NATIVE_TRANSITIONS = [
  'zoom-through',
  'page-curl',
  'curtains',
  'ripple',
  'gallery',
  'conveyor',
  'cube',
  'press',
  'pop-up-page',
] as const
