// SPDX-License-Identifier: Apache-2.0
// A deck's show settings and recorded talk as a file holds them (docs/format/glad.md, A
// recorded talk).

const VOICE = /^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/
/** what the show's pen writes (InkLayer.svelte) */
const STROKE = /^M-?\d+ -?\d+( L-?\d+ -?\d+)*$/
/** ms no talk is longer than: a damaged length would make millions of scenes */
const DAY = 86_400_000
const ms = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const list = (v: unknown, ok: (o: Record<string, unknown>) => boolean) =>
  Array.isArray(v) && v.every((o) => typeof o === 'object' && o !== null && ok(o))

/** a well-formed recording: times in order, on its own clock */
function validRecording(v: unknown): boolean {
  const r = v as Record<string, unknown> | null
  if (typeof r !== 'object' || r === null || !ms(r.duration) || r.duration > DAY) return false
  const { duration } = r
  return (
    (r.voice === undefined || (typeof r.voice === 'string' && VOICE.test(r.voice))) &&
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
