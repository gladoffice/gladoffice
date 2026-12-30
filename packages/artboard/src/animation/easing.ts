// SPDX-License-Identifier: Apache-2.0
// The named easing set (docs/spec/motion.md, 1.4): each easing is a pure function of
// progress, and the browser plays the same curve (a CSS easing, or keyframes sampled from
// the function where CSS has none, as for springs, `on-twos` and `flicker`).
import { mulberry32 } from './random'

export type Ease = (p: number) => number

/** cubic-bezier as CSS computes it (Newton's method, then bisection) */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const x = (t: number) => ((ax * t + bx) * t + cx) * t
  const y = (t: number) => ((ay * t + by) * t + cy) * t
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx
  const solve = (p: number) => {
    let t = p
    for (let i = 0; i < 8; i++) {
      const err = x(t) - p
      if (Math.abs(err) < 1e-7) return t
      const d = dx(t)
      if (Math.abs(d) < 1e-6) break
      t -= err / d
    }
    let lo = 0
    let hi = 1
    t = p
    while (lo < hi) {
      const v = x(t)
      if (Math.abs(v - p) < 1e-7) return t
      if (p > v) lo = t
      else hi = t
      t = (lo + hi) / 2
      if (hi - lo < 1e-9) break
    }
    return t
  }
  return (p) => (p <= 0 ? 0 : p >= 1 ? 1 : y(solve(p)))
}

/** CSS `steps(n, end)` (or `start`): holds, then jumps */
const steps =
  (n: number, at: 'end' | 'start' = 'end'): Ease =>
  (p) =>
    p >= 1
      ? 1
      : p <= 0
        ? at === 'start'
          ? 1 / n
          : 0
        : (Math.floor(p * n) + (at === 'start' ? 1 : 0)) / n

/** a damped spring, closed form: any frame is computed on its own (1.4) */
interface Spring {
  /** damping ratio ζ */
  damping: number
  /** natural frequency ω, rad/s */
  omega: number
}

/** the spring's position at `s` seconds (0 at rest before, 1 settled) */
export function springAt({ damping: z, omega: w }: Spring, s: number): number {
  if (s <= 0) return 0
  if (z >= 1) return 1 - Math.exp(-w * s) * (1 + w * s)
  const wd = w * Math.sqrt(1 - z * z)
  return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s))
}

/** the spring's settle time (within 0.1 %): 6.9 / (ζω), in ms rounded to 10 */
export const springDuration = ({ damping, omega }: Spring) =>
  Math.round(690 / (damping * omega)) * 10

export const SPRINGS = {
  'spring-gentle': { damping: 0.85, omega: 8 },
  'spring-bouncy': { damping: 0.45, omega: 10 },
  'spring-snappy': { damping: 0.7, omega: 18 },
} satisfies Record<string, Spring>

/** the cubic curves of the set; `classic` is the curve the kept effects have always used */
const CURVES = {
  settle: [0.22, 1, 0.36, 1],
  reveal: [0.16, 1, 0.3, 1],
  glide: [0.65, 0, 0.35, 1],
  leave: [0.55, 0, 1, 0.45],
  overshoot: [0.34, 1.56, 0.64, 1],
  ink: [0.12, 0.8, 0.2, 1],
  classic: [0.2, 0.7, 0.2, 1],
  // CSS's own keywords
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
} satisfies Record<string, [number, number, number, number]>

/** the four numbers of a cubic easing (a curve of the set or `cubic-bezier(…)`), else undefined */
export function bezierOf(spec: string | undefined): [number, number, number, number] | undefined {
  if (!spec) return undefined
  if (spec in CURVES) return [...CURVES[spec as keyof typeof CURVES]]
  const n = /^cubic-bezier\(([^)]*)\)$/.exec(spec)?.[1]!.split(',').map(Number)
  return n?.length === 4 && n.every(Number.isFinite)
    ? (n as [number, number, number, number])
    : undefined
}

/** the ids an element's `easing` may name (docs/spec/motion.md, 1.4) */
export const EASING_IDS = [
  'settle',
  'reveal',
  'glide',
  'leave',
  'linear',
  'overshoot',
  'ink',
  'classic',
  'spring-gentle',
  'spring-bouncy',
  'spring-snappy',
  'on-twos',
  'on-threes',
  'flicker',
] as const
/**
 * a named easing, `steps(n)`: n held frames, as CSS `steps(n, end)`, or a custom curve
 * `cubic-bezier(x1, y1, x2, y2)` (1.4)
 */
