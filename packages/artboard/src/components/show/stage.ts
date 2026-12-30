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
import { sectionRanges } from '../../sections/sections'
import type { ArtboardDocument, EffectSound, Page } from '../../types'
import { safeLinkUrl, slideStep } from '../../utils/links'
import type { ClockMoment } from './slide-clock'
import type { ShowStroke } from './tools.svelte'

/** shows started (a `random` transition differs from show to show) and the Mute choice */
export const showSession = {
  count: 0,
  muted: false,
  /** what Present drew, for the presenter view it hands the show to (Alt+F5) */
  ink: {} as Record<string, ShowStroke[]>,
}

/** the page's timeline as the show plays it: loops bounded, reduced to the motion level */
export const showTimeline = (doc: ArtboardDocument, page: Page, motion: MotionLevel): Timeline => {
  const full = boundLoops(buildTimeline(page, { ...pageContext(doc, page), triggers: true }))
  const shown = reduceTimeline(full, motion)
  // on a clock every step keeps its start: a pause point reveals the same with less motion
  if (page.timeline) shown.auto = shown.auto.map((s, i) => ({ ...s, delay: full.auto[i]!.delay }))
  return shown
}

/** the element under a click that starts effects of its own, the innermost one, or null */
export function triggerAt(at: Element, { triggers }: Timeline): string | null {
  if (!triggers) return null
  let el = at.closest('[data-el-id]')
  while (el && !triggers.some((t) => t.on === el!.getAttribute('data-el-id')))
    el = el.parentElement?.closest('[data-el-id]') ?? null
  return el && el.getAttribute('data-el-id')
}

/**
 * What the click `i` of `fired` (the elements clicked on this visit, in order) plays: that
 * element's next group, and after its last its first again
 */
export function firedSteps({ triggers }: Timeline, fired: string[], i: number): Step[] {
  const clicks = triggers?.find((t) => t.on === fired[i])?.clicks ?? []
  const before = fired.slice(0, i).filter((id) => id === fired[i]).length
  return clicks[before % clicks.length] ?? []
}

/** a page as the presenter view's windows play it, step by step together */
export type ShowStep = {
  doc: ArtboardDocument
  index: number
  /** how the page came: forward plays it in, back shows it finished */
  nav: 'forward' | 'back'
  /** the click builds played on it */
  clicks: number
  /** the elements clicked on it that start effects of their own, in order */
  fired?: string[]
  /** a slide with a timeline: where its clock stands */
  clock?: ClockMoment
  /** a followed zoom brought it: it zooms in instead of its own transition */
  zoomed?: boolean
}

/** the ms a followed zoom takes into its slide */
export const ZOOM_MS = 700

/** where a show is and how it moves, for `followLink` */
interface ShowPlace {
  pages: Page[]
  index: number
  nextIndex: number
  prevIndex: number
  lastViewed: number | null
  moves: { first(): void; last(): void; end(): void }
  /** `linked`: the element whose link to a chosen slide this is */
  go(i: number, how: ShowStep['nav'], linked?: Element): void
}

/**
 * Follows the link under a click in a show (docs/spec/editors/design-editing.md, Slide links);
 * false where there is none to follow. A click into a number input is the input's.
 */
export function followLink(at: Element, show: ShowPlace): boolean {
  if (at.closest('[data-show-input]')) return true
  const linked = at.closest('[data-link-page],[data-link-url],[data-link-show]')
  if (!linked) return false
  // a slide step goes where the keys would
  const step = slideStep(linked.getAttribute('data-link-show'))
  if (step) {
    const seen = show.lastViewed
    if (step === 'first' || step === 'last' || step === 'end') show.moves[step]()
    else if (step === 'last-viewed' && seen !== null)
      show.go(seen, seen < show.index ? 'back' : 'forward')
    else if (step === 'next' && show.nextIndex !== show.index) show.go(show.nextIndex, 'forward')
    else if (step === 'previous' && show.prevIndex !== show.index) show.go(show.prevIndex, 'back')
    return true
  }
  const target = linked.getAttribute('data-link-page')
  if (target) {
    const i = show.pages.findIndex((p) => p.id === target)
    // a link to a deleted page is ignored
    if (i >= 0) show.go(i, 'forward', linked)
    return i >= 0
  }
  const url = safeLinkUrl(linked.getAttribute('data-link-url'))
  // only the window that was clicked may open one (presenter view has two)
  if (url) at.ownerDocument.defaultView?.open(url, '_blank', 'noopener')
  return linked.hasAttribute('data-link-url')
}

/** a followed zoom with Return to zoom: the slide to come back to, and after which one */
export interface ZoomReturn {
  to: number
  after: number
}

/** the return of the zoom at slide `from` that leads to slide `to`; null when it has none */
export function zoomReturn(
  doc: ArtboardDocument,
  from: number,
  to: number,
  linked?: Element,
): ZoomReturn | null {
  if (!linked?.hasAttribute('data-zoom-return')) return null
  const section =
    linked.getAttribute('data-zoom') === 'section' &&
    sectionRanges(doc).find((r) => r.section.id === linked.getAttribute('data-zoom-section'))
  // a hidden slide at the section's end is never reached
  const last = section && section.pages.filter((p) => p === to || !doc.pages[p]!.hidden).at(-1)
  return { to: from, after: last || to }
}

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
