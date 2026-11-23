// SPDX-License-Identifier: Apache-2.0
/**
 * A pointer that moves like a hand (docs/spec/video.md, 6, Cursor path): stops, holds and
 * clicks become a continuous motion (arcs that slow late, an overshoot that settles, a press
 * dip, fades while it rests, a counter-scale inside a zooming camera), sampled and thinned
 * into at most 64 Custom motion keyframes. Pure: no document, no DOM; agent/video-cursor.ts
 * writes the result as steps.
 */
import { MAX_KEYFRAMES, type Keyframe } from '../animation/effects/keyframes'

export interface CursorStop {
  /** the tip, page px as laid out */
  x: number
  y: number
  /** ms on the scene's clock the tip arrives (the first stop, and an `appear` stop: shows) */
  at?: number
  /** ms the move to it takes */
  move?: number
  /** ms it rests there before the next move */
  hold?: number
  click?: boolean
  /** it shows here (after a hidden gap) instead of moving here */
  appear?: boolean
  /** the arc's bend, a signed fraction of the distance */
  bend?: number
}

export interface CursorSettings {
  bend: number
  overshoot: number
  settle: number
  fade: number
  press: number
  hideAfter: number
  counter: number
}

export const CURSOR_DEFAULTS: CursorSettings = {
  bend: 0.17,
  overshoot: 6,
  settle: 350,
  fade: 300,
  press: 0.85,
  hideAfter: 1500,
  counter: 0.57,
}

/** the press: 90 ms down (smoothstep), then back as e^(−15 s) */
export const PRESS_IN = 90
const PRESS_DECAY = 15
/** a click presses this long after the tip arrives */
export const CLICK_DELAY = 60
/** ms the press takes to come back (e^(−15 × 0.3) < 1.2 %) */
const PRESS_BACK = 300
const HOLD = 400
const CLICK_HOLD = 600
export const MOVE_MIN = 500
export const MOVE_MAX = 1200
/** the shortest move an `at` may leave */
export const MOVE_SHORTEST = 150
/** the motion is sampled this often before it is thinned */
const SAMPLE = 1000 / 60

/** ms a move of `d` px takes by default */
export const moveTime = (d: number) => Math.min(MOVE_MAX, Math.max(MOVE_MIN, 450 + 0.7 * d))

const clamp01 = (u: number) => Math.min(1, Math.max(0, u))
const smooth = (u: number) => u * u * (3 - 2 * u)
const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)
/** the move's progress: smootherstep blended 45 % towards ease-out cubic, so it slows late */
export const moveEase = (u: number) => {
  const q = clamp01(u)
  return smoother(q) * 0.55 + (1 - (1 - q) ** 3) * 0.45
}

interface Move {
  start: number
  end: number
  from: [number, number]
  /** the control point and the end past the stop */
  c: [number, number]
  to: [number, number]
  /** the stop and how far past it the arc ends, along `dir` */
  stop: [number, number]
  dir: [number, number]
  over: number
}

/** a time the cursor shows: fading in over [in0, in1], out over [out0, out1] */
type Window = [number, number, number, number]

export interface CursorPlan {
  moves: Move[]
  windows: Window[]
  /** ms each press starts */
  clicks: number[]
  /** where the tip rests at each time no move runs: [from ms, x, y] in order */
  rests: [number, number, number][]
}

export class CursorError extends Error {}

