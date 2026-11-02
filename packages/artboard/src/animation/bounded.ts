// SPDX-License-Identifier: Apache-2.0
// Loops are bounded (docs/spec/motion.md, 1.5): once a page is still nothing keeps moving. A
// loop plays the whole periods that fit in five seconds (one to three) and rests; the pause
// toggle is only needed where motion still lasts longer than five seconds (WCAG 2.2.2).
import type { Step, Timeline } from './timeline'

/** how long a loop may move, ms */
export const LOOP_BUDGET = 5000
/** the most periods a loop plays */
const MAX_REPS = 3

/** the periods a loop of `duration` ms plays */
export function loopReps(duration: number): number {
  return Math.max(1, Math.min(MAX_REPS, Math.floor(LOOP_BUDGET / Math.max(1, duration))))
}

const bound = (s: Step): Step => {
  if (s.kind !== 'loop') return s
  // a loop that stops by itself (its `stop`) keeps it
  const reps = s.reps ?? loopReps(s.duration)
  return {
    ...s,
    reps,
    // the shader background's and the lens's clocks rest with it
    ...(s.gl ? { gl: { ...s.gl, r: reps } } : {}),
    ...(s.lens ? { lens: { ...s.lens, n: reps } } : {}),
  }
}

/** the timeline with every loop bounded */
export function boundLoops(t: Timeline): Timeline {
  const out: Timeline = { ...t, auto: t.auto.map(bound), clicks: t.clicks.map((c) => c.map(bound)) }
  if (t.loops) out.loops = t.loops.map(bound)
  return out
}

/** how long a step moves, ms (a loop: its periods; an endless one: Infinity) */
const span = (s: Step) =>
  s.kind === 'loop' ? (s.reps ? s.reps * s.duration : Infinity) : s.duration

/** does the timeline still move for longer than five seconds at a time */
export function longMotion(t: Timeline): boolean {
  return [...t.auto, ...t.clicks.flat(), ...(t.loops ?? [])].some(
    (s) => s.kind !== 'media' && span(s) > LOOP_BUDGET,
  )
}
