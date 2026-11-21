// SPDX-License-Identifier: Apache-2.0
// Chart focus (docs/spec/motion/build-batches.md, Chart focus): a pointer tour on a chart's
// parts. The pointed category stays full and the others dim, one band slides behind it, a
// series engaged stays full while the others dim, and the line blends to another series'
// values. Each part's keyframes come from one pure plan of the stops (sampled at 120 a
// second, thinned where a straight segment stays close to every sample).
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'

/** one stop of the tour: from `at` ms, what is pointed and what the line shows */
export interface FocusStop {
  at: number
  /** the category pointed at (0-based); null: none */
  cat: number | null
  /** the series engaged; null: none */
  series: number | null
  /** the series whose values the line shows; null: its own */
  line: number | null
}

/** at most this many stops are read */
export const MAX_STOPS = 64
const STOP = /^(\d+(?:\.\d+)?):(-|\d+)(?:\/(\d+))?(?:~(\d+))?$/

/**
 * `params.stops` read: `ms:target` separated by spaces or commas, a target `-`, `c` or
 * `c/s`, `~k` after it. `bad`: the first stop that does not parse, or is out of order.
 */
export function parseStops(spec: unknown): { stops: FocusStop[]; bad?: string } {
  if (typeof spec !== 'string' || !spec.trim()) return { stops: [] }
  const stops: FocusStop[] = []
  for (const word of spec.trim().split(/[\s,]+/)) {
    const m = STOP.exec(word)
    const at = m ? Number(m[1]) : NaN
    if (!m || (stops.length && at < stops.at(-1)!.at) || stops.length >= MAX_STOPS)
      return { stops, bad: word }
    const cat = m[2] === '-' ? null : Number(m[2])
    if (cat === null && m[3]) return { stops, bad: word }
    stops.push({
      at,
      cat,
      series: m[3] ? Number(m[3]) : null,
      line: m[4] ? Number(m[4]) : null,
    })
  }
  return { stops }
}

/**
 * What is wrong with `stops` on a chart of `categories` and `series` (the agent's ops refuse
 * it), or null: the first stop that does not parse, is out of order or names a category or
 * series the chart does not have
 */
export function stopsProblem(spec: unknown, categories: number, series: number): string | null {
  const { stops, bad } = parseStops(spec)
  const form =
    "each stop is ms:target (ms from the run's start, ascending, at most 64): - (none), a category c or c/s (series s engaged), then optionally ~k (the line shows series k)"
  if (bad !== undefined) return `stops: "${bad}" does not read; ${form}`
  const wrong = stops.find(
    (p) => (p.cat ?? 0) >= categories || (p.series ?? 0) >= series || (p.line ?? 0) >= series,
  )
  return wrong
    ? `stops: the chart has categories 0-${categories - 1} and series 0-${series - 1}`
    : null
}

// the film's numbers (docs/spec/motion/build-batches.md, Chart focus)
const FADE_IN = 150
const FADE_OUT = 200
const ENGAGE = 150
const RELEASE = 250
const INSIDE = 0.5
/** samples a second the plan is read at */
const RATE = 120

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => x * x * (3 - 2 * x)
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

/**
 * A value moving to each stop's target from the stop's time over `ms(target)` (scaled by how
 * far it has to go), eased in and out
 */
function ramp(
  stops: readonly FocusStop[],
  target: (s: FocusStop) => number,
  ms: (to: number) => number,
): (t: number) => number {
  // each stop's start value, worked out once
  const from: number[] = []
  let v = 0
  const at = (k: number, t: number) => {
    const s = stops[k]!
    const to = target(s)
    const d = ms(to) * Math.abs(to - from[k]!)
    return d > 0 ? lerp(from[k]!, to, smooth(clamp01((t - s.at) / d))) : to
  }
  stops.forEach((s, k) => {
    from.push(v)
    v = k + 1 < stops.length ? at(k, stops[k + 1]!.at) : 0
  })
  return (t) => {
    let k = -1
    while (k + 1 < stops.length && stops[k + 1]!.at <= t) k++
    return k < 0 ? 0 : at(k, t)
  }
}

