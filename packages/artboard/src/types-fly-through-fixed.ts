// SPDX-License-Identifier: Apache-2.0
// The fixed camera fly-through: one scene of shared objects in a locked frame, each object with a
// state per stop (docs/spec/fly-through.md, 13.1). Units: one unit is one pixel of a 1080 px
// high frame.
import type { CanvasElement } from './types'

/** an object's state at a stop; absent fields: the element's own */
export interface FixedState {
  /** the box, units */
  x?: number
  y?: number
  width?: number
  height?: number
  /** degrees clockwise */
  rotation?: number
  /** 0–1 */
  opacity?: number
  /** a shape's fill colour (CSS) */
  fill?: string
  /** a text's colour (CSS) */
  color?: string
}

/** a scene object: an ordinary element and its states by stop */
export interface FixedObject {
  /** its look, and its state where no stop sets one */
  element: CanvasElement
  /** by stop id; a stop without one lies between the nearest stops that have one (13.2) */
  states?: Record<string, FixedState>
}

export interface FixedFlyThroughFields {
  kind: 'fixed'
  /** the scene's colour (CSS) behind the objects; absent: none */
  backdrop?: string
  /** at most 200, drawn in order (the first at the back) */
  objects?: FixedObject[]
}
