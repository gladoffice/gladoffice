// SPDX-License-Identifier: Apache-2.0
/**
 * The space's 2D picture (docs/spec/slides-stage.md, 9.4): its environment's light field
 * (a road theme's, or its own `field`) seen by the space camera at t, the theme's sky under
 * it and its band over it. The WebGL parts (sky dome, stars, clouds, objects) are another
 * layer. The layer and the still share it.
 */
import type { Ctx2D, MakeCanvas } from '../../lightfield/draw'
import type { LightField } from '../../types-lightfield'
import type { SpaceStage } from '../../types-stage'
import type { Track } from '../track'
import { drawBand, drawSky } from '../road/paint'
import { sceneMs, themeField } from '../road/scene'
import { pathLengths } from './path'
import { spaceShot } from './planes'

type DrawField = (
  ctx: Ctx2D,
  field: LightField,
  ms: number,
  width: number,
  height: number,
  make?: MakeCanvas,
) => void

/** whether the space draws a light field */
export const hasField = (stage: SpaceStage) =>
  !!(stage.environment?.field || stage.environment?.theme)

/** the path's length travelled at t */
function travelAt(lengths: number[], t: number): number {
  const last = lengths.length - 1
  if (last < 0) return 0
  const c = Math.min(last, Math.max(0, t))
  const i = Math.floor(c)
  const a = lengths[i]!
  return a + ((lengths[Math.min(i + 1, last)]! - a) * (c - i) || 0)
}

/** the light field the space draws at t, or null without one */
export function spaceField(
  stage: SpaceStage,
  track: Track,
  t: number,
  light = false,
): LightField | null {
  const env = stage.environment
  if (!env || !hasField(stage)) return null
  const { stops, camera } = spaceShot(track, t, stage)
  const [x, y, z] = camera.eye
  const [tx, ty, tz] = camera.target
  return themeField(
    { theme: env.theme ?? '', field: env.field, seed: stage.seed },
    { x, z, yaw: 0, travel: travelAt(pathLengths(stops), t) },
    { x, y, z, tx, ty, tz, fov: camera.fov, ...(camera.roll ? { roll: camera.roll } : {}) },
    light,
  )
}

/** paint the space's light field at t over the whole `w` × `h` of `ctx` */
export function paintSpace(
  draw: DrawField,
  ctx: Ctx2D,
  stage: SpaceStage,
  track: Track,
  t: number,
  w: number,
  h: number,
  opts: { light: boolean; make?: MakeCanvas },
): void {
  const field = spaceField(stage, track, t, opts.light)
  if (!field) return
  draw(ctx, field, sceneMs(t), w, h, opts.make)
  const theme = stage.environment?.theme
  if (!theme) return
  ctx.save()
  if (!field.background) drawSky(ctx, { theme }, w, h)
  drawBand(ctx, { theme }, w, h)
  ctx.restore()
}
