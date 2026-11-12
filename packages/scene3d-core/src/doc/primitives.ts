// SPDX-License-Identifier: Apache-2.0
/**
 * Primitive shapes (docs/spec/scene3d.md, Operations): their parameters, defaults about
 * 1 m across, and their geometry resting on the ground plane (y = 0 at the node's origin).
 */
import {
  BoxGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three'
import type { PrimitiveShape } from './types'

/** each shape's parameters and their defaults, in metres (`segments`: 8 to 128) */
export const primitiveDefaults: Readonly<Record<PrimitiveShape, Readonly<Record<string, number>>>> =
  {
    box: { width: 1, height: 1, depth: 1 },
    sphere: { radius: 0.5, segments: 32 },
    cylinder: { radius: 0.5, height: 1, segments: 32 },
    cone: { radius: 0.5, height: 1, segments: 32 },
    torus: { radius: 0.4, tube: 0.1, segments: 32 },
    plane: { width: 1, depth: 1 },
    capsule: { radius: 0.3, height: 1, segments: 16 },
  }

export const SHAPES = Object.keys(primitiveDefaults) as PrimitiveShape[]
export const MIN_SEGMENTS = 8
export const MAX_SEGMENTS = 128

/** why `params` are not valid for `shape`, or null */
export function primitiveError(
  shape: PrimitiveShape,
  params: Record<string, number>,
): string | null {
  const defaults = primitiveDefaults[shape]
  for (const [key, value] of Object.entries(params)) {
    if (!(key in defaults))
      return `${shape} has no parameter "${key}" (it has ${Object.keys(defaults).join(', ')})`
    if (typeof value !== 'number' || !Number.isFinite(value)) return `${key} must be a number`
    if (key === 'segments') {
      if (!Number.isInteger(value) || value < MIN_SEGMENTS || value > MAX_SEGMENTS)
        return `segments must be a whole number from ${MIN_SEGMENTS} to ${MAX_SEGMENTS}`
    } else if (value <= 0) return `${key} must be more than 0`
  }
  if (shape === 'capsule' && (params.height ?? 1) < 2 * (params.radius ?? 0.3))
    return 'a capsule is at least twice its radius high'
  return null
}

/** the shape's geometry for complete `params` (the defaults filled in) */
export function primitiveGeometry(
  shape: PrimitiveShape,
  params: Record<string, number>,
): BufferGeometry {
  const p = { ...primitiveDefaults[shape], ...params } as Record<string, number>
  const s = p.segments!
  switch (shape) {
    case 'box':
      return new BoxGeometry(p.width, p.height, p.depth).translate(0, p.height! / 2, 0)
    case 'sphere':
      return new SphereGeometry(p.radius, s, Math.max(4, Math.round(s / 2))).translate(
        0,
        p.radius!,
        0,
      )
    case 'cylinder':
      return new CylinderGeometry(p.radius, p.radius, p.height, s).translate(0, p.height! / 2, 0)
    case 'cone':
      return new ConeGeometry(p.radius, p.height, s).translate(0, p.height! / 2, 0)
    case 'torus':
      return new TorusGeometry(p.radius, p.tube, Math.max(3, Math.round(s / 2)), s)
        .rotateX(-Math.PI / 2)
        .translate(0, p.tube!, 0)
    case 'plane':
      return new PlaneGeometry(p.width, p.depth).rotateX(-Math.PI / 2)
    case 'capsule':
      return new CapsuleGeometry(
        p.radius,
        p.height! - 2 * p.radius!,
        Math.max(2, Math.round(s / 4)),
        s,
      ).translate(0, p.height! / 2, 0)
  }
}
