// SPDX-License-Identifier: Apache-2.0
/**
 * What a road landscape's painters share (docs/spec/slides-stage.md, 3.3, Landscapes): the
 * view (the canvas, the road's camera, the course along the camera's path), the projection of
 * a world point onto the frame, colour mixing and filled world quads. Pure.
 */
import type { Ctx2D } from '../../lightfield/draw'
import type { RoadCamera } from './camera'

const RAD = Math.PI / 180

export interface View {
  ctx: Ctx2D
  w: number
  h: number
  /** the focal length in px: px a unit at a depth of one unit */
  f: number
  cam: RoadCamera
  /** the canvas's px of a 1080 px frame */
  k: number
  light: boolean
  /** the course's middle at a place along it (z): its x and the height of its surface */
  course: (z: number) => { x: number; y: number }
  /** the ground below the course's surface (units, negative) */
  groundY: number
  /** a colour far things fade into */
  haze: string
  /** Floodlight colour of a night landscape; absent in daylight. */
  glow?: string
}

const hex = (c: string) => {
  const v = c.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16))
}

/** a colour between `a` and `b` (both `#rrggbb`) */
export const mix = (a: string, b: string, p: number) => {
  const [x, y] = [hex(a), hex(b)]
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * p)).join(',')})`
}

/** a world point on the frame: px, and its depth (units); null behind the camera */
export function project(v: View, x: number, y: number, z: number): [number, number, number] | null {
  const yaw = v.cam.yaw * RAD
  const dx = x - v.cam.x
  const dz = z - v.cam.z
  const depth = dx * Math.sin(yaw) - dz * Math.cos(yaw)
  if (depth < 20) return null
  const side = dx * Math.cos(yaw) + dz * Math.sin(yaw)
  return [v.w / 2 + (side * v.f) / depth, v.h / 2 - ((y - (v.cam.y ?? 0)) * v.f) / depth, depth]
}

/** fills the world polygon `points` ([x, y, z] each); false when a corner is behind the camera */
export function quad(v: View, points: [number, number, number][], fill: string): boolean {
  const on = points.map(([x, y, z]) => project(v, x, y, z))
  if (on.some((p) => !p)) return false
  v.ctx.fillStyle = fill
  v.ctx.beginPath()
  on.forEach((p, i) => (i ? v.ctx.lineTo(p![0], p![1]) : v.ctx.moveTo(p![0], p![1])))
  v.ctx.closePath()
  v.ctx.fill()
  return true
}

/** the ground's height at a place along the course */
export const groundAt = (v: View, z: number) => v.course(z).y + v.groundY
