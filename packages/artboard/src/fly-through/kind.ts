// SPDX-License-Identifier: Apache-2.0
// The render hook every fly-through kind implements (docs/spec/fly-through.md, 2.2). Hosts never
// import a kind directly: they load it with `loadFlyThroughKind`.
import type { FlyThrough } from '../types-fly-through'
import type { Track } from './track'

export interface FlyThroughFrame {
  /** the frame (slide or viewport), CSS px */
  width: number
  height: number
  /** edit: the canvas, locked; show: Present and exports that play; still: one picture */
  mode: 'edit' | 'show' | 'still'
  /** prefers-reduced-motion: the layer draws stops only */
  reduced: boolean
  /** phones and thumbnails (docs/spec/fly-through.md, 2.6) */
  light: boolean
  /**
   * a website's design size, when the frame is its viewport, and whether its page is laid
   * out by CSS: a kind placed in design px (a model's poses) is placed as the page places its
   * content (`designPlace`, 2.5)
   */
  design?: { width: number; height: number; responsive?: boolean }
  /** an export's addresses of the kind's built-in pictures by name (a space's body maps, 9.7) */
  assets?: Readonly<Record<string, string>>
}

export interface FlyThroughLayer {
  /** the assets the layer needs are loaded */
  ready: Promise<void>
  /**
   * draw the fly-through at driver t; `moving` while the driver changes (the hero walks); `jump`:
   * a direct kind's jump view (docs/spec/fly-through.md, 11.1), read with `span`
   */
  draw(t: number, moving?: boolean, jump?: Track): void
  resize(width: number, height: number): void
  /** the fly-through was edited */
  update(flyThrough: FlyThrough, track: Track): void
  destroy(): void
}

/** how one stop's content shows at a driver value (Slides only) */
export interface PlaneShot {
  index: number
  /** CSS transform of that stop's content, relative to the frame */
  transform: string
  opacity: number
  /** stacking order, larger in front */
  z: number
}

/** a phone-width window: a kind marked `stillsOnPhone` draws stills there (2.5, 2.6) */
export const PHONE_QUERY = '(max-width: 639.98px)'

export interface FlyThroughKindModule {
  /** on a phone the fly-through shows stills, no live layer (2.5, Phones; 2.6, Stills on phones) */
  stillsOnPhone?: boolean
  /** put the layer's own DOM into `host`, filling it, pointer-events none */
  mount(
    host: HTMLElement,
    flyThrough: FlyThrough,
    track: Track,
    frame: FlyThroughFrame,
  ): FlyThroughLayer
  /**
   * a picture of the fly-through at t, a PNG or SVG data URL; `moving`: a frame inside a move and
   * its way (1 on, -1 back), so a strip's hero walks (docs/spec/fly-through.md, 3.1)
   */
  still(
    flyThrough: FlyThrough,
    track: Track,
    t: number,
    size: { width: number; height: number },
    moving?: -1 | 1,
  ): Promise<string>
  /** which stops' contents show at t and how (2.4); a direct jump passes its jump view (11.1) */
  planes(track: Track, t: number): PlaneShot[]
  /** The foreground canvas has its own track for boards in view and zoom reveal. */
  planeTrack?(track: Track): Track
}

/** Other boards at rest (11.4): on a canvas at every stop, on other kinds at camera stops. */
export function restPlanes(kind: FlyThroughKindModule, track: Track, t: number): PlaneShot[] {
  if (!Number.isInteger(t) || (track.scenery && !kind.planeTrack)) return []
  const stop = track.stops[t]
  const planeTrack = kind.planeTrack?.(track) ?? track
  if (!stop || (planeTrack.kind !== 'canvas' && !stop.stop.camera)) return []
  return kind.planes(track, t).filter((p) => p.index !== t)
}

/**
 * The move t is in: stops a and b and the eased progress u from a to b. On a jump view
 * (docs/spec/fly-through.md, 11.1) within the jump that is the whole jump, from its lower stop
 * to its higher one; elsewhere the two stops around t.
 */
export function span(track: Track, t: number): { a: number; b: number; u: number } {
  const jump = track.jump
  if (jump) {
    const a = Math.min(jump.from, jump.to)
    const b = Math.max(jump.from, jump.to)
    if (t >= a && t <= b && b > a) return { a, b, u: (t - a) / (b - a) }
  }
  const [a, b] = between(track, t)
  return { a, b, u: a === b ? 0 : Math.min(1, Math.max(0, t - a)) }
}

/** the stop indices around t: the one at or before it and the next (a and b of a move) */
export function between(track: Track, t: number): [number, number] {
  const last = Math.max(0, track.stops.length - 1)
  const a = Math.min(last, Math.max(0, Math.floor(t)))
  return [a, Math.min(last, a + 1)]
}
