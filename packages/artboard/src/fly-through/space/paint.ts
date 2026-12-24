// SPDX-License-Identifier: Apache-2.0
/**
 * The space's 2D picture (docs/spec/fly-through.md, 9.4): its environment's light field
 * (a road theme's, or its own `field`) seen by the space camera at t, the theme's sky under
 * it and its band over it. The WebGL parts (sky dome, stars, clouds, objects) are another
 * layer. The layer and the still share it.
 */
import type { Ctx2D, MakeCanvas } from '../../lightfield/draw'
import type { LightField } from '../../types-lightfield'
import type { SpaceFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { drawBand, drawSky } from '../road/paint'
import { paintLandscape } from '../road/landscape'
import { roadThemes } from '../theme-registry'
import { sceneMs, themeField } from '../road/scene'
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
export const hasField = (flyThrough: SpaceFlyThrough) =>
  !!(flyThrough.environment?.field || flyThrough.environment?.theme)

/** the light field the space draws at t, or null without one */
function spaceField(
  flyThrough: SpaceFlyThrough,
  track: Track,
  t: number,
  light = false,
): LightField | null {
  const env = flyThrough.environment
  if (!env || !hasField(flyThrough)) return null
  const { camera, travel } = spaceShot(track, t, flyThrough)
  const [x, y, z] = camera.eye
  const [tx, ty, tz] = camera.target
  return themeField(
    { theme: env.theme ?? '', field: env.field, seed: flyThrough.seed },
    { x, y, z, yaw: 0, travel },
    { x, y, z, tx, ty, tz, fov: camera.fov, ...(camera.roll ? { roll: camera.roll } : {}) },
    light,
  )
}

/** paint the space's light field at t over the whole `w` × `h` of `ctx` */
export function paintSpace(
  draw: DrawField,
  ctx: Ctx2D,
  flyThrough: SpaceFlyThrough,
  track: Track,
  t: number,
  w: number,
  h: number,
  opts: { light: boolean; make?: MakeCanvas; noSky?: boolean },
): void {
  const own = spaceField(flyThrough, track, t, opts.light)
  if (!own) return
  // under a backdrop layer the field keeps no sky or background of its own (12.3)
  const field = opts.noSky ? { ...own, background: undefined } : own
  draw(ctx, field, sceneMs(t), w, h, opts.make)
  const theme = flyThrough.environment?.theme
  if (!theme) return
  ctx.save()
  const landscape = roadThemes.of(theme).landscape
  if (landscape) {
    // the road's landscape seen from the space camera's place and heading (3.3, Landscapes)
    const { camera, travel } = spaceShot(track, t, flyThrough)
    const [dx, , dz] = camera.target.map((v, k) => v - camera.eye[k]!)
    paintLandscape(
      ctx,
      landscape,
      {
        x: camera.eye[0],
        y: camera.eye[1],
        z: camera.eye[2],
        yaw: (Math.atan2(dx!, -dz!) * 180) / Math.PI || 0,
        travel,
      },
      w,
      h,
      { half: 960, ms: sceneMs(t), seed: flyThrough.seed ?? 1, light: opts.light },
    )
  } else if (!field.background && !opts.noSky) drawSky(ctx, { theme }, w, h)
  drawBand(ctx, { theme }, w, h)
  ctx.restore()
}