/** the stops' times, moves, presses and shown windows */
export function planCursor(stops: readonly CursorStop[], set: CursorSettings): CursorPlan {
  if (stops.length < 2) throw new CursorError('give at least 2 stops')
  const first = stops[0]!
  const arrive: number[] = [first.at ?? 0]
  const leave: number[] = []
  const moves: Move[] = []
  const clicks: number[] = []
  const windows: Window[] = []
  const rests: [number, number, number][] = [[-Infinity, first.x, first.y]]
  const holdOf = (s: CursorStop, i: number) =>
    s.hold ?? (s.click ? CLICK_HOLD : i === 0 || s.appear ? set.fade : HOLD)
  /** when a stop's own action is over: the settle, the press coming back */
  const doneAt = (s: CursorStop, i: number) =>
    arrive[i]! +
    (s.click ? CLICK_DELAY + PRESS_IN + PRESS_BACK : i && !s.appear ? set.settle : set.fade)
  let shown = arrive[0]!
  let sign = 1
  for (let i = 1; i < stops.length; i++) {
    const s = stops[i]!
    const prev = stops[i - 1]!
    const free = arrive[i - 1]! + holdOf(prev, i - 1)
    if (s.appear) {
      const at = s.at ?? free + 2 * set.fade + 300
      if (at < free + set.fade)
        throw new CursorError(
          `stop ${i} appears at ${at} ms, before stop ${i - 1} has faded out (${free + set.fade} ms)`,
        )
      leave.push(free)
      windows.push([shown, shown + set.fade, free, free + set.fade])
      shown = at
      arrive.push(at)
      rests.push([free + set.fade, s.x, s.y])
      continue
    }
    const d = Math.hypot(s.x - prev.x, s.y - prev.y)
    let dur = s.move ?? moveTime(d)
    let start = free
    if (s.at !== undefined && s.at <= arrive[i - 1]!)
      throw new CursorError(
        `stop ${i} arrives at ${s.at} ms, not after stop ${i - 1} (${arrive[i - 1]} ms)`,
      )
    if (s.at !== undefined) {
      start = s.at - dur
      if (start < arrive[i - 1]!) {
        if (s.move !== undefined)
          throw new CursorError(
            `stop ${i}: a ${dur} ms move to arrive at ${s.at} ms starts before stop ${i - 1} is reached (${arrive[i - 1]} ms)`,
          )
        start = arrive[i - 1]!
        dur = s.at - start
      }
    }
    if (dur < MOVE_SHORTEST)
      throw new CursorError(`stop ${i}: the move takes ${dur} ms; at least ${MOVE_SHORTEST}`)
    // a long rest before the move: hidden, shown again for the move
    const done = doneAt(prev, i - 1)
    if (start - done > set.hideAfter) {
      windows.push([shown, shown + set.fade, done, done + set.fade])
      shown = start - set.fade
    }
    leave.push(start)
    const bend = s.bend ?? set.bend * sign
    sign = -sign
    const dx = s.x - prev.x
    const dy = s.y - prev.y
    const len = d || 1
    // the control point off the chord's middle, perpendicular, bend × d away
    const c: [number, number] = [
      (prev.x + s.x) / 2 - (dy / len) * bend * d,
      (prev.y + s.y) / 2 + (dx / len) * bend * d,
    ]
    const ax = s.x - c[0]
    const ay = s.y - c[1]
    const al = Math.hypot(ax, ay) || 1
    const dir: [number, number] = [ax / al, ay / al]
    const over = Math.min(set.overshoot, 0.05 * d)
    moves.push({
      start,
      end: start + dur,
      from: [prev.x, prev.y],
      c,
      to: [s.x + dir[0] * over, s.y + dir[1] * over],
      stop: [s.x, s.y],
      dir,
      over,
    })
    arrive.push(start + dur)
    rests.push([start + dur, s.x, s.y])
  }
  stops.forEach((s, i) => {
    if (s.click) clicks.push(arrive[i]! + CLICK_DELAY)
  })
  const last = stops.length - 1
  const end = arrive[last]! + holdOf(stops[last]!, last)
  windows.push([shown, shown + set.fade, end, end + set.fade])
  return { moves, windows, clicks, rests }
}

export interface CursorFrame {
  x: number
  y: number
  scale: number
  opacity: number
}

/** the press at `t` (0 up, 1 fully down) */
export function pressAt(clicks: readonly number[], t: number): number {
  let p = 0
  for (const c of clicks) {
    const dt = t - c
    if (dt < 0) continue
    p = Math.max(
      p,
      dt < PRESS_IN ? smooth(dt / PRESS_IN) : Math.exp((-(dt - PRESS_IN) / 1000) * PRESS_DECAY),
    )
  }
  return p
}

/** the tip, the scale and the opacity at `t`; `zoom` the camera's scale then (1: none) */
export function cursorAt(plan: CursorPlan, set: CursorSettings, t: number, zoom = 1): CursorFrame {
  let x: number
  let y: number
  const move = plan.moves.find((m) => t >= m.start && t < m.end)
  if (move) {
    const e = moveEase((t - move.start) / (move.end - move.start))
    const a = (1 - e) * (1 - e)
    const b = 2 * (1 - e) * e
    const k = e * e
    x = a * move.from[0] + b * move.c[0] + k * move.to[0]
    y = a * move.from[1] + b * move.c[1] + k * move.to[1]
  } else {
    let rest = plan.rests[0]!
    for (const r of plan.rests) if (r[0] <= t) rest = r
    x = rest[1]
    y = rest[2]
    // after an arrival: from past the stop back onto it within the settle
    let done: Move | undefined
    for (const m of plan.moves) if (m.end <= t) done = m
    if (done && t - done.end < set.settle && done.stop[0] === x && done.stop[1] === y) {
      const back = 1 - smooth((t - done.end) / set.settle)
      x += done.dir[0] * done.over * back
      y += done.dir[1] * done.over * back
    }
  }
  let opacity = 0
  for (const [i0, i1, o0, o1] of plan.windows) {
    const fin = i1 > i0 ? smooth(clamp01((t - i0) / (i1 - i0))) : t >= i0 ? 1 : 0
    const fout = o1 > o0 ? smooth(clamp01((t - o0) / (o1 - o0))) : t >= o0 ? 1 : 0
    opacity = Math.max(opacity, fin * (1 - fout))
  }
  const scale = zoom ** -set.counter * (1 - (1 - set.press) * pressAt(plan.clicks, t))
  return { x, y, scale, opacity }
}

