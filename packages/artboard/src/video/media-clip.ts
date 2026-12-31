// SPDX-License-Identifier: Apache-2.0
// Video and audio elements as clips (docs/spec/video.md, 11): which moment of its source a
// clip plays at a time, and the edits of the timeline and the AI (trim, slip, split, the
// time a new clip takes). Pure; the engine's own needs (settings, autoplay) are in model.ts.
import type { CanvasElement, ElementTime, MediaClip, MediaElement, Page } from '../types'
import { withLength } from '../animation/slide-timeline'
import {
  RATE_MAX,
  RATE_MIN,
  SCENE_MAX,
  TIME_MIN,
  VIDEO_MAX,
  clampRate,
  clampTime,
  clipSettings,
  elementWindow,
  sanitizeMediaClip,
  sceneLength,
} from './model'

/** the speeds the bar's menu and the Format panel offer */
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const

export { RATE_MAX, RATE_MIN }

/**
 * The moment of its source (ms) a clip shows `elapsed` ms after it started playing: from
 * its offset at its rate; past the source's end a looped clip starts again from the
 * source's start, another holds its last frame and is `silent`. A source of unknown
 * length never ends.
 */
export function sourceAt(
  el: Pick<MediaElement, 'clip' | 'loop' | 'duration'>,
  elapsed: number,
): { at: number; silent: boolean } {
  const { offset, rate } = clipSettings(el)
  const at = offset + Math.max(0, elapsed) * rate
  const length = el.duration
  if (!length || !(length > 0) || at < length) return { at, silent: false }
  if (el.loop) return { at: at % length, silent: false }
  return { at: length, silent: true }
}

/** the scene ms a clip of `el` plays before its source runs out (Infinity: loops or unknown) */
export function playable(el: Pick<MediaElement, 'clip' | 'loop' | 'duration'>): number {
  if (el.loop || !el.duration) return Infinity
  const { offset, rate } = clipSettings(el)
  return Math.max(0, (el.duration - offset) / rate)
}

/**
 * whether the scene's end cuts a clip shown `time` on a scene `scene` ms long: its end edge
 * stops there while its source (looped or of unknown length: always) goes on
 */
export function sceneCutsClip(
  el: Pick<MediaElement, 'clip' | 'loop' | 'duration'>,
  time: { start: number; end: number },
  scene: number,
): boolean {
  return time.end >= scene && time.start + playable(el) > scene
}

/**
 * Where a clip's whole source lies on the scene's clock when the clip starts at `start`
 * (the timeline's lighter extent): null for a looped clip or one of unknown length
 */
export function sourceSpan(
  el: Pick<MediaElement, 'clip' | 'loop' | 'duration'>,
  start: number,
): { from: number; to: number } | null {
  if (el.loop || !el.duration) return null
  const { offset, rate } = clipSettings(el)
  return { from: start - offset / rate, to: start + (el.duration - offset) / rate }
}

/** a clip with `patch` applied and cleaned (fields at their defaults left out) */
export function withClip(
  clip: MediaClip | undefined,
  patch: Partial<MediaClip>,
): MediaClip | undefined {
  const next: Record<string, unknown> = { ...clip }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k]
    else next[k] = k === 'rate' ? clampRate(v) : v
  }
  return sanitizeMediaClip(next)
}

/** set an element's time and clip (an absent one removed) */
function apply(el: MediaElement, time: ElementTime | undefined, clip: MediaClip | undefined) {
  if (time) el.time = time
  else delete el.time
  if (clip) el.clip = clip
  else delete el.clip
}

/**
 * Drag a clip's left edge to `start` (ms on the scene's clock): a trim moves `time.start`
 * and the offset together, so the frames after the edge stay where they are (the offset
 * never goes below 0, which stops the edge); with `slip` only the start moves. The end
 * stays; the time keeps at least 100 ms.
 */
export function trimStart(el: MediaElement, start: number, scene: number, slip = false): void {
  const { start: was, end } = elementWindow(el, scene)
  const { offset, rate } = clipSettings(el)
  let at = Math.min(Math.max(0, start), Math.min(end, scene) - TIME_MIN)
  // a trim cannot reach before the source's start
  if (!slip) at = Math.max(at, was - offset / rate)
  const time = clampTime({ start: at, end }, scene)
  const moved = offset + ((time?.start ?? 0) - was) * rate
  const clip = slip ? el.clip : withClip(el.clip, { offset: moved || undefined })
  apply(el, time, clip)
}

/**
 * Split a clip at `at` (ms on the scene's clock) into two: the element stops at `at`, and
 * the copy (`id`) starts there with its offset moved on by what the first part played, so
 * it plays on without a jump. The first keeps its effects and its fade in, the second its
 * fade out and no effects (it plays by itself). Null when `at` leaves less than 100 ms to
 * either part.
 */
export function splitClip(
  el: MediaElement,
  at: number,
  scene: number,
  id: string,
): MediaElement | null {
  const { start, end } = elementWindow(el, scene)
  const stop = Math.min(end, scene)
  if (!(at - start >= TIME_MIN && stop - at >= TIME_MIN)) return null
  const { offset, rate } = clipSettings(el)
  at = Math.round(at)
  // a JSON copy: an element is plain data (and may be a draft, which cannot be cloned)
  const second = JSON.parse(JSON.stringify({ ...el, id })) as MediaElement
  delete second.animation
  delete second.animations
  apply(
    second,
    clampTime({ start: at, end: stop }, scene),
    withClip(el.clip, { offset: offset + (at - start) * rate, fadeIn: undefined }),
  )
  apply(el, clampTime({ start, end: at }, scene), withClip(el.clip, { fadeOut: undefined }))
  return second
}

/** the media elements of a page, groups included */
function mediaIn(els: readonly CanvasElement[], out: MediaElement[] = []): MediaElement[] {
  for (const el of els)
    if (el.type === 'media') out.push(el)
    else if (el.type === 'group') mediaIn(el.children, out)
  return out
}

/**
 * The time a video or audio element added to a scene takes (docs/spec/video.md, 11,
 * Adding): from `playhead` (ms on the scene's clock) for its source's length, cut at the
 * scene's end. When the scene holds nothing else and is shorter than a video, the scene
 * first takes the video's length (up to the scene limit and what the 30 minutes leave).
 * `page` is changed in place (`advanceAfter`); `added` are the new elements, on it already.
 */
export function placeMedia(
  page: Page,
  added: readonly CanvasElement[],
  opts: { playhead: number; total: number },
): void {
  const media = mediaIn(added).filter((m) => !m.music && !m.time)
  if (!media.length) return
  const ids = new Set(added.map((e) => e.id))
  const empty = page.elements.every((e) => ids.has(e.id))
  let scene = sceneLength(page)
  const video = media.find((m) => m.kind === 'video' && m.duration)
  if (empty && video && video.duration! > scene) {
    const room = VIDEO_MAX - (opts.total - scene)
    scene = Math.max(scene, Math.min(SCENE_MAX, room, Math.round(video.duration!)))
    if (page.timeline) page.timeline = withLength(page.timeline, scene)
    else page.advanceAfter = scene
  }
  const from = empty ? 0 : Math.min(Math.max(0, opts.playhead), scene - TIME_MIN)
  for (const m of media) {
    const length = m.duration ? playable(m) : Infinity
    const time = clampTime({ start: from, end: Math.min(scene, from + length) }, scene)
    if (time) m.time = time
  }
}