export type EasingId =
  | (typeof EASING_IDS)[number]
  | `steps(${number})`
  | `cubic-bezier(${number},${string})`
  | `spring(${number},${string})`
  | `back(${number})`
  | `elastic(${number})`

const NUM = '\\s*(-?(?:\\d+\\.?\\d*|\\.\\d+))\\s*'
const BEZIER = new RegExp(`^cubic-bezier\\(${NUM},${NUM},${NUM},${NUM}\\)$`)

/** `cubic-bezier(x1, y1, x2, y2)` as CSS takes it: four numbers, x1 and x2 in 0–1 */
const isCubicBezier = (id: string): boolean => {
  const m = id.length <= 80 ? BEZIER.exec(id) : null
  if (!m) return false
  const x1 = Number(m[1])
  const x2 = Number(m[3])
  return x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1
}

/**
 * the custom forms of motion/custom-motion-extras.md 12.6 and their ranges:
 * `spring(ζ,ω)`, `back(s)`, `elastic(n)` (template-rules/motion-rules.mjs has the same)
 */
export const SHAPED_EASINGS: Record<string, [number, number][]> = {
  spring: [
    [0.05, 4],
    [1, 100],
  ],
  back: [[0, 10]],
  elastic: [[0.5, 20]],
}
const SHAPED_RE = new RegExp(`^(spring|back|elastic)\\(${NUM}(?:,${NUM})?\\)$`)

/** a custom spring, back or elastic easing's name and numbers, or null */
function shaped(id: string): { name: string; n: number[] } | null {
  const m = id.length <= 80 ? SHAPED_RE.exec(id) : null
  if (!m) return null
  const n = [m[2], m[3]].filter((v) => v !== undefined).map(Number)
  const ranges = SHAPED_EASINGS[m[1]!]!
  return n.length === ranges.length && n.every((v, i) => v >= ranges[i]![0] && v <= ranges[i]![1])
    ? { name: m[1]!, n }
    : null
}

/** whether an element's `easing` may name `id` (docs/spec/motion.md, 1.4) */
export const isEasingId = (id: string): id is EasingId =>
  (EASING_IDS as readonly string[]).includes(id) ||
  /^steps\([1-9]\d?\)$/.test(id) ||
  isCubicBezier(id) ||
  shaped(id) !== null

/**
 * `flicker` for a run of `duration` ms over the effect's own easing `base`: the easing's
 * spec with its dips, at most 3 a second, between 10 % and 85 % of the run, placed from
 * `seed` (docs/spec/motion.md, 1.4)
 */
export const flickerSpec = (duration: number, seed: number, base: string) =>
  `flicker(${Math.min(3, Math.floor((2.25 * duration) / 1000))},${seed >>> 0},${base})`

/** frames a second of the stop-motion modifiers */
export const STEPPED_FPS = { 'on-twos': 12, 'on-threes': 8 } as const

/**
 * The easing a name or a CSS easing stands for: a named easing of the set, a CSS keyword,
 * `cubic-bezier(…)` or `steps(n[, end|start])`. Springs ease their whole run (a spring
 * easing's run lasts its settle time). Unknown names are linear.
 */
export function easing(spec: string | undefined): Ease {
  const key = spec ?? ''
  let ease = EASES.get(key)
  if (!ease) EASES.set(key, (ease = makeEasing(spec)))
  return ease
}

/** easings made once per name: the sampler asks for the same few every frame */
const EASES = new Map<string, Ease>()