/** the span the steps cover: the first fade's start to the last fade's end */
export const cursorSpan = (plan: CursorPlan): [number, number] => [
  Math.floor(plan.windows[0]![0]),
  Math.ceil(plan.windows[plan.windows.length - 1]![3]),
]

const TOL = { pos: 0.75, scale: 0.01, opacity: 0.03 }

/**
 * The motion as at most 64 keyframes over the span: sampled every 1/60 s and at each
 * change, then thinned (Ramer-Douglas-Peucker in time) while linear keys stay within 0.75 px,
 * 0.01 of scale and 0.03 of opacity, a hidden moment's place and size not counting; the
 * tolerance grows until 64 keys or fewer remain. `x`, `y` are moves from `rest` (the tip
 * where the element is drawn); `zoom` the camera's scale at a time.
 */
export function cursorKeyframes(
  plan: CursorPlan,
  set: CursorSettings,
  rest: [number, number],
  zoom: (t: number) => number = () => 1,
): { start: number; duration: number; kf: Keyframe[] } {
  const [start, end] = cursorSpan(plan)
  const marks = new Set<number>()
  for (let t = start; t < end; t += SAMPLE) marks.add(Math.round(t * 10) / 10)
  for (const m of plan.moves)
    marks
      .add(m.start)
      .add(m.end)
      .add(m.end + set.settle)
  for (const c of plan.clicks) marks.add(c).add(c + PRESS_IN)
  for (const w of plan.windows) for (const t of w) marks.add(t)
  marks.add(end)
  const times = [...marks].filter((t) => t >= start && t <= end).sort((a, b) => a - b)
  const frames = times.map((t) => cursorAt(plan, set, t, zoom(t)))
  // the fades' ends and the arrivals stay exact keys
  const exact = new Set([...plan.windows.flat(), ...plan.moves.map((m) => m.end)])
  const keep = thin(
    times,
    frames,
    times.flatMap((t, i) => (exact.has(t) ? [i] : [])),
  )
  const duration = Math.max(1, end - start)
  const r = (n: number, k = 1000) => Math.round(n * k) / k
  const kf = keep.map((i): Keyframe => {
    const f = frames[i]!
    return {
      offset: r((times[i]! - start) / duration, 1e6),
      x: r(f.x - rest[0]),
      y: r(f.y - rest[1]),
      scale: r(f.scale),
      opacity: r(f.opacity),
    }
  })
  return { start, duration, kf }
}

/** the indexes kept: the fewest that keep every sample within the tolerance, at most 64 */
function thin(times: number[], frames: CursorFrame[], fixed: number[]): number[] {
  const anchors = [...new Set([0, ...fixed, times.length - 1])].sort((a, b) => a - b)
  for (let grow = 1; ; grow *= 1.4) {
    const keep = new Set(anchors)
    const split = (a: number, b: number) => {
      let worst = 1
      let at = -1
      const fa = frames[a]!
      const fb = frames[b]!
      for (let i = a + 1; i < b; i++) {
        const q = (times[i]! - times[a]!) / (times[b]! - times[a]!)
        const f = frames[i]!
        const lerp = (u: number, v: number) => u + (v - u) * q
        const o = Math.abs(f.opacity - lerp(fa.opacity, fb.opacity)) / TOL.opacity
        // where it is hidden, its place and size do not show
        const seen = f.opacity > 0.002
        const p = seen ? Math.hypot(f.x - lerp(fa.x, fb.x), f.y - lerp(fa.y, fb.y)) / TOL.pos : 0
        const s = seen ? Math.abs(f.scale - lerp(fa.scale, fb.scale)) / TOL.scale : 0
        const err = Math.max(o, p, s) / grow
        if (err > worst) {
          worst = err
          at = i
        }
      }
      if (at < 0) return
      keep.add(at)
      split(a, at)
      split(at, b)
    }
    for (let i = 1; i < anchors.length; i++) split(anchors[i - 1]!, anchors[i]!)
    if (keep.size <= MAX_KEYFRAMES) return [...keep].sort((a, b) => a - b)
  }
}
