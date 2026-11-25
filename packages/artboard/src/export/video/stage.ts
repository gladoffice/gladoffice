// SPDX-License-Identifier: Apache-2.0
// The continuous stage in a video export (docs/spec/slides-stage.md, 5): each slide's time
// shows its stop at rest; the move between two slides is drawn frame by frame, the stage's
// picture at `t = moveT(...)` under the slides laid out by the kind's `planes(track, t)`,
// each slide's own fill under the stage. The plan and the scene are pure; the stage's
// pictures are drawn on the page (the kinds' stills), the planes wherever the frames run.
import type { ArtboardDocument } from '../../types'
import type { Stage } from '../../types-stage'
import { resolveKind } from '../html/kind'
import { stageOf, stageStops } from '../../stage/edit'
import { stageTrack, type Track } from '../../stage/track'
import { moveDuration, moveT } from '../../stage/driver'
import { loadStageKind } from '../../stage/load'
import type { PlaneShot } from '../../stage/kind'
import type { Mat, PageDraw } from './scene'
import type { Picture } from './draw'

/** a deck's stage as the video plays it: the stage and its track over the page's frame */
export interface VideoStage {
  stage: Stage
  track: Track
}

/** the move a planned page enters with (stop indexes), in place of its transition */
export interface StageMove {
  from: number
  to: number
  /** ms of the page's time the move takes */
  duration: number
  /** ms the move lasts in a show (`moveDuration`); a page shorter than it plays it faster */
  full: number
}

/** what a stage frame draws under its slides: each page's fill, then the stage at `t` */
export interface StageUnder {
  t: number
  fills: { page: number; alpha: number }[]
}

/** the deck's stage over its frame; undefined for any other document or without one */
export function videoStage(doc: ArtboardDocument): VideoStage | undefined {
  if (resolveKind(doc) !== 'deck') return undefined
  const stage = stageOf(doc)
  const stops = stageStops(doc)
  if (!stage || !stops.length) return undefined
  return { stage, track: stageTrack(stage, stops, { width: doc.width, height: doc.height }) }
}

/** the stop index of a page, or -1 when it is none */
export const stopOf = (vs: VideoStage, pageId: string) =>
  vs.track.stops.findIndex((s) => s.id === pageId)

/** the move from stop `from` to `to` over a page lasting `page` ms; undefined when none */
export function stageMove(
  vs: VideoStage,
  from: number,
  to: number,
  page: number,
): StageMove | undefined {
  if (from < 0 || to < 0 || from === to) return undefined
  const full = moveDuration(vs.track, from, to)
  return full > 0 ? { from, to, duration: Math.min(full, page), full } : undefined
}

/** the kind's planes, loaded once (in the worker or on the page) */
export async function stagePlanes(vs: VideoStage): Promise<(t: number) => PlaneShot[]> {
  const kind = await loadStageKind(vs.stage.kind)
  // a road reads its half width from the stage its track was last given
  if (vs.stage.kind === 'road')
    (await import('../../stage/road/camera')).rememberStage(vs.track, vs.stage)
  return (t) => kind.planes(vs.track, t)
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

/** the perspective a kind lays its planes out in (StagePlanes: a road's fov 42°) */
const perspectiveOf = (vs: VideoStage) =>
  vs.stage.kind === 'road' ? vs.track.height / (2 * Math.tan(21 * RAD)) : undefined

/** the moment `videoAt` gives, as far as the stage needs it */
interface StageMoment {
  current: number
  local: number
  previous?: { index: number; local: number }
  move?: StageMove & { local: number }
}

/**
 * A stage frame: at rest the page over its stop's stage; in a move the stage at the move's
 * t over both pages' fills (the arriving one fading in), the pages of the move laid out by
 * the kind's planes, nearer in front. The first draw carries what goes under the slides.
 */
export function stageScene(
  vs: VideoStage,
  stops: readonly (number | undefined)[],
  at: StageMoment,
  sample: (i: number, local: number) => PageDraw,
  planes: (t: number) => PlaneShot[],
): PageDraw[] {
  const current = sample(at.current, at.local)
  if (!at.move || !at.previous) {
    current.under = { t: stops[at.current] ?? 0, fills: [{ page: at.current, alpha: 1 }] }
    return [current]
  }
  const { from, to, duration, full, local } = at.move
  const u = duration > 0 ? Math.min(1, local / duration) : 1
  const t = moveT(vs.track, from, to, u * full)
  const prev = at.previous
  const pages = new Map<number, () => PageDraw>([
    [from, () => sample(prev.index, prev.local)],
    [to, () => current],
  ])
  const persp = perspectiveOf(vs)
  const out = planes(t)
    .filter((p) => pages.has(p.index))
    .sort((a, b) => a.z - b.z)
    .map((p) => ({
      ...pages.get(p.index)!(),
      plane: {
        matrix: planeMatrix(p.transform, vs.track.width, vs.track.height, persp),
        opacity: Math.min(1, Math.max(0, p.opacity)),
      },
    }))
  // no page of the move in view: the stage alone
  if (!out.length)
    out.push({ page: at.current, ops: [], plane: { matrix: [1, 0, 0, 1, 0, 0], opacity: 0 } })
  out[0]!.under = {
    t,
    fills: [
      { page: prev.index, alpha: 1 },
      { page: at.current, alpha: u },
    ],
  }
  return out
}

/**
 * The stage at `t` as a picture of the page's frame (page px) at `scale` output px per page
 * px: the kind's still, drawn on the page (a still may need the DOM or WebGL)
 */
export async function stagePicture(vs: VideoStage, t: number, scale: number): Promise<Picture> {
  const { width, height } = vs.track
  const kind = await loadStageKind(vs.stage.kind)
  const url = await kind.still(vs.stage, vs.track, t, { width, height })
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { image: await createImageBitmap(canvas), rect: { x: 0, y: 0, w: width, h: height } }
}
