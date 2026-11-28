// SPDX-License-Identifier: Apache-2.0
// One mapping between a background layer's depth and a canvas decoration's lift
// (docs/spec/fly-through.md, 12.2): a decoration lifted by `lift` units under the canvas's
// perspective (twice the frame's height, 2160 units) moves as a layer of `depthOfLift(lift)`.
import type { FlyThroughBackLayer } from '../../types-fly-through'

/** the canvas's perspective distance in plane units (2 × the 1080-unit frame height) */
export const LIFT_PERSPECTIVE = 2160
/** the depth slider's range in the panel; the file allows up to 2 */
export const MAX_PANEL_DEPTH = 1.5

/** the depth a decoration lifted by `lift` units moves at (1 on the plane) */
export const depthOfLift = (lift: number) =>
  LIFT_PERSPECTIVE / (LIFT_PERSPECTIVE - Math.min(lift, LIFT_PERSPECTIVE - 1))

/** the lift that moves at depth `d` (negative below the plane) */
export const liftOfDepth = (d: number) => LIFT_PERSPECTIVE * (1 - 1 / Math.max(d, 1e-3))

/** a layer's depth, 0–2, absent 0 */
export const layerDepth = (layer: FlyThroughBackLayer) => Math.min(2, Math.max(0, layer.depth ?? 0))

/** in front of the content: deeper than 1 */
export const inFront = (layer: FlyThroughBackLayer) => layerDepth(layer) > 1
