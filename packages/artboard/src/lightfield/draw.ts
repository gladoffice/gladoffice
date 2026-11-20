// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a light field (docs/spec/video.md, 14): its layers projected through the camera
 * and added together (`lighter`) on a see-through layer, then two levels of bloom (the
 * layer made smaller, blurred, added back), the flash, all on Canvas 2D. A pure function
 * of the field and the moment: the preview stage, the editor's picture and every export
 * call it, in a page or in the export's worker. Loaded on use only.
 */
import type { LightField } from '../types-lightfield'

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
/** makes a scratch canvas (the drawing keeps a few for the bloom) */
export type MakeCanvas = (width: number, height: number) => AnyCanvas

/**
 * Draws `field` as it is `ms` into its clock over the whole of `ctx`'s `width` × `height`
 * (cleared first; its background, when it has one, under the light).
 */
export function drawField(
  _ctx: Ctx2D,
  _field: LightField,
  _ms: number,
  _width: number,
  _height: number,
  _make?: MakeCanvas,
): void {
  // filled in by the lead (lightfield core); the API is fixed
}
