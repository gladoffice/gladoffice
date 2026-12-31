// SPDX-License-Identifier: Apache-2.0
// A deck's show settings and recorded talk as a file holds them (docs/format/glad.md, A
// recorded talk).

import { TALK_CORNERS, TALK_SHAPES, TALK_SIZES } from '../types-show'

export const VOICE = /^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/
export const PICTURE = /^data:video\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/
/** what the show's pen writes (InkLayer.svelte) */
const STROKE = /^M-?\d+ -?\d+( L-?\d+ -?\d+)*$/
/** ms no talk is longer than: a damaged length would make millions of scenes */
const DAY = 86_400_000
const ms = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const list = (v: unknown, ok: (o: Record<string, unknown>) => boolean) =>
  Array.isArray(v) && v.every((o) => typeof o === 'object' && o !== null && ok(o))

/** clips in order of time, each within the recording */
const clips = (v: unknown, src: RegExp, duration: number) =>
  list(
    v,
    (c) =>
      typeof c.src === 'string' &&
      src.test(c.src) &&
      ms(c.at) &&
      ms(c.duration) &&
      c.at + c.duration <= duration,
  ) && (v as { at: number }[]).every((c, k, all) => !k || c.at >= all[k - 1]!.at)

const absentOr = (v: unknown, names: readonly string[]) =>
  v === undefined || names.includes(v as string)

const validCamera = (v: unknown, duration: number) => {
  const c = v as Record<string, unknown> | null
  return (
    typeof c === 'object' &&
    c !== null &&
    clips(c.clips, PICTURE, duration) &&
    absentOr(c.corner, TALK_CORNERS) &&
    absentOr(c.size, TALK_SIZES) &&
    absentOr(c.shape, TALK_SHAPES) &&
    (c.place === undefined ||
      (Array.isArray(c.place) && c.place.length === 2 && c.place.every((n) => ms(n) && n <= 1))) &&
    (c.hidden === undefined ||
      (Array.isArray(c.hidden) && c.hidden.every((id) => typeof id === 'string')))
  )
}

/** a well-formed recording: times in order, on its own clock */
function validRecording(v: unknown): boolean {
  const r = v as Record<string, unknown> | null
  if (typeof r !== 'object' || r === null || !ms(r.duration) || r.duration > DAY) return false
  const { duration } = r
  return (
    (r.voice === undefined || clips(r.voice, VOICE, duration)) &&
    (r.camera === undefined || validCamera(r.camera, duration)) &&
    list(
      r.slides,
      (s) =>
        typeof s.page === 'string' &&
        ms(s.at) &&
        s.at <= duration &&
        (s.back === undefined || s.back === true) &&
        (s.zoom === undefined || s.zoom === true) &&
        (s.clicks === undefined || (Array.isArray(s.clicks) && s.clicks.every(ms))) &&
        (s.on === undefined || list(s.on, (o) => ms(o.at) && typeof o.id === 'string')),
    ) &&
    (r.slides as { at: number }[]).every((s, k, all) => !k || s.at >= all[k - 1]!.at) &&
    (r.slides as unknown[]).length > 0 &&
    (r.screens === undefined ||
      list(
        r.screens,
        (s) =>
          ms(s.at) && ms(s.end) && s.end > s.at && (s.color === 'black' || s.color === 'white'),
      )) &&
    (r.ink === undefined ||
      list(
        r.ink,
        (s) =>
          typeof s.page === 'string' &&
          ms(s.at) &&
          ms(s.end) &&
          (s.gone === undefined || ms(s.gone)) &&
          (s.highlighter === undefined || s.highlighter === true) &&
          typeof s.d === 'string' &&
          STROKE.test(s.d),
      )) &&
    (r.laser === undefined ||
      list(
        r.laser,
        (trail) =>
          Array.isArray(trail) &&
          trail.length > 0 &&
          trail.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)),
      ))
  )
}

/**
 * Set Up Slide Show: only `loop: true` (design-slide-tools.md, Present button and its menu). A
 * malformed recording is dropped whole: half a talk would play out of step
 */
export function sanitizeShow(raw: Record<string, unknown>): void {
  if ((raw.show as { loop?: unknown } | null | undefined)?.loop === true) raw.show = { loop: true }
  else delete raw.show
  if (!validRecording(raw.recording)) delete raw.recording
}
