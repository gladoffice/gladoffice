// SPDX-License-Identifier: Apache-2.0
// The stage's stops in the host's order, with their world positions and moves
// (docs/spec/slides-stage.md, 2.1). Framework-free and Node-safe.
import type { Stage, StageKind, StageStop } from '../types-stage'

/** a stop as the host lists it: a slide's page id, a section's element id */
export interface StageStopRef {
  id: string
}

export interface TrackStop {
  id: string
  index: number
  /** the stop's world position: strip px along x, road units along −z, model its index */
  at: number
  /** the distance from the previous stop (0 for the first) */
  gap: number
  /** ms of the move arriving here */
  duration: number
  /** the easing id of the move arriving here */
  ease: string
  /** the stop's own entry (empty when it has none) */
  stop: StageStop
}

export interface Track {
  kind: StageKind
  /** the frame, CSS px */
  width: number
  height: number
  stops: TrackStop[]
  /** the last stop's world position */
  length: number
}

/** each kind's defaults; a strip's gap is the frame's width */
export const KIND_DEFAULTS: Record<
  StageKind,
  { gap: number | 'width'; duration: number; ease: string }
> = {
  strip: { gap: 'width', duration: 1600, ease: 'glide' },
  model: { gap: 1, duration: 1400, ease: 'settle' },
  road: { gap: 3000, duration: 1500, ease: 'glide' },
  space: { gap: 1, duration: 1800, ease: 'glide' },
  canvas: { gap: 1, duration: 1500, ease: 'glide' },
  fixed: { gap: 1, duration: 1500, ease: 'glide' },
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** each track's stage, for a kind whose planes read more than the track (a space's `show`) */
const made = new WeakMap<Track, Stage>()
export const trackStage = (track: Track): Stage | undefined => made.get(track)

/** the track of `stage` over the host's stops `refs`, in their order */
export function stageTrack(
  stage: Stage,
  refs: readonly StageStopRef[],
  frame: { width: number; height: number },
): Track {
  const defaults = KIND_DEFAULTS[stage.kind]
  const defaultGap = defaults.gap === 'width' ? frame.width : defaults.gap
  let at = 0
  const stops = refs.map(({ id }, index): TrackStop => {
    const stop = stage.stops?.[id] ?? {}
    // a model's, a space's, a canvas's and a fixed camera's stops are their indices (a space measures its own path)
    const gap =
      index === 0
        ? 0
        : KIND_DEFAULTS[stage.kind].gap === 1
          ? 1
          : Math.max(0, stop.gap ?? defaultGap)
    at += gap
    return {
      id,
      index,
      at,
      gap,
      duration: clamp(stop.duration ?? defaults.duration, 300, 6000),
      ease: stop.ease ?? defaults.ease,
      stop,
    }
  })
  const track: Track = {
    kind: stage.kind,
    width: frame.width,
    height: frame.height,
    stops,
    length: at,
  }
  made.set(track, stage)
  return track
}
