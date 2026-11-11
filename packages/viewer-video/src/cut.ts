// SPDX-License-Identifier: Apache-2.0
/**
 * Cut a part (docs/spec/viewers.md, Video): the start and end markers on the timeline, in
 * seconds. Pure range logic; the view only shows it.
 */

export interface Cut {
  start: number
  end: number
}

/** the shortest part, in seconds */
export const MIN_CUT = 0.1

const clamp = (t: number, duration: number) => Math.min(duration, Math.max(0, t || 0))

/** the part inside the video, start before end and at least `MIN_CUT` long */
export function clampCut(cut: Cut, duration: number): Cut {
  let start = clamp(Math.min(cut.start, cut.end), duration)
  let end = clamp(Math.max(cut.start, cut.end), duration)
  const min = Math.min(MIN_CUT, duration)
  if (end - start < min) {
    end = Math.min(duration, start + min)
    start = end - min
  }
  return { start, end }
}

/** the start marker at `t`; an end before it moves to the video's end */
export function markStart(cut: Cut | null, t: number, duration: number): Cut {
  const end = cut && cut.end > t ? cut.end : duration
  return clampCut({ start: Math.min(t, end), end }, duration)
}

/** the end marker at `t`; a start after it moves to the video's start */
export function markEnd(cut: Cut | null, t: number, duration: number): Cut {
  const start = cut && cut.start < t ? cut.start : 0
  return clampCut({ start, end: Math.max(t, start) }, duration)
}

/** what Save As writes: the part, or the whole video when none is marked */
export function rangeOf(cut: Cut | null, duration: number): Cut {
  return cut ? clampCut(cut, duration) : { start: 0, end: duration }
}
