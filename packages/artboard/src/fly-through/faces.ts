// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures of the slides a fly-through layer draws in its world in `edit` mode (a road's
 * billboards ahead, a space's or a canvas's other boards; docs/spec/fly-through.md, 3.3 and
 * 9.3). A kind cannot render slides, so the host hands it a callback: a stop's index to a
 * still picture of that slide (a data URL), or null. Tiny on purpose: a host imports it
 * without loading the kind.
 */
import type { FlyThroughLayer } from './kind'

/** a stop's index to a picture of its slide (a PNG, JPEG or SVG data URL), or null */
export type FlyThroughFaces = (index: number) => Promise<string | null>

const listeners = new WeakMap<FlyThroughLayer, (faces: FlyThroughFaces | null) => void>()

/**
 * Give a layer the pictures of the slides it draws in `edit` mode (null: none). Call it
 * again when the slides change: the layer asks for them anew. A layer that draws no slides
 * ignores it.
 */
export function setFlyThroughFaces(layer: FlyThroughLayer, faces: FlyThroughFaces | null): void {
  listeners.get(layer)?.(faces)
}

/** the layer's own side: what it does when its faces are set */
export function onFlyThroughFaces(
  layer: FlyThroughLayer,
  listen: (faces: FlyThroughFaces | null) => void,
): void {
  listeners.set(layer, listen)
}
