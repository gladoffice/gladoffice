// SPDX-License-Identifier: Apache-2.0
/**
 * What the show's windows share (docs/spec/editors.md, Presenter view; docs/spec/sound-effects.md,
 * Playing in Present): a page's timeline as the show plays it, its effect sounds scheduled
 * once, and the session's show count and Mute.
 */
import type { MotionLevel } from '../../animation/reduce'
import { boundLoops } from '../../animation/bounded'
import { reduceTimeline } from '../../animation/reduce'
import { buildTimeline, pageContext, type Step, type Timeline } from '../../animation/timeline'
import type { createSoundPlayer } from '../../sound/player'
import { stepSounds } from '../../sound/sounds'
import type { ArtboardDocument, EffectSound, Page } from '../../types'

/** shows started (a `random` transition differs from show to show) and the Mute choice */
export const showSession = { count: 0, muted: false }

/** the page's timeline as the show plays it: loops bounded, reduced to the motion level */
export const showTimeline = (doc: ArtboardDocument, page: Page, motion: MotionLevel): Timeline =>
  reduceTimeline(boundLoops(buildTimeline(page, pageContext(doc, page))), motion)

/** a page as the presenter view's windows play it, step by step together */
export type ShowStep = {
  doc: ArtboardDocument
  index: number
  /** how the page came: forward plays it in, back shows it finished */
  nav: 'forward' | 'back'
  /** the click builds played on it */
  clicks: number
}

/**
 * The window whose audio plays the show's sounds: the audience window while it is open,
 * else the presenter's own; only one window ever plays them.
 */
export const soundWindow = (audience: Window | null | undefined, presenter: Window): Window =>
  audience && !audience.closed ? audience : presenter

/**
 * Schedules the effect sounds of the steps a show starts: each sounding step once, at its
 * delays summed (`stepSounds`); `quiet` drops what is still waiting (a new page, the end).
 * With motion off nothing animates and no effect sound plays.
 */
export function showSounds(
  sounds: Pick<ReturnType<typeof createSoundPlayer>, 'play'>,
  motion: MotionLevel,
  byKey: () => Map<string, EffectSound>,
) {
  let timers: ReturnType<typeof setTimeout>[] = []
  return {
    steps(steps: Step[] | undefined) {
      if (!steps || motion === 'off') return
      for (const { at, key } of stepSounds(steps))
        timers.push(setTimeout(() => sounds.play(byKey().get(key)), at))
    },
    quiet() {
      for (const t of timers) clearTimeout(t)
      timers = []
    },
  }
}
