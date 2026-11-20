// SPDX-License-Identifier: Apache-2.0
// Reduced motion (docs/spec/motion.md, 1.5): what a page plays when the viewer asks for
// less motion, or none.
import type { MotionPolicy } from '../types'
import type { Step, Timeline } from './timeline'

/** how much motion plays: everything, reduced (short fades), or none (final states) */
export type MotionLevel = 'full' | 'reduced' | 'off'

/**
 * The timeline as it plays at `level`. Reduced: an entrance or an exit that has a fade
 * form becomes a 200 ms fade (staggers at most 40 ms), the rest jump to their end state
 * or do not play; the camera, loops, hover and scroll steps are off (a video's element
 * times, kept in the camera's group, stay); a count up shows its
 * number. Off: everything at its end state at once; clicks still reveal their steps.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function reduceTimeline(timeline: Timeline, level: MotionLevel): Timeline {
  if (level === 'full') return timeline
  const one = (s: Step): Step => {
    const out: Step = { ...s, delay: level === 'off' ? 0 : Math.min(s.delay, 40) }
    delete out.count
    delete out.curve
    // parts show as the renderer draws them: their final state
    delete out.parts
    // generated pieces (sparks, typing dots, trail copies) are motion too (9.8)
    delete out.pieces
    // segments, masks, styled overlays and style moves play in full motion only (9.9)
    delete out.seg
    delete out.mask
    delete out.ov
    delete out.sty
    // a shader background and an axis lens are motion too (9.14)
    delete out.gl
    delete out.lens
    // a living picture shows its still (docs/spec/living-photo.md, 3.2)
    delete out.lp
    if (s.kind === 'media') return out
    if (level === 'reduced' && s.rm === 'fade' && (s.kind === 'entrance' || s.kind === 'exit')) {
      out.duration = 200
      out.ease = 'linear'
      // an exit fades from 1 to 0, an entrance from 0 to 1
      out.kf = [
        { o: 0, opacity: +(s.kind === 'exit') },
        { o: 1, opacity: +(s.kind !== 'exit') },
      ]
      return out
    }
    out.duration = 0
    // what stays (a motion path's end) jumps there; the rest does not move
    if (!s.hold || s.rm === 'none') delete out.kf
    return out
  }
  // a video's element times (in the camera's group) are when an element shows, not
  // motion (docs/spec/video.md, 1)
  return {
    auto: timeline.auto.map(one),
    clicks: timeline.clicks.map((group) => group.map(one)),
    camera: timeline.camera?.filter((s) => s.effect === 'time'),
  }
}

/** the reduction's source, embedded in exported HTML */
export const REDUCE_SOURCE = reduceTimeline.toString()

/** where the app keeps the viewer's Motion setting (docs/spec/motion.md, 1.5) */
const MOTION_SETTING_KEY = 'gladoffice-motion'

/**
 * The motion level here: the app's Motion setting (`full`, `reduced`, `off`), else the
 * system's `prefers-reduced-motion`.
 */
export function motionLevel(): MotionLevel {
  try {
    const set = globalThis.localStorage?.getItem(MOTION_SETTING_KEY)
    if (set === 'full' || set === 'reduced' || set === 'off') return set
  } catch {
    // storage blocked: follow the system
  }
  if (typeof matchMedia !== 'function') return 'full'
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
}

/**
 * A policy that plays no entrances, scroll effects or loops (docs/spec/motion.md, 9.27):
 * never, and hover only (which keeps the hover effects where a page has them).
 */
export const stillPolicy = (policy: MotionPolicy | undefined): boolean =>
  policy === 'never' || policy === 'hover-only'

/**
 * The timeline a page carries under its policy (docs/spec/motion.md, 9.27): a still policy
 * the off timeline, hover only with the page's hover group kept; the others all of it.
 */
export function policyTimeline(timeline: Timeline, policy: MotionPolicy | undefined): Timeline {
  if (!stillPolicy(policy)) return timeline
  const off = reduceTimeline(timeline, 'off')
  return policy === 'hover-only' && timeline.hover?.length ? { ...off, hover: timeline.hover } : off
}

/**
 * The level a document plays at for its viewers (docs/spec/motion.md, 9.27): never and
 * hover only are off (hover only plays its hovers beside it), always is full motion, and
 * the system's setting (the default) is reduced when the viewer asks for less motion
 * (`reduce`).
 */
export function policyLevel(policy: MotionPolicy | undefined, reduce: boolean): MotionLevel {
  if (stillPolicy(policy)) return 'off'
  return policy === 'always' || !reduce ? 'full' : 'reduced'
}

/**
 * The level the editor's show plays a document at (docs/spec/motion.md, 9.27): its policy,
 * and under `system` the viewer's own (`motionLevel()`: the app's Motion setting, else the
 * system's).
 */
export function policyMotionLevel(policy: MotionPolicy | undefined): MotionLevel {
  if (stillPolicy(policy)) return 'off'
  return policy === 'always' ? 'full' : motionLevel()
}
