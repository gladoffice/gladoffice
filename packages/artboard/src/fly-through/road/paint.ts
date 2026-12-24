// SPDX-License-Identifier: Apache-2.0
/**
 * One picture of the depth road (docs/spec/fly-through.md, 3.3) on a 2D context: the
 * scenery's light field (`lightfield/draw.ts`, passed in so that it loads with `import()`),
 * the theme's sky under it, the slides ahead as billboards in `edit` mode, and the darker
 * band that keeps the slide's text readable. The layer and the still share it.
 */
import type { Ctx2D, MakeCanvas } from '../../lightfield/draw'
import type { LightField } from '../../types-lightfield'
import type { RoadFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { AHEAD, billboards, distanceFade, REST_DISTANCE, UNIT_HEIGHT, unitPx } from './camera'
import { paintLandscape } from './landscape'
import { cameraAt } from './space'
import { sceneField, sceneMs } from './scene'
import { roadThemes } from '../theme-registry'

const roadTheme = (id: string | undefined) => roadThemes.of(id)

type DrawField = (
  ctx: Ctx2D,
  field: LightField,
  ms: number,
  width: number,
  height: number,
  make?: MakeCanvas,
) => void

/** a picture the canvas can draw (an image, a bitmap, a canvas) with its size */
export type FacePicture = CanvasImageSource & { width: number; height: number }

export interface RoadPaint {
  /** a third of the light, no bloom, no billboard past the next one (2.6) */
  light: boolean
  /** the slides ahead by stop index (edit mode): drawn as billboards on the road */
  faces?: ReadonlyMap<number, FacePicture>
  make?: MakeCanvas
  /** a backdrop layer is the sky: no sky or field background of the road's own (12.3) */
  noSky?: boolean
}

/** the stops ahead of t whose billboards an edit-mode picture draws (light: the next only) */
export function facesAhead(track: Track, t: number, light: boolean): number[] {
  if (track.scenery) return []
  const from = Math.floor(Math.max(0, t)) + 1
  const out: number[] = []
  for (let i = from; i < track.stops.length && out.length < (light ? 1 : AHEAD); i++) out.push(i)
  return out
}

/** the theme's sky under the field (destination-over) */
export function drawSky(
  ctx: Ctx2D,
  flyThrough: Pick<RoadFlyThrough, 'theme'>,
  w: number,
  h: number,
) {
  const sky = roadTheme(flyThrough.theme).sky
  if (!sky) return
  const g = ctx.createLinearGradient(0, 0, 0, h)
  for (const s of sky) g.addColorStop(s.at, s.color)
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
}

/** the theme's darker band that keeps the slide's text readable */
export function drawBand(
  ctx: Ctx2D,
  flyThrough: Pick<RoadFlyThrough, 'theme'>,
  w: number,
  h: number,
) {
  const { color, alpha } = roadTheme(flyThrough.theme).band
  if (alpha <= 0) return
  const hex = color.replace('#', '')
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')
  const at = (a: number) => `rgba(${rgb},${(a * alpha).toFixed(3)})`
  // the darkest over where titles and body text sit, softer to the top and bottom edges
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, at(0.3))
  g.addColorStop(0.16, at(1))
  g.addColorStop(0.64, at(1))
  g.addColorStop(0.86, at(0.35))
  g.addColorStop(1, at(0.15))
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
}

/**
 * The road's surface, units below the camera: a grid tunnel's or grid floor's bottom (its
 * `y` less half its height); else the frame's bottom at rest, where the slide stands
 */
export function roadFloor(flyThrough: RoadFlyThrough): number {
  const landscape = roadTheme(flyThrough.theme).landscape
  if (landscape) return landscape.groundY ?? -UNIT_HEIGHT / 2
  const layers = flyThrough.field?.layers ?? roadTheme(flyThrough.theme).field.layers
  for (const l of layers)
    if (l.kind === 'strands' && l.form === 'grid') return (l.y ?? 0) - Math.abs(l.radius ?? 0)
  return -UNIT_HEIGHT / 2
}

/** where an edit-mode billboard is drawn on the frame, px, and its light */
export interface FaceRect {
  index: number
  x: number
  y: number
  w: number
  h: number
  alpha: number
}

