// SPDX-License-Identifier: Apache-2.0
// The fly-through in a video export, its pure part (docs/spec/fly-through.md, 5 and
// 2.7): a deck's or a video's fly-through and track, the move each page enters with, the driver at
// any moment, and the frames between two slides (the fly-through at `t = moveT(...)` under the
// slides laid out by the kind's planes). Nothing here draws or loads a kind: fly-through.ts does,
// on the page or in the worker.
import { slidesOf } from '../../fly-through/slides'
import type { ArtboardDocument } from '../../types'
import type { FlyThrough } from '../../types-fly-through'
import { docHoldsFlyThrough, flyThroughOf, flyThroughStops } from '../../fly-through/edit'
import { flyThroughTrack, type Track } from '../../fly-through/track'
import { moveDuration, moveT } from '../../fly-through/driver'
import type { PlaneShot } from '../../fly-through/kind'
import { revealAt, revealing } from '../../fly-through/reveal'
import type { Mat, PageDraw } from './scene'

/** a deck's or a video's fly-through as the video plays it: the fly-through and its track over the frame */
export interface VideoFlyThrough {
  flyThrough: FlyThrough
  track: Track
  /** zoom reveal: by stop index, the ids of the elements that reveal (fly-through.md, 11.3) */
  reveal?: Record<number, string[]>
}

/** the move a planned page enters with (stop indexes), in place of its transition */
export interface FlyThroughMove {
  from: number
  to: number
  /** ms of the page's time the move takes */
  duration: number
  /** ms the move lasts on the world's track, before fitting it to the page or its transition */
  full: number
}

/** what a fly-through frame draws under its slides: each page's fill, then the fly-through at `t` */
export interface FlyThroughUnder {
  t: number
  fills: { page: number; alpha: number }[]
  /** in a move, its way (1 on, -1 back): the fly-through is drawn moving (a strip's hero walks) */
  moving?: -1 | 1
}

/** the deck's or video's fly-through over its frame; undefined for any other document or without one */
export function videoFlyThrough(doc: ArtboardDocument): VideoFlyThrough | undefined {
  if (!docHoldsFlyThrough(doc)) return undefined
  const flyThrough = flyThroughOf(doc)
  const stops = flyThroughStops(doc)
  if (!flyThrough || !stops.length) return undefined
  const track = flyThroughTrack(flyThrough, stops, { width: doc.width, height: doc.height })
  // zoom reveal (fly-through.md, 11.3): each revealing stop's elements that do not stay
  const reveal: Record<number, string[]> = {}
  for (const s of track.stops)
    if (s.stop.reveal) {
      const page = doc.pages.find((p) => p.id === s.id)
      const ids = revealing(page?.elements ?? []).map((el) => el.id)
      if (ids.length) reveal[s.index] = ids
    }
  return { flyThrough, track, ...(Object.keys(reveal).length ? { reveal } : {}) }
}

/**
 * A moving page's draw with its revealing elements' layers at zoom reveal's share for its stop
 * at t (11.3); `chains` the layers' element chains
 */
function revealed(
  vs: VideoFlyThrough,
  draw: PageDraw,
  stop: number | undefined,
  t: number,
  chains?: (page: number) => readonly string[][],
): PageDraw {
  const ids = stop === undefined ? undefined : vs.reveal?.[stop]
  if (!ids || !chains) return draw
  const r = revealAt(vs.track, t, stop!)
  if (r >= 1) return draw
  const of = chains(draw.page)
  return {
    ...draw,
    ops: draw.ops.map((op) =>
      of[op.layer]?.some((id) => ids.includes(id)) ? { ...op, alpha: op.alpha * r } : op,
    ),
  }
}

/** the stop index of a page, or -1 when it is none */
export const stopOf = (vs: VideoFlyThrough, pageId: string) =>
  vs.track.stops.findIndex((s) => s.id === pageId)

/** the move from stop `from` to `to` over a page lasting `page` ms; undefined when none */
export function flyThroughMove(
  vs: VideoFlyThrough,
  from: number,
  to: number,
  page: number,
  transition?: number,
): FlyThroughMove | undefined {
  if (from < 0 || to < 0 || from === to) return undefined
  const full = moveDuration(vs.track, from, to)
  return full > 0 ? { from, to, duration: Math.min(transition ?? full, page), full } : undefined
}

const RAD = Math.PI / 180

/** a CSS angle in radians */
const angle = (v: string) => (v.trim().endsWith('rad') ? parseFloat(v) : parseFloat(v) * RAD)

type Point = [number, number, number]

/** one CSS transform function applied to a point */
function apply(name: string, args: string[], [x, y, z]: Point): Point {
  const n = args.map((a) => parseFloat(a) || 0)
  switch (name) {
    case 'translateX':
      return [x + n[0]!, y, z]
    case 'translateY':
      return [x, y + n[0]!, z]
    case 'translateZ':
      return [x, y, z + n[0]!]
    case 'translate':
    case 'translate3d':
      return [x + n[0]!, y + (n[1] ?? 0), z + (n[2] ?? 0)]
    case 'scale':
      return [x * n[0]!, y * (n[1] ?? n[0]!), z]
    case 'rotate':
    case 'rotateZ': {
      const a = angle(args[0]!)
      return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]
    }
    case 'rotateY': {
      const a = angle(args[0]!)
      return [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)]
    }
    case 'rotateX': {
      const a = angle(args[0]!)
      return [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]
    }
    // a space's planes (column-major, affine: their perspective is a function of its own)
    case 'matrix3d':
      return [
        n[0]! * x + n[4]! * y + n[8]! * z + n[12]!,
        n[1]! * x + n[5]! * y + n[9]! * z + n[13]!,
        n[2]! * x + n[6]! * y + n[10]! * z + n[14]!,
      ]
    default:
      return [x, y, z]
  }
}

