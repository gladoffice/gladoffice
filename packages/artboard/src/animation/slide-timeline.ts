// SPDX-License-Identifier: Apache-2.0
// A slide's timeline (docs/spec/editors/design-animation.md, Animated presentations): its
// rules and its pause points' edits. The file's reader uses them, so no motion code here;
// the turns from clicks to a clock and back are slide-clicks.ts.
import type { Page, SlideTimeline } from '../types'
import { clampSceneLength } from '../video/model'

/** the shortest segment, ms */
export const SEGMENT_MIN = 100

type Segment = SlideTimeline['segments'][number]

export const joined = (a?: string, b?: string) => [a, b].filter(Boolean).join('\n')
const segment = (start: number, notes?: string): Segment => ({
  start,
  ...(notes ? { notes } : {}),
})

/** segments at least `SEGMENT_MIN` long within `length`; one that has no room joins the one before */
function fitted(length: number, segments: readonly Segment[]): SlideTimeline {
  const out: Segment[] = [segment(0)]
  for (const s of [...segments].sort((a, b) => a.start - b.start)) {
    const start = Math.round(s.start)
    const last = out.at(-1)!
    if (start - last.start < SEGMENT_MIN || length - start < SEGMENT_MIN)
      out[out.length - 1] = segment(last.start, joined(last.notes, s.notes))
    else out.push(segment(start, s.notes))
  }
  return { length, segments: out }
}

/** a file's or an op's timeline with its times in range; undefined when it is not one */
export function fitTimeline(v: unknown): SlideTimeline | undefined {
  const t = v as Partial<SlideTimeline> | null
  if (typeof t !== 'object' || t === null || !Number.isFinite(t.length)) return undefined
  const segments = (Array.isArray(t.segments) ? t.segments : []).filter(
    (s) => Number.isFinite(s?.start) && (s.notes === undefined || typeof s.notes === 'string'),
  )
  return fitted(clampSceneLength(t.length!), segments)
}

/** the starts of the segments after the first */
export const pausesOf = (t: SlideTimeline): number[] => t.segments.slice(1).map((s) => s.start)
/** where the show stops: at each pause point, and at the end */
export const stopsOf = (t: SlideTimeline): number[] => [...pausesOf(t), t.length]

export const withLength = (t: SlideTimeline, ms: number): SlideTimeline =>
  fitted(clampSceneLength(ms), t.segments)
export const withPause = (t: SlideTimeline, at: number): SlideTimeline =>
  fitted(t.length, [...t.segments, segment(at)])
export const withoutPause = (t: SlideTimeline, i: number): SlideTimeline =>
  fitted(
    t.length,
    // moved onto the segment before, which takes its notes
    t.segments.map((s, k) => (k === i && k ? segment(t.segments[k - 1]!.start, s.notes) : s)),
  )
/** the pause point that starts segment `i` moved to `at`, between its neighbours */
export function movedPause(t: SlideTimeline, i: number, at: number): SlideTimeline {
  const from = t.segments[i - 1]
  if (!from || !t.segments[i]) return t
  const to = (t.segments[i + 1]?.start ?? t.length) - SEGMENT_MIN
  const start = Math.min(to, Math.max(from.start + SEGMENT_MIN, Math.round(at)))
  return {
    ...t,
    segments: t.segments.map((s, k) => (k === i ? segment(start, s.notes) : s)),
  }
}
const withSegmentNotes = (t: SlideTimeline, i: number, notes: string): SlideTimeline => ({
  ...t,
  segments: t.segments.map((s, k) => (k === i ? segment(s.start, notes) : s)),
})
/** a slide's speaker notes, or those of a `segment` of its timeline; empty ones go; in place */
export function writeNotes(page: Page | undefined, notes: string, at?: number): void {
  if (!page) return
  if (at === undefined) {
    if (notes) page.notes = notes
    else delete page.notes
  } else if (page.timeline) page.timeline = withSegmentNotes(page.timeline, at, notes)
}