interface Plan {
  /** sample times, ms */
  times: number[]
  /** the focus (a fractional category), presence, series engaged in all, line shown away */
  focus: number[]
  presence: number[]
  engaged: number[]
  /** each series' engagement, by series */
  each: number[][]
  away: number[]
  /** the line's values at each sample (absent: no line moves) */
  values?: number[][]
  line: number
}

interface Setup {
  n: number
  series: (number | null)[][]
  lines: number[]
  stops: string
  glide: number
  line: number
  blend: number
  duration: number
}

/** a series with a value at every category */
const full = (v: readonly (number | null)[] | undefined, n: number): v is number[] =>
  !!v && v.length >= n && v.slice(0, n).every((x) => x != null && Number.isFinite(x))

/** the tour's stops for this chart: valid ones, or each category in turn; ending at rest */
function tour(s: Setup): FocusStop[] {
  const { n, duration: D } = s
  let stops = parseStops(s.stops).stops.filter((p) => p.at <= D)
  if (!s.stops.trim())
    stops = [
      ...Array.from({ length: n }, (_, i) => ({
        at: Math.round((i * D) / (n + 1)),
        cat: i,
        series: null,
        line: null,
      })),
      { at: Math.round((n * D) / (n + 1)), cat: null, series: null, line: null },
    ]
  stops = stops.map((p) => ({
    at: p.at,
    cat: p.cat !== null && p.cat < n ? p.cat : null,
    series:
      p.cat !== null && p.cat < n && p.series !== null && p.series < s.series.length
        ? p.series
        : null,
    line: p.line !== null && full(s.series[p.line], n) ? p.line : null,
  }))
  const last = stops.at(-1)
  if (last && (last.cat !== null || last.line !== null))
    stops.push({
      at: Math.max(last.at, D - Math.max(RELEASE, s.blend)),
      cat: null,
      series: null,
      line: null,
    })
  return stops
}

/** the moving line: `line`, or the first series drawn as a line; −1 when none can move */
function movingLine(s: Setup): number {
  const L = s.line >= 0 ? s.line : (s.lines[0] ?? -1)
  return L >= 0 && s.lines.includes(L) && full(s.series[L], s.n) ? L : -1
}

function plan(s: Setup): Plan {
  const stops = tour(s)
  const D = Math.max(1, s.duration)
  const times = Array.from({ length: Math.ceil((D / 1000) * RATE) + 1 }, (_, j) =>
    Math.min(D, (j * 1000) / RATE),
  )
  const presence = ramp(
    stops,
    (p) => (p.cat === null ? 0 : 1),
    (to) => (to ? FADE_IN : FADE_OUT),
  )
  const each = s.series.map((_, k) =>
    ramp(
      stops,
      (p) => (p.series === k ? 1 : 0),
      () => ENGAGE,
    ),
  )
  const L = movingLine(s)
  const target = (p: FocusStop) => (L >= 0 && p.line !== null && p.line !== L ? p.line : L)
  const away = ramp(
    stops,
    (p) => (target(p) !== L ? 1 : 0),
    () => s.blend,
  )
  /** the focus: holds on a stop's category, glides to the next one's ending at its time */
  const focusAt = (t: number) => {
    let a = stops.find((p) => p.cat !== null)?.cat ?? 0
    let prev: FocusStop | null = null
    for (const p of stops) {
      if (p.cat === null) {
        prev = null
        if (p.at > t) break
        continue
      }
      const g = prev ? Math.min(s.glide, p.at - prev.at) : 0
      if (t >= p.at) a = p.cat
      else {
        if (prev && g > 0 && t > p.at - g) a = lerp(prev.cat!, p.cat, inOut((t - (p.at - g)) / g))
        break
      }
      prev = p
    }
    return a
  }
  /** the line's values: from what it showed to a stop's target over `blend` */
  let values: number[][] | undefined
  if (L >= 0 && stops.some((p) => target(p) !== L)) {
    const own = (k: number) => s.series[k]!.slice(0, s.n) as number[]
    values = []
    let from = own(L)
    let to = from
    let start = 0
    let k = 0
    let shown = L
    for (const t of times) {
      while (k < stops.length && stops[k]!.at <= t) {
        const next = target(stops[k]!)
        if (next !== shown) {
          const q = s.blend > 0 ? clamp01((stops[k]!.at - start) / s.blend) : 1
          from = from.map((v, i) => lerp(v, to[i]!, inOut(q)))
          to = own(next)
          start = stops[k]!.at
          shown = next
        }
        k++
      }
      const q = s.blend > 0 ? clamp01((t - start) / s.blend) : 1
      values.push(from.map((v, i) => lerp(v, to[i]!, inOut(q))))
    }
  }
  const eachAt = each.map((f) => times.map(f))
  return {
    times,
    focus: times.map(focusAt),
    presence: times.map(presence),
    each: eachAt,
    engaged: times.map((_, j) =>
      Math.min(
        1,
        eachAt.reduce((sum, e) => sum + e[j]!, 0),
      ),
    ),
    away: times.map(away),
    ...(values ? { values } : {}),
    line: L,
  }
}

