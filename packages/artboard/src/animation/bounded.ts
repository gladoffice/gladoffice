// SPDX-License-Identifier: Apache-2.0
// Loops are bounded (docs/spec/motion.md, 1.5): once a page is still nothing keeps moving. A
// loop plays the whole periods that fit in five seconds (one to three, a longer period once)
// and rests; the pause toggle is only needed where motion never ends (WCAG 2.2.2). A living
// photo is the exception: it is never bounded.
import type { Step, Timeline } from './timeline'

/** how long a loop may move, ms */
const LOOP_BUDGET = 5000
/** the most periods a loop plays */
const MAX_REPS = 3

/** the periods a loop of `duration` ms plays */
export function loopReps(duration: number): number {
  return Math.max(1, Math.min(MAX_REPS, Math.floor(LOOP_BUDGET / Math.max(1, duration))))
}

const bound = (s: Step): Step => {
  // a living photo loops for as long as its page shows (owner decision, 2026-11-19)
  if (s.kind !== 'loop' || s.effect === 'living-photo') return s
  // a loop that stops by itself (its `stop`) keeps it
  const reps = s.reps ?? loopReps(s.duration)
  return {
    ...s,
    reps,
    // the shader background's, the lens's and a living picture's clocks rest with it
    ...(s.gl ? { gl: { ...s.gl, r: reps } } : {}),
    ...(s.lens ? { lens: { ...s.lens, n: reps } } : {}),
    ...(s.lp ? { lp: { ...s.lp, r: reps } } : {}),
  }
}

/** the timeline with every loop bounded */
export function boundLoops(t: Timeline): Timeline {
  const out: Timeline = { ...t, auto: t.auto.map(bound), clicks: t.clicks.map((c) => c.map(bound)) }
  if (t.triggers)
    out.triggers = t.triggers.map(({ on, clicks }) => ({
      on,
      clicks: clicks.map((c) => c.map(bound)),
    }))
  if (t.loops) out.loops = t.loops.map(bound)
  return out
}

/**
 * does the timeline hold motion that never ends (a loop with no bound): the only motion that
 * needs the pause toggle (owner decision, 2026-11-02; a long single pass does not)
 */
export function endlessMotion(t: Timeline): boolean {
  return [...t.auto, ...t.clicks.flat(), ...(t.loops ?? [])].some(
    (s) => s.kind === 'loop' && !s.reps,
  )
}
