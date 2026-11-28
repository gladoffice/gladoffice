// SPDX-License-Identifier: Apache-2.0
// The space fly-through kind's data: boards anywhere in a 3D world, a camera view per stop,
// objects posed per stop and an environment (docs/spec/fly-through.md, 9.1).
import type { LightField } from './types-lightfield'
import type { BoardShape } from './types-fly-through-layers'

export type Vec3 = [number, number, number]

/** where a board or an object stands: units (one a px of a 1080 px high frame), degrees */
export interface SpacePose {
  at: Vec3
  /** degrees, X then Y then Z; absent [0, 0, 0] */
  turn?: Vec3
  /** 0.01–100; absent 1 */
  scale?: number
}

/** the camera at rest at a stop */
export interface SpaceView {
  eye: Vec3
  target: Vec3
  /** vertical, 10–100; absent 42 */
  fov?: number
  /** degrees about the line of sight; absent: the board's up */
  roll?: number
}

/** a stop over the globe (the first Earth object) */
export interface SpaceGlobeStop {
  lat: number
  lon: number
  /** units above the surface; absent 0.6 × the radius */
  alt?: number
  /** the city's name as the ops and the panel show it */
  name?: string
}

/** the built-in bodies (9.5); an unknown one is kept and drawn as nothing */
export type SpaceBody =
  | 'sun'
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'moon'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | (string & {})

export interface SpaceObject {
  id: string
  /** a GLB data URL, or… */
  src?: string
  /** …a built-in body */
  body?: SpaceBody
  /** a GLB's, read with glbBounds */
  bounds?: { center: Vec3; radius: number }
  name?: string
  /** at the first stop */
  pose: SpacePose
  /** by stop id: its pose there and how it travels there; absent: the previous stop's */
  poses?: Record<string, SpacePose & { motion?: string }>
  /** degrees a second about its own y; absent 0 */
  spin?: number
  /** a body: draw its orbit about the fly-through's Sun; absent false */
  orbit?: boolean
}

export interface SpaceClouds {
  /** 'puffs' | 'particles'; an unknown one is kept and drawn as puffs */
  kind: string
  count?: number
  spread?: Vec3
  at?: Vec3
  color?: string
}

export interface SpaceEnvironment {
  /** the light field, drawn with the space camera */
  field?: LightField
  /** a road theme id instead of `field` */
  theme?: string
  /** 'day' | 'dusk' | 'night' | 'space'; absent: none; an unknown one is kept and drawn as none */
  sky?: string
  fog?: { color?: string; near: number; far: number } | null
  /** 0–1; absent 0 */
  stars?: number
  /** at most 8 */
  clouds?: SpaceClouds[]
  light?: { sun?: Vec3; intensity?: number }
}

/** the fields a `space` stop adds to a FlyThroughStop */
export interface SpaceStopFields {
  board?: SpacePose
  view?: SpaceView
  globe?: SpaceGlobeStop
  /** the board's card (docs/spec/fly-through.md, 9.1); absent: none, as before */
  shape?: BoardShape
}
