// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures of the slides a road layer shows ahead in `edit` mode (docs/spec/slides-stage.md,
 * 3.3, Billboards). The kind cannot render slides, so the host hands it a callback: a stop's
 * index to a still picture of that slide (a data URL), or null. Tiny on purpose: a host
 * imports it without loading the kind.
 */
import type { StageLayer } from '../kind'

/** a stop's index to a picture of its slide (a PNG, JPEG or SVG data URL), or null */
export type RoadFaces = (index: number) => Promise<string | null>

const listeners = new WeakMap<StageLayer, (faces: RoadFaces | null) => void>()

/**
 * Give a road layer the pictures of the slides it draws ahead on the road in `edit` mode
 * (null: none). Call it again when the slides change: the layer asks for them anew. A layer
 * of another kind ignores it.
 */
export function setRoadFaces(layer: StageLayer, faces: RoadFaces | null): void {
  listeners.get(layer)?.(faces)
}

/** the road layer's own side: what it does when its faces are set */
export function onRoadFaces(layer: StageLayer, listen: (faces: RoadFaces | null) => void): void {
  listeners.set(layer, listen)
}
