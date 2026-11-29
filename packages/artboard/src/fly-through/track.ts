// SPDX-License-Identifier: Apache-2.0
// The fly-through's stops in the host's order, with their world positions and moves
// (docs/spec/fly-through.md, 2.1). Framework-free and Node-safe.
import type { FlyThrough, FlyThroughKind, FlyThroughStop } from '../types-fly-through'
import { canvasTiming, sceneryOnly } from './slides'

/** a stop as the host lists it: a slide's page id, a section's element id */

export interface FlyThroughStopRef {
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
  stop: FlyThroughStop
}

export interface Track {
  scenery?: true
  timing?: FlyThroughKind
  kind: FlyThroughKind
  /** the frame, CSS px */
  width: number
  height: number
  stops: TrackStop[]
  /** the last stop's world position */
  length: number
  /** a jump view (docs/spec/fly-through.md, 11.1): the move goes straight from `from` to `to` */
  jump?: FlyThroughJump
}

/** a direct jump: the stop indices it leaves and arrives at, and the track it is a view of */
export interface FlyThroughJump {
  from: number
  to: number
  base: Track
}

/** each kind's defaults; a strip's gap is the frame's width */
export const KIND_DEFAULTS: Record<
  FlyThroughKind,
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

/** each track's fly-through, for a kind whose planes read more than the track (a space's `show`) */
const made = new WeakMap<Track, FlyThrough>()
export const trackFlyThrough = (track: Track): FlyThrough | undefined =>
  made.get(track) ?? (track.jump ? made.get(track.jump.base) : undefined)

/** the track a jump view was made from (itself when it is none) */
export const baseTrack = (track: Track): Track => track.jump?.base ?? track

const views = new WeakMap<Track, Map<string, Track>>()
/**
 * The jump view of `track` from stop `from` to stop `to` (11.1): the same stops, read by a
 * direct kind as one move between the two; one object per jump, so kinds may cache by it
 */
export function jumpTrack(track: Track, from: number, to: number): Track {
  const base = baseTrack(track)
  let mine = views.get(base)
  if (!mine) views.set(base, (mine = new Map()))
  const key = `${from}>${to}`
  let view = mine.get(key)
  if (!view) mine.set(key, (view = { ...base, jump: { from, to, base } }))
  return view
}

/** the track of `fly-through` over the host's stops `refs`, in their order */
export function flyThroughTrack(
  flyThrough: FlyThrough,
  refs: readonly FlyThroughStopRef[],
  frame: { width: number; height: number },
): Track {
  const timing = canvasTiming(flyThrough)
  const defaults = KIND_DEFAULTS[timing ?? flyThrough.kind]
  const gapForKind = KIND_DEFAULTS[flyThrough.kind].gap
  const defaultGap = gapForKind === 'width' ? frame.width : gapForKind
  let at = 0
  const stops = refs.map(({ id }, index): TrackStop => {
    const stop = flyThrough.stops?.[id] ?? {}
    // a model's, a space's, a canvas's and a fixed camera's stops are their indices (a space measures its own path)
    const gap = index === 0 ? 0 : gapForKind === 1 ? 1 : Math.max(0, stop.gap ?? defaultGap)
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
    kind: flyThrough.kind,
    ...(sceneryOnly(flyThrough) ? { scenery: true as const } : {}),
    ...(timing ? { timing } : {}),
    width: frame.width,
    height: frame.height,
    stops,
    length: at,
  }
  made.set(track, flyThrough)
  return track
}