/**
 * The billboards ahead of t in edit mode, farthest first (the nearer drawn over it): each a
 * frame-sized board seen in perspective from the camera, its bottom edge on the road's
 * surface at its z, at its bend across the road, scaled by its distance
 */
export function faceRects(
  flyThrough: RoadFlyThrough,
  track: Track,
  t: number,
  w: number,
  h: number,
  light: boolean,
): FaceRect[] {
  const cam = cameraAt(track, t, flyThrough)
  const boards = billboards(track, flyThrough)
  const pxu = h / UNIT_HEIGHT
  const floor = roadFloor(flyThrough)
  return facesAhead(track, t, light)
    .reverse()
    .map((index) => {
      const ahead = track.stops[index]!.at - cam.travel
      const s = REST_DISTANCE / (ahead + REST_DISTANCE)
      const bw = w * s
      const bh = h * s
      const bottom = h / 2 - floor * s * pxu
      const cx = w / 2 + (boards[index]!.x - cam.x) * s * pxu
      return {
        index,
        x: cx - bw / 2,
        y: bottom - bh,
        w: bw,
        h: bh,
        alpha: 0.85 * distanceFade(ahead),
      }
    })
}

function drawFaces(
  ctx: Ctx2D,
  flyThrough: RoadFlyThrough,
  track: Track,
  t: number,
  w: number,
  h: number,
  opts: RoadPaint,
) {
  const faces = opts.faces
  if (!faces?.size) return
  for (const r of faceRects(flyThrough, track, t, w, h, opts.light)) {
    const pic = faces.get(r.index)
    if (!pic) continue
    ctx.globalAlpha = r.alpha
    ctx.drawImage(pic, r.x, r.y, r.w, r.h)
  }
  ctx.globalAlpha = 1
}

/**
 * The course's middle at a place along the road: where the camera is when it passes that
 * place (its x and its height, the camera standing D before the billboard it rests at), so
 * the course runs under the camera and follows its smooth path through the bends and the
 * rises; before the first stop the first's, past the last the last's
 */
function courseOf(
  track: Track,
  flyThrough: RoadFlyThrough,
): (z: number) => { x: number; y: number } {
  const ats = track.stops.map((s) => s.at)
  return (z) => {
    const travel = REST_DISTANCE - z
    let t = 0
    if (ats.length > 1) {
      let j = 0
      while (j < ats.length - 2 && ats[j + 1]! <= travel) j++
      const span = ats[j + 1]! - ats[j]! || 1
      t = Math.max(0, Math.min(ats.length - 1, j + (travel - ats[j]!) / span))
    }
    const cam = cameraAt(track, t, flyThrough)
    return { x: cam.x, y: cam.y ?? 0 }
  }
}

/** paint the road at driver t over the whole `w` × `h` of `ctx` */
export function paintRoad(
  draw: DrawField,
  ctx: Ctx2D,
  flyThrough: RoadFlyThrough,
  track: Track,
  t: number,
  w: number,
  h: number,
  opts: RoadPaint,
): void {
  const own = sceneField(flyThrough, track, t, opts.light)
  // under a backdrop layer the field keeps no sky or background of its own (12.3)
  const field = opts.noSky ? { ...own, background: undefined } : own
  draw(ctx, field, sceneMs(t), w, h, opts.make)
  ctx.save()
  const theme = roadTheme(flyThrough.theme)
  if (theme.landscape)
    paintLandscape(ctx, theme.landscape, cameraAt(track, t, flyThrough), w, h, {
      // the course is a slide wide unless the landscape says, along the camera's path
      half: track.width / unitPx(track) / 2,
      course: courseOf(track, flyThrough),
      boards: billboards(track, flyThrough).map((b, i) => ({
        x: b.x,
        y: track.stops[i]!.stop.rise ?? 0,
        z: b.z,
      })),
      t,
      scenery: track.scenery,
      foreground: flyThrough.foreground,
      ms: sceneMs(t),
      seed: flyThrough.seed ?? theme.field.seed ?? 1,
      light: opts.light,
      // under sky layers the landscape keeps no sky of its own (12.3)
      noSky: opts.noSky,
    })
  else if (!field.background && !opts.noSky) drawSky(ctx, flyThrough, w, h)
  drawFaces(ctx, flyThrough, track, t, w, h, opts)
  drawBand(ctx, flyThrough, w, h)
  ctx.restore()
}
