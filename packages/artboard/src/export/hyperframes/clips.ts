// SPDX-License-Identifier: Apache-2.0
// A HyperFrames composition's clips and their times (docs/spec/video.md, 5, Import): pure,
// with no import, so the content origin's measuring page (./measure.ts) bundles it alone.

export interface RawClip {
  id: string
  /** the `data-start` as written */
  start: string | null
  /** the `data-duration` as written */
  duration: string | null
  /** the id of the clip hosting the composition this clip is in; null: the root's */
  host: string | null
  /** an image, a video or audio clip (their durations default), or a nested composition */
  kind?: 'img' | 'video' | 'audio'
  /** a media file's own length, seconds, when known */
  mediaLength?: number
}

export interface ClipTime {
  /** ms on the composition's clock */
  start: number
  /** ms; absent: until the end of the composition holding it */
  duration?: number
}

/** a time in seconds as written (`2`, `1.5`, `0.25s`), ms; null when it is not one */
const secondsOf = (v: string | null): number | null => {
  if (v === null) return null
  const m = /^\s*(-?\d+(?:\.\d+)?|-?\.\d+)\s*s?\s*$/.exec(v)
  return m ? Math.round(Number(m[1]) * 1000) : null
}

/**
 * Every clip's time on the root's clock. A numeric `data-start` is seconds; any other is
 * `clip-id`, `clip-id + s` or `clip-id - s`: the end of that clip of the same composition,
 * moved. A clip's start is local to the composition holding it (its host's start added). A
 * reference to an unknown clip, one without a duration, or a cycle leaves the clip at 0.
 * Images last 3 s, media their own length, unless `data-duration` says otherwise.
 */
export function resolveClipTimes(clips: readonly RawClip[]): Map<string, ClipTime> {
  const byId = new Map(clips.map((c) => [c.id, c]))
  const local = new Map<string, number>()
  const visiting = new Set<string>()
  const durationOf = (c: RawClip): number | undefined => {
    const d = secondsOf(c.duration)
    if (d !== null && d >= 0) return d
    if (c.kind === 'img') return 3000
    if ((c.kind === 'video' || c.kind === 'audio') && c.mediaLength)
      return Math.round(c.mediaLength * 1000)
    return undefined
  }
  const startOf = (c: RawClip): number => {
    const known = local.get(c.id)
    if (known !== undefined) return known
    let at = 0
    const n = secondsOf(c.start)
    if (n !== null) at = Math.max(0, n)
    else if (c.start && !visiting.has(c.id)) {
      const m = /^\s*([^\s+-][^\s]*?)\s*(?:([+-])\s*(\d+(?:\.\d+)?|\.\d+)\s*s?)?\s*$/.exec(c.start)
      const ref = m ? byId.get(m[1]!) : undefined
      if (ref && ref.host === c.host && ref.id !== c.id) {
        visiting.add(c.id)
        const d = durationOf(ref)
        if (d !== undefined && !visiting.has(ref.id)) {
          const end = startOf(ref) + d
          const shift = m![3] ? Math.round(Number(m![3]) * 1000) * (m![2] === '-' ? -1 : 1) : 0
          at = Math.max(0, end + shift)
        }
        visiting.delete(c.id)
      }
    }
    local.set(c.id, at)
    return at
  }
  const out = new Map<string, ClipTime>()
  const absolute = (c: RawClip, depth = 0): number => {
    const host = c.host ? byId.get(c.host) : undefined
    return startOf(c) + (host && depth < 32 ? absolute(host, depth + 1) : 0)
  }
  for (const c of clips) {
    const d = durationOf(c)
    out.set(c.id, { start: absolute(c), ...(d !== undefined ? { duration: d } : {}) })
  }
  return out
}

/**
 * The timed clips under a composition's `root` (every element with `data-start`), each with
 * the clip hosting the composition it is in (`[data-composition-id]`, the root's: null).
 * `idOf` names an element (its `id`, else one made up); `lengths` are media lengths, seconds.
 */
export function clipsOf(
  root: Element,
  idOf: (el: Element) => string,
  lengths: Map<Element, number> = new Map(),
): RawClip[] {
  return Array.from(root.querySelectorAll('[data-start]')).map((el) => {
    const tag = el.tagName.toLowerCase()
    const host = el.parentElement?.closest('[data-composition-id]')
    const kind = tag === 'img' ? 'img' : tag === 'video' || tag === 'audio' ? tag : undefined
    const length = lengths.get(el)
    return {
      id: idOf(el),
      start: el.getAttribute('data-start'),
      duration: el.getAttribute('data-duration'),
      host: host && host !== root ? idOf(host) : null,
      ...(kind ? { kind } : {}),
      ...(length ? { mediaLength: length } : {}),
    }
  })
}