/** the last plan, by its setup (every part of one step reads the same plan) */
let cached: { key: string; plan: Plan } | null = null
function planOf(s: Setup): Plan {
  const key = JSON.stringify(s)
  if (cached?.key !== key) cached = { key, plan: plan(s) }
  return cached.plan
}

/**
 * Keyframes from samples of a few channels: a sample is left out while the straight segment
 * between the kept ones stays within each channel's tolerance of every sample it skips
 */
function thinned(
  p: Plan,
  channels: { tol: number; at: (j: number) => number[] }[],
  frame: (values: number[][]) => Omit<MotionKeyframe, 'o'>,
): MotionKeyframe[] {
  const D = p.times.at(-1)! || 1
  const rows = p.times.map((_, j) => channels.map((c) => c.at(j)))
  const kept = [0]
  const fits = (a: number, b: number) => {
    for (let j = a + 1; j < b; j++) {
      const k = (p.times[j]! - p.times[a]!) / (p.times[b]! - p.times[a]!)
      for (let c = 0; c < channels.length; c++) {
        const ra = rows[a]![c]!
        const rb = rows[b]![c]!
        const rj = rows[j]![c]!
        for (let i = 0; i < rj.length; i++)
          if (Math.abs(lerp(ra[i]!, rb[i]!, k) - rj[i]!) > channels[c]!.tol) return false
      }
    }
    return true
  }
  let a = 0
  // a keyframe at least each second keeps the check short on long holds
  for (let b = 2; b < rows.length; b++)
    if (b - a > RATE || !fits(a, b)) {
      kept.push(b - 1)
      a = b - 1
    }
  if (rows.length > 1) kept.push(rows.length - 1)
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  const out: MotionKeyframe[] = []
  for (const j of kept) {
    const o = r(p.times[j]! / D)
    if (out.length && o <= out.at(-1)!.o) continue
    out.push({ o, ...frame(rows[j]!.map((v) => v.map(r))) })
  }
  return out
}

const OPACITY = 0.002

/** what this step's part is: a category, the rest, or not on a chart */
function setupOf(ctx: EffectContext): Setup | null {
  const chart = ctx.chart
  if (!chart || !ctx.part || !chart.categories) return null
  const num = (k: string, d: number) => {
    const v = Number(ctx.params[k])
    return Number.isFinite(v) ? v : d
  }
  return {
    n: chart.categories,
    series: chart.series ?? [chart.values],
    lines: chart.lines ?? [],
    stops: typeof ctx.params.stops === 'string' ? ctx.params.stops : '',
    glide: Math.max(0, num('glide', 450)),
    line: Math.round(num('line', -1)),
    blend: Math.max(0, num('blend', 300)),
    duration: ctx.duration,
  }
}

