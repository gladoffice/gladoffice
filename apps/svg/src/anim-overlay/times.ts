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

/**
 * The ghost times around `currentTime` (ms): `before` and `after` of them, `step` frames apart,
 * counted from the playhead's frame. Past either end a time wraps round when the document
 * loops and is left out when it plays once; a time on the playhead's frame is left out.
 */
export function onionTimes(
  currentTime: number,
  settings: OnionSettings,
  document: { fps: number; duration: number; loop?: boolean },
): GhostTime[] {
  const fps = Math.max(1, document.fps)
  const frameMs = 1000 / fps
  const lastFrame = Math.max(0, Math.round(document.duration / frameMs))
  if (lastFrame === 0) return []
  const loop = document.loop !== false
  const playhead = Math.min(lastFrame, Math.max(0, Math.round(currentTime / frameMs)))
  const step = clampOnionSetting('step', settings.step)
  // a looping document's last frame is its first: the period is `lastFrame` frames
  const wrap = (frame: number) => ((frame % lastFrame) + lastFrame) % lastFrame
  const result: GhostTime[] = []
  const add = (side: GhostSide, count: number, sign: number) => {
    for (let index = 1; index <= clampOnionSetting(side, count); index += 1) {
      let frame = playhead + sign * index * step
      // looping, the end is the start, as playback wraps it; playing once, the end holds
      if (loop) frame = wrap(frame)
      else if (frame < 0 || frame > lastFrame) continue
      if (loop ? frame === wrap(playhead) : frame === playhead) continue
      result.push({ time: Math.min(document.duration, frame * frameMs), side, index })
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
