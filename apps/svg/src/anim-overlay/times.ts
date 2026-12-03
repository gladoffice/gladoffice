// SPDX-License-Identifier: Apache-2.0
// When the onion skin's ghosts are and how strong they show (docs/spec/svg-bones.md, Onion
// skin and motion paths). Pure: no DOM, no Svelte.
import type { OnionSettings } from '../store/editor.svelte'

export type GhostSide = 'before' | 'after'

export interface GhostTime {
  /** ms, on a whole frame */
  time: number
  side: GhostSide
  /** 1 for the ghost next to the playhead, 2 for the next one… */
  index: number
}

/** the limits of the settings fields: Before and After 0 to 10, Every 1 to 60 frames */
export const ONION_LIMITS = {
  before: { min: 0, max: 10 },
  after: { min: 0, max: 10 },
  step: { min: 1, max: 60 },
} as const

/** A setting as typed, made a whole number within its limits. */
export function clampOnionSetting(name: keyof OnionSettings, value: number): number {
  const { min, max } = ONION_LIMITS[name]
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}

/** within float noise of each other (ms) */
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6

/**
 * The index of the last whole frame inside `duration` (ms): a last frame shorter than the
 * others still counts (10 fps, 1,040 ms: frame 10 at 1,000 ms).
 */
export function lastWholeFrame(duration: number, frameMs: number): number {
  return Math.max(0, Math.floor(duration / frameMs + 1e-9))
}

/**
 * The ghost times around `currentTime` (ms): `before` and `after` of them, `step` frames apart,
 * counted from the playhead's frame. Past either end a time wraps round by the duration when
 * the document loops, as playback does (the end is the start), and is left out when it plays
 * once; a time on the playhead's own is left out.
 */
export function onionTimes(
  currentTime: number,
  settings: OnionSettings,
  document: { fps: number; duration: number; loop?: boolean },
): GhostTime[] {
  const { duration } = document
  if (!(duration > 0)) return []
  const frameMs = 1000 / Math.max(1, document.fps)
  const loop = document.loop !== false
  const last = lastWholeFrame(duration, frameMs)
  const playhead = Math.min(last, Math.max(0, Math.round(currentTime / frameMs))) * frameMs
  const step = clampOnionSetting('step', settings.step)
  const wrap = (time: number) => {
    const inside = ((time % duration) + duration) % duration
    return same(inside, duration) ? 0 : inside
  }
  const result: GhostTime[] = []
  const add = (side: GhostSide, count: number, sign: number) => {
    for (let index = 1; index <= clampOnionSetting(side, count); index += 1) {
      let time = playhead + sign * index * step * frameMs
      if (loop) time = wrap(time)
      else if (time < -1e-6 || time > duration + 1e-6) continue
      if (same(time, loop ? wrap(playhead) : playhead)) continue
      result.push({ time: Math.min(duration, Math.max(0, time)), side, index })
    }
  }
  add('before', settings.before, -1)
  add('after', settings.after, 1)
  return result
}

/** The opacity of the `index`-th of `count` ghosts on a side: 0.5 next to the playhead. */
export function ghostOpacity(index: number, count: number): number {
  const n = Math.max(1, count)
  return (0.5 * (n + 1 - Math.min(n, Math.max(1, index)))) / n
}
