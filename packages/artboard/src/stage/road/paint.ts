// SPDX-License-Identifier: Apache-2.0
/**
 * One picture of the depth road (docs/spec/slides-stage.md, 3.3) on a 2D context: the
 * scenery's light field (`lightfield/draw.ts`, passed in so that it loads with `import()`),
 * the theme's sky under it, the slides ahead as billboards in `edit` mode, and the darker
 * band that keeps the slide's text readable. The layer and the still share it.
 */
import type { Ctx2D, MakeCanvas } from '../../lightfield/draw'
import type { LightField } from '../../types-lightfield'
import type { RoadStage } from '../../types-stage'
import type { Track } from '../track'
import { AHEAD, billboards, cameraAt, distanceFade, REST_DISTANCE, UNIT_HEIGHT } from './camera'
import { sceneField, sceneMs } from './scene'
import { roadTheme } from './themes'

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
}

/** the stops ahead of t whose billboards an edit-mode picture draws (light: the next only) */
export function facesAhead(track: Track, t: number, light: boolean): number[] {
  const from = Math.floor(Math.max(0, t)) + 1
  const out: number[] = []
  for (let i = from; i < track.stops.length && out.length < (light ? 1 : AHEAD); i++) out.push(i)
  return out
}

function drawSky(ctx: Ctx2D, stage: RoadStage, w: number, h: number) {
  const sky = roadTheme(stage.theme).sky
  if (!sky) return
  const g = ctx.createLinearGradient(0, 0, 0, h)
  for (const s of sky) g.addColorStop(s.at, s.color)
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
}

function drawBand(ctx: Ctx2D, stage: RoadStage, w: number, h: number) {
  const { color, alpha } = roadTheme(stage.theme).band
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

function drawFaces(
  ctx: Ctx2D,
  stage: RoadStage,
  track: Track,
  t: number,
  w: number,
  h: number,
  opts: RoadPaint,
) {
  const faces = opts.faces
  if (!faces?.size) return
  const cam = cameraAt(track, t, stage)
  const boards = billboards(track, stage)
  const pxu = h / UNIT_HEIGHT
  // farthest first, so nearer billboards lie over them
  for (const i of facesAhead(track, t, opts.light).reverse()) {
    const pic = faces.get(i)
    if (!pic) continue
    const ahead = track.stops[i]!.at - cam.travel
    const s = REST_DISTANCE / (ahead + REST_DISTANCE)
    const bw = w * s
    const bh = h * s
    const cx = w / 2 + (boards[i]!.x - cam.x) * s * pxu
    ctx.globalAlpha = 0.85 * distanceFade(ahead)
    ctx.drawImage(pic, cx - bw / 2, h / 2 - bh / 2, bw, bh)
  }
  ctx.globalAlpha = 1
}

/** paint the road at driver t over the whole `w` × `h` of `ctx` */
export function paintRoad(
  draw: DrawField,
  ctx: Ctx2D,
  stage: RoadStage,
  track: Track,
  t: number,
  w: number,
  h: number,
  opts: RoadPaint,
): void {
  const field = sceneField(stage, track, t, opts.light)
  draw(ctx, field, sceneMs(t), w, h, opts.make)
  ctx.save()
  if (!field.background) drawSky(ctx, stage, w, h)
  drawFaces(ctx, stage, track, t, w, h, opts)
  drawBand(ctx, stage, w, h)
  ctx.restore()
}