/** does the tour engage a series or move the line (the series parts play)? */
const seriesMove = (p: Plan) => p.engaged.some((v) => v > 0) || !!p.values

/** a category's opacity: the pointed one full, the others `dim`, unless a series is engaged */
function categoryKf(p: Plan, i: number, dim: number): MotionKeyframe[] {
  return thinned(
    p,
    [
      {
        tol: OPACITY,
        at: (j) => {
          const lit = Math.max(0, 1 - Math.abs(i - p.focus[j]!))
          return [1 - p.presence[j]! * (1 - p.engaged[j]!) * (1 - dim) * (1 - lit)]
        },
      },
    ],
    ([[opacity]]) => ({ opacity }),
  )
}

/** a series' marks in category `i` (the rest: `i` null): dimmed unless engaged or the line */
function seriesKf(p: Plan, k: number, i: number | null, low: number): MotionKeyframe[] {
  const inside = Math.max(INSIDE, low)
  return thinned(
    p,
    [
      {
        tol: OPACITY,
        at: (j) => {
          // the moving line is never dimmed; its points fade while it shows other values
          if (k === p.line) return [i === null ? 1 : 1 - p.away[j]!]
          const lit = i === null ? 0 : Math.max(0, 1 - Math.abs(i - p.focus[j]!))
          const D = low + (inside - low) * lit
          return [1 - p.presence[j]! * (p.engaged[j]! - p.each[k]![j]!) * (1 - D)]
        },
      },
    ],
    ([[opacity]]) => ({ opacity }),
  )
}

/** the moving line's points: there and back in data space (the chart SVG's form) */
function lineKf(p: Plan): MotionKeyframe[] {
  const values = p.values!
  const all = values.flat()
  const span = Math.max(...all) - Math.min(...all) || 1
  const n = values[0]!.length
  const order = [
    ...Array.from({ length: n }, (_, i) => i),
    ...Array.from({ length: n - 1 }, (_, i) => n - 2 - i),
  ]
  return thinned(p, [{ tol: span * 0.002, at: (j) => values[j]! }], ([v]) => ({
    opacity: 1,
    pts: order.flatMap((i) => [i, v![i]!]),
  }))
}

export const chartFocus: MotionEffect = {
  id: 'chart-focus',
  kind: 'emphasis',
  duration: 4000,
  easing: 'linear',
  params: { stops: '', glide: 450, dim: 0.3, seriesDim: 0.17, band: true, line: -1, blend: 300 },
  keyframes: (ctx) => {
    const s = setupOf(ctx)
    if (!s || ctx.part!.index >= s.n) return []
    const p = planOf(s)
    if (!p.presence.some((v) => v > 0)) return []
    return categoryKf(p, ctx.part!.index, clamp01(Number(ctx.params.dim ?? 0.3)))
  },
  parts: (ctx) => {
    const s = setupOf(ctx)
    if (!s) return {}
    const p = planOf(s)
    const i = ctx.part!.index < s.n ? ctx.part!.index : null
    const low = clamp01(Number(ctx.params.seriesDim ?? 0.17))
    const out: Record<string, MotionKeyframe[]> = {}
    if (seriesMove(p) && s.series.length > 1)
      s.series.forEach((_, k) => {
        out[`series-${k}`] =
          i === null && k === p.line && p.values ? lineKf(p) : seriesKf(p, k, i, low)
      })
    // one band slides with the focus (bars: up from the bottom)
    const bar = ctx.chart!.type === 'bar'
    if (i === null && ctx.params.band !== false && p.presence.some((v) => v > 0))
      out.band = thinned(
        p,
        [
          { tol: OPACITY, at: (j) => [p.presence[j]!] },
          { tol: 0.2, at: (j) => [100 * p.focus[j]!] },
        ],
        ([[opacity], [move]]) => (bar ? { opacity, yp: -move! } : { opacity, xp: move }),
      )
    return out
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; the band, series and line as the player shows them',
}
