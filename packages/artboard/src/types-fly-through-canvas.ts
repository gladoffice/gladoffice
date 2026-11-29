// SPDX-License-Identifier: Apache-2.0
// The canvas fly-through: boards anywhere on one plane, decorations between them
// (docs/spec/fly-through.md, 10.1). Plane units: one unit is one pixel of a 1080 px high frame.
import type { CanvasElement } from './types'
import type { BoardShape } from './types-fly-through-layers'

/** where a stop's board lies on the plane */
export interface CanvasBoard {
  /** the board's centre, plane units */
  x: number
  y: number
  /** degrees clockwise, -180 … 180; absent 0 */
  rotation?: number
  /** of the frame's size, 0.05–20; absent 1 */
  scale?: number
  /** this board's card colour (CSS); absent: the fly-through's `card.fill` */
  fill?: string
  /** this board's card, over the fly-through's `card` (10.1, Board shapes); absent: rounded */
  shape?: BoardShape
}

/** an ordinary element lying on the plane, optionally raised */
export interface CanvasDecoration {
  /** its x, y, width, height and rotation in plane units */
  element: CanvasElement
  /** units above the plane, 0–1000; absent 0 */
  lift?: number
}

/** the boards' cards; absent fields: white, radius 24 units, a soft shadow */
export interface CanvasCard {
  fill?: string
  radius?: number
  shadow?: boolean
}

export interface CanvasFlyThroughFields {
  kind: 'canvas'
  /** by stop id; absent: below the previous board (10.2) */
  boards?: Record<string, CanvasBoard>
  /** at most 200, drawn in order (a higher lift in front) */
  decorations?: CanvasDecoration[]
  /** the plane's colour (CSS); absent '#eeeae3' */
  plane?: string
  /** null: no cards (the slides float on the plane) */
  card?: CanvasCard | null
  /** absent or null: flat; tilt: the most the plane leans in flight, 0–20°, absent 10 */
  depth?: { tilt?: number } | null
  /** with depth: the plane keeps leaning by `tilt` at rest too (templates, AI); absent false */
  tiltAtRest?: boolean
}

/** The canvas fields a foreground can use over another kind (section 14). */
export type CanvasForegroundFields = Partial<
  Pick<CanvasFlyThroughFields, 'boards' | 'decorations' | 'card' | 'depth' | 'tiltAtRest'>
>