/**
 * A plane's CSS transform (origin its centre) under a frame's `perspective` (origin the
 * frame's centre) as the 2D matrix of the page it moves: exact without a turn, a turned
 * plane drawn flat through its corners (as the video draws other 3-D turns)
 */
export function planeMatrix(transform: string, w: number, h: number, perspective?: number): Mat {
  const fns = [...transform.matchAll(/([a-zA-Z0-9]+)\(([^)]*)\)/g)].map(
    (m) => [m[1]!, m[2]!.split(',')] as const,
  )
  const cx = w / 2
  const cy = h / 2
  // a plane may carry its own perspective first (a canvas's lean, fly-through.md 10.3)
  if (fns[0]?.[0] === 'perspective') perspective = parseFloat(fns.shift()![1][0]!) || perspective
  const at = (px: number, py: number): [number, number] => {
    // CSS applies the last function first, about the transform origin
    let p: Point = [px - cx, py - cy, 0]
    for (let i = fns.length - 1; i >= 0; i--) p = apply(fns[i]![0], [...fns[i]![1]], p)
    const k = perspective ? perspective / Math.max(1e-3, perspective - p[2]) : 1
    return [cx + p[0] * k, cy + p[1] * k]
  }
  const [x0, y0] = at(0, 0)
  const [x1, y1] = at(w, 0)
  const [x2, y2] = at(0, h)
  return [(x1 - x0) / w, (y1 - y0) / w, (x2 - x0) / h, (y2 - y0) / h, x0, y0]
}

/** the perspective a kind lays its planes out in (FlyThroughPlanes: a road's fov 42°) */
export const perspectiveOf = (vs: VideoFlyThrough) =>
  vs.flyThrough.kind === 'road' && slidesOf(vs.flyThrough) === 'scene'
    ? vs.track.height / (2 * Math.tan(21 * RAD))
    : undefined

/** the moment `videoAt` gives, as far as the fly-through needs it */
interface FlyThroughMoment {
  current: number
  local: number
  previous?: { index: number; local: number }
  move?: FlyThroughMove & { local: number }
}

/**
 * The driver at a moment of the video (fly-through.md, 2.7): the shown page's stop at rest;
 * in the move it enters with, `moveT` at the share `u` of the move played. Reduced motion: a
 * cut, the arriving stop from the move's start. `u` is 1 at rest.
 */
export function flyThroughDrive(
  vs: VideoFlyThrough,
  stops: readonly (number | undefined)[],
  at: FlyThroughMoment,
  reduced = false,
): { t: number; u: number } {
  if (!at.move || !at.previous || reduced) return { t: stops[at.current] ?? 0, u: 1 }
  const { from, to, duration, full, local } = at.move
  const u = duration > 0 ? Math.min(1, local / duration) : 1
  return { t: moveT(vs.track, from, to, u * full), u }
}

/**
 * A fly-through frame: at rest the page over its stop's fly-through; in a move the fly-through at the move's
 * t over both pages' fills (the arriving one fading in), the pages of the move laid out by
 * the kind's planes, nearer in front. The first draw carries what goes under the slides.
 */
export function flyThroughScene(
  vs: VideoFlyThrough,
  stops: readonly (number | undefined)[],
  at: FlyThroughMoment,
  sample: (i: number, local: number) => PageDraw,
  planes: (t: number) => PlaneShot[],
  /** each planned page's layers' element chains, for zoom reveal (11.3) */
  chains?: (page: number) => readonly string[][],
): PageDraw[] {
  const current = sample(at.current, at.local)
  const { t, u } = flyThroughDrive(vs, stops, at)
  const onPlane = (draw: PageDraw, plane: PlaneShot): PageDraw => ({
    ...draw,
    plane: {
      matrix: planeMatrix(plane.transform, vs.track.width, vs.track.height),
      opacity: Math.min(1, Math.max(0, plane.opacity)),
    },
  })
  if (!at.move || !at.previous) {
    const plane =
      slidesOf(vs.flyThrough) === 'canvas'
        ? planes(t).find((p) => p.index === stops[at.current])
        : undefined
    const draw = plane ? onPlane(current, plane) : current
    draw.under = { t, fills: [{ page: at.current, alpha: 1 }] }
    return [draw]
  }
  const { from, to } = at.move
  const prev = at.previous
  const pages = new Map<number, () => PageDraw>([
    [from, () => sample(prev.index, prev.local)],
    [to, () => current],
  ])
  const out = planes(t)
    .filter((p) => pages.has(p.index))
    .sort((a, b) => a.z - b.z)
    .map((p) => onPlane(revealed(vs, pages.get(p.index)!(), p.index, t, chains), p))
  // no page of the move in view: the fly-through alone
  if (!out.length)
    out.push({ page: at.current, ops: [], plane: { matrix: [1, 0, 0, 1, 0, 0], opacity: 0 } })
  out[0]!.under = {
    t,
    fills: [
      { page: prev.index, alpha: 1 },
      { page: at.current, alpha: u },
    ],
    moving: to > from ? 1 : -1,
  }
  return out
}
