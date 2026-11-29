// SPDX-License-Identifier: Apache-2.0
// The fly-through: a scene behind a whole deck or website page, with a camera stop per
// slide or section (docs/spec/fly-through.md, 1).
import type { LightField } from './types-lightfield'
import type { CanvasFlyThroughFields } from './types-fly-through-canvas'
import type { FixedFlyThroughFields } from './types-fly-through-fixed'
import type { SpaceEnvironment, SpaceObject, SpaceStopFields } from './types-fly-through-space'
import type { FlyThroughBackLayer } from './types-fly-through-layers'

export type * from './types-fly-through-space'
export type * from './types-fly-through-layers'

export type FlyThroughKind = 'strip' | 'model' | 'road' | 'space' | 'canvas' | 'fixed'

/** how a model's pose travels to a stop (docs/spec/fly-through.md, 3.2) */
export type FlyThroughMotion = 'straight' | 'spin' | 'bounce' | 'burst'

/** a 3D object's pose at a stop: its bounding sphere on the frame and its turn */
export interface ModelPose {
  /** the sphere's centre on the frame, px */
  x: number
  y: number
  /** the sphere's diameter on the frame, px */
  size: number
  /** degrees, applied X then Y then Z about the sphere's centre */
  rx: number
  ry: number
  rz: number
}

/** everything about the move that arrives at a stop, and the stop's own pose */
export interface FlyThroughStop extends SpaceStopFields {
  /** world distance from the previous stop (strip: px, road: units); absent: the kind's default */
  gap?: number
  /** ms of the move arriving here, 300–6000; absent: the kind's default */
  duration?: number
  /** an easing id of the motion engine; absent: the kind's default */
  ease?: string
  /** model: how the pose travels here; absent: straight */
  motion?: FlyThroughMotion
  /** model: the object's pose here; absent: the previous stop's */
  pose?: ModelPose
  /** model: a PNG data URL of the object at this pose */
  poster?: string
  /** model: the pose key the poster was drawn for */
  posterOf?: string
  /** road: the billboard's sideways place, -1 … 1 of the road's half width; absent 0 */
  bend?: number
  /** road: the billboard's height above the course's start, units, -3000 … 3000; absent 0 */
  rise?: number
  /** a camera stop: a framing with no board of its own (docs/spec/fly-through.md, 11.2) */
  camera?: true
  /** zoom reveal: the stop's content fades in as the camera arrives (11.3) */
  reveal?: true
}

interface FlyThroughBase {
  kind: FlyThroughKind
  /** by stop id (a slide's page id, a section's element id) */
  stops?: Record<string, FlyThroughStop>
  /** absent: the document's motion seed */
  seed?: number
  /** the background layers, back to front, at most 12 (docs/spec/fly-through.md, 12) */
  layers?: FlyThroughBackLayer[]
  /** library asset id → its SVG: every asset the fly-through draws */
  assets?: Record<string, string>
}

export interface StripHero {
  /** an id in the fly-through's `assets` */
  asset: string
  /** px on the frame; absent: 22 % of the frame's height */
  height?: number
  /** humanoid-v1: bone matrices `[a, b, c, d, e, f]` by bone, per frame (`walk-0`…, `idle`) */
  frames?: Record<string, Record<string, number[]>>
}

export type StripRole = 'coin' | 'block' | 'hazard' | 'step' | 'gap' | 'prop'
export type StripLayer = 'far' | 'mid' | 'near' | 'front'

export interface StripItem {
  id: string
  /** the stop it belongs to */
  stop: string
  /** px from that stop's frame's left edge to the item's left edge */
  dx: number
  role: StripRole
  /** an id in the fly-through's `assets`; absent: the theme's piece for the role */
  asset?: string
  w?: number
  h?: number
  /** px above the ground line; absent 0 */
  y?: number
  /** props only; absent 'near' */
  layer?: StripLayer
}

export interface StripFlyThrough extends FlyThroughBase {
  kind: 'strip'
  /** a terrain theme id (`fly-through/strip/themes.ts`) */
  theme: string
  /** the ground line, a share of the frame's height from the top, 0.5–0.95; absent 0.84 */
  ground?: number
  /** page px per art pixel of pixel assets, a whole number 2–8; absent 4 */
  scale?: number
  /** absent: the theme's hero; null: none */
  hero?: StripHero | null
  /** at most 400 */
  items?: StripItem[]
  /** items of a role this version does not know, kept verbatim and written back after `items`;
   * not drawn (docs/spec/fly-through.md, 1) */
  unknownItems?: Record<string, unknown>[]
}

export interface ModelFlyThrough extends FlyThroughBase {
  kind: 'model'
  /** the GLB, `data:model/gltf-binary;base64,…` */
  src: string
  bounds: { center: [number, number, number]; radius: number }
  name?: string
}

export interface RoadFlyThrough extends FlyThroughBase {
  kind: 'road'
  /** a road theme id (`fly-through/road/themes.ts`) */
  theme: string
  /** replaces the theme's light field; its camera is the road's */
  field?: LightField
  /** the road's half width in units; absent: the frame's width */
  width?: number
  /** a landscape theme's first-person view (3.3, Landscapes); absent: none; null: none */
  foreground?: 'skis' | 'car' | null
  /**
   * TEMPORARY (coordinator, 2026-11-29; docs/spec/fly-through.md, 2.5): a website keeps its
   * sections in flow over the moving road instead of laying them out as its boards. Only
   * Brakefield Push House sets it, until a planned backdrop option replaces this field.
   */
  sectionsInFlow?: true
}

/** a 3D world of boards, objects and an environment (docs/spec/fly-through.md, 9) */
export interface SpaceFlyThrough extends FlyThroughBase {
  kind: 'space'
  /** at most 24 */
  objects?: SpaceObject[]
  environment?: SpaceEnvironment
  /** 'all' | 'ahead' | 'fade'; absent 'all'; an unknown one is kept and shows as 'all' */
  show?: string
  /** 0–30 degrees the camera turns towards its travel in flight; absent 0 */
  follow?: number
}

/** the canvas kind (docs/spec/fly-through.md, 10) */
export interface CanvasFlyThrough extends FlyThroughBase, CanvasFlyThroughFields {
  kind: 'canvas'
}
export type * from './types-fly-through-canvas'

/** the fixed camera kind (docs/spec/fly-through.md, 11) */
export interface FixedFlyThrough extends FlyThroughBase, FixedFlyThroughFields {
  kind: 'fixed'
}
export type * from './types-fly-through-fixed'

export type FlyThrough =
  | StripFlyThrough
  | ModelFlyThrough
  | RoadFlyThrough
  | SpaceFlyThrough
  | CanvasFlyThrough
  | FixedFlyThrough

/** what holds a fly-through: a deck's document, a website page (docs/spec/fly-through.md) */
export interface FlyThroughHolder {
  /** the fly-through: a deck's (decks only) or a website page's, its sections the stops */
  flyThrough?: FlyThrough
  /** a fly-through of a kind this version does not know: kept verbatim, written back as `fly-through`, not
   * drawn, no op edits it but removing (docs/spec/fly-through.md, 1); in memory only */
  unknownFlyThrough?: Record<string, unknown>
}
