// SPDX-License-Identifier: Apache-2.0
// A page transition as a function of time (docs/spec/motion.md, 9.1 item 5): what the
// incoming page looks like `t` ms into its transition, from the same keyframes and easing
// the show plays as CSS (keyframes.ts transitionAnimation). The video export reads it.
import type { TransitionEffect } from '../types'
import { easing } from './easing'
import { TRANSITIONS, PLAYED_TRANSITIONS } from './effects/transitions'
import { frameAt, withEnds, type MotionFrame } from './frame'
import { fnv1a } from './random'

/**
 * The transition the show plays for `effect`: `random` picks one from `seed` (the page and
 * the show, motion.md 1.7), Morph outside the show is a fade, an unknown id a fade.
 */
export function playedTransition(effect: TransitionEffect | string, seed = ''): string {
  const id =
    effect === 'random'
      ? PLAYED_TRANSITIONS[fnv1a(seed) % PLAYED_TRANSITIONS.length]!
      : effect === 'morph'
        ? 'fade'
        : effect
  return TRANSITIONS[id] ? id : 'fade'
}

/**
 * the incoming page `t` ms into a transition of `duration` ms (a played id, see above),
 * with the page transition's params (a wipe's side, a fade through black)
 */
export function transitionFrame(
  played: string,
  duration: number,
  t: number,
  params: Record<string, unknown> = {},
): MotionFrame {
  const tr = TRANSITIONS[played] ?? TRANSITIONS.fade!
  const frames = withEnds(tr.keyframes!({ params } as never))
  const p = duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 1
  return frameAt(frames, p, easing(typeof tr.easing === 'string' ? tr.easing : undefined))
}

/** the transform origin of a played transition when it is not the page's centre (a 3-D turn) */
export const transitionOrigin = (played: string): string | undefined => TRANSITIONS[played]?.origin