function makeEasing(spec: string | undefined): Ease {
  if (!spec || spec === 'linear') return (p) => Math.min(1, Math.max(0, p))
  if (spec in CURVES) return cubicBezier(...CURVES[spec as keyof typeof CURVES])
  if (spec in SPRINGS) {
    const spring = SPRINGS[spec as keyof typeof SPRINGS]
    const total = springDuration(spring) / 1000
    return (p) => (p >= 1 ? 1 : springAt(spring, p * total))
  }
  const custom = shaped(spec)
  if (custom) return shapedEasing(custom.name, custom.n)
  const bezier = /^cubic-bezier\(([^)]*)\)$/.exec(spec)
  if (bezier) {
    const [a = 0, b = 0, c = 1, d = 1] = bezier[1]!.split(',').map(Number)
    return cubicBezier(a, b, c, d)
  }
  const step = /^steps\((\d+)\s*(?:,\s*(end|start|jump-end|jump-start))?\)$/.exec(spec)
  if (step) return steps(Number(step[1]), step[2]?.endsWith('start') ? 'start' : 'end')
  const flicker = /^flicker(?:\((\d+),(\d+),(.+)\))?$/.exec(spec)
  if (flicker) return flickered(Number(flicker[1] ?? 2), Number(flicker[2] ?? 0), flicker[3])
  return (p) => Math.min(1, Math.max(0, p))
}

/** a custom spring over its settle time, back or elastic (custom-motion-extras.md 12.6) */
function shapedEasing(name: string, [a = 0, b = 0]: number[]): Ease {
  if (name === 'spring') {
    const spring = { damping: a, omega: b }
    const total = springDuration(spring) / 1000
    return (p) => (p >= 1 ? 1 : springAt(spring, p * total))
  }
  if (name === 'back') return (p) => (p >= 1 ? 1 : 1 + (a + 1) * (p - 1) ** 3 + a * (p - 1) ** 2)
  return (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p) * Math.cos(2 * Math.PI * a * p))
}

/**
 * `n` dips over `base` between 10 % and 85 % of the run, one in each of `n` equal windows at
 * a seeded place: the progress drops to a quarter for 4 % of the run, a flash of a tube or
 * a candle (never more than 3 a second: flickerSpec counts them)
 */
function flickered(n: number, seed: number, base?: string): Ease {
  const ease = easing(base)
  const rand = mulberry32(seed)
  const width = 0.04
  const span = 0.75 / Math.max(1, n)
  const at = Array.from({ length: n }, (_, k) => 0.1 + k * span + rand() * (span - width))
  return (p) => {
    const v = ease(p)
    return at.some((a) => p >= a && p < a + width) ? v * 0.25 : v
  }
}

/** The CSS easing that plays `spec` in the browser, or null when CSS has none (springs). */
export function cssEasing(spec: string | undefined): string | null {
  if (!spec || spec === 'linear') return 'linear'
  if (spec in CURVES) return `cubic-bezier(${CURVES[spec as keyof typeof CURVES].join(',')})`
  if (/^(cubic-bezier|steps)\(/.test(spec)) return spec
  return null
}

/**
 * The CSS easing a runtime piece (an overlay, a style) plays with to keep its element's
 * timing: the curve where CSS has one, else CSS `linear()` stops, held for each frame of a
 * stepped rate (`on-twos`) or sampled 40 times over a spring (docs/spec/motion.md, 1.4).
 */
export function runtimeEasing(spec: string, duration: number, fps = 0): string {
  const css = cssEasing(spec)
  if (css && !fps) return css
  const ease = easing(spec)
  const r = (n: number) => Math.round(n * 1e4) / 1e4
  if (!fps || duration <= 0)
    return 'linear(' + Array.from({ length: 41 }, (_, i) => r(ease(i / 40))).join(',') + ')'
  const frame = 1000 / fps / duration
  const n = Math.min(120, Math.ceil(1 / frame))
  const stops: string[] = []
  for (let k = 0; k < n; k++) {
    const v = r(ease(stepped(k * frame, duration, fps)))
    stops.push(
      v + ' ' + r(k * frame * 100) + '%',
      v + ' ' + r(Math.min(1, (k + 1) * frame) * 100) + '%',
    )
  }
  return 'linear(' + stops.join(',') + ',1 100%)'
}

/**
 * Stop-motion time (`on-twos`: 12 fps, `on-threes`: 8 fps): progress held for each frame
 * of the stepped rate, over an effect lasting `duration` ms.
 */
export function stepped(p: number, duration: number, fps: number): number {
  if (p >= 1 || duration <= 0) return Math.min(1, Math.max(0, p))
  const frame = 1000 / fps
  // a hair over, so a time on a frame's start (as compiled keyframes are) is in that frame
  return Math.max(0, Math.floor((p * duration) / frame + 1e-9) * frame) / duration
}
