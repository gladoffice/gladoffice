// SPDX-License-Identifier: Apache-2.0
// How long a video stands at the pause points of a slide's timeline, where the show waits for a
// click (docs/spec/editors/design-animation.md, Animated presentations, Exports).
import { pausesOf } from '../../animation/slide-timeline'
import type { Timeline } from '../../animation/timeline'
import type { ArtboardDocument, CanvasElement, Page } from '../../types'
import { elementTime, LONGEST, LOOK, textTime } from '../../video/reading'

/** the page's own clock stands at `at` for `ms` */
export interface PauseHold {
  at: number
  ms: number
}

/** what there is to read on the page: when each piece comes, and how long it takes, ms */
function pieces(page: Page, timeline: Timeline): { at: number; ms: number }[] {
  const entrances: { id: string; paragraph?: number; at: number }[] = []
  let clock = 0
  for (const { id, kind, paragraph, delay } of timeline.auto) {
    clock += delay
    if (kind === 'entrance') entrances.push({ id, paragraph, at: clock })
  }
  const out: { at: number; ms: number }[] = []
  const walk = (els: CanvasElement[], from: number) => {
    for (const el of els) {
      if (el.hidden || el.master) continue
      const own = entrances.filter((s) => s.id === el.id)
      const at = Math.max(
        el.time?.start ?? from,
        own.length ? Math.min(...own.map((s) => s.at)) : 0,
      )
      // of a text built by paragraph each comes on its own
      const built = own.filter((s) => s.paragraph !== undefined)
      if (el.type === 'group') walk(el.children, at)
      else if (el.type === 'text' && built.length) {
        const said = el.text.split('\n')
        for (const s of built) out.push({ at: s.at, ms: textTime(said[s.paragraph!] ?? '') })
      } else out.push({ at, ms: elementTime(el) })
    }
  }
  walk(page.elements, 0)
  return out
}

/**
 * Each pause point of `page` with its hold: as long as the recorded talk stood there, else the
 * page's own Advance after, else the time to read what came since the pause point before.
 */
export function pauseHolds(
  doc: Pick<ArtboardDocument, 'recording'>,
  page: Page,
  timeline: Timeline,
): PauseHold[] {
  if (!page.timeline) return []
  // by turns when the talk came to a pause point and when it went on (types-show.ts, TalkSlide)
  const talk = doc.recording?.slides.find((s) => s.page === page.id && !s.back)?.clicks ?? []
  const read = pieces(page, timeline)
  let from = 0
  return pausesOf(page.timeline).map((at, k) => {
    const came = read.filter((p) => p.at >= from && p.at < at)
    from = at
    const [stop, on] = [talk[2 * k], talk[2 * k + 1]]
    const ms =
      stop !== undefined && on !== undefined
        ? Math.max(0, on - stop)
        : (page.advanceAfter ?? Math.min(LONGEST, LOOK + came.reduce((sum, p) => sum + p.ms, 0)))
    return { at, ms: Math.round(ms) }
  })
}
