// SPDX-License-Identifier: Apache-2.0
// Where a pointer on the canvas falls on the photo (docs/spec/living-photo.md, 4.2 and
// 4.4): the masks, the horizon and the sun live in uncropped photo coordinates (0–1), while
// the pointer moves over a picture that is rotated, zoomed, cropped and flipped. Pure.
import type { ImageElement } from '../../../types'
import { flippedCropGeometry } from '../../../utils/crop'

/**
 * A client point in the picture's own box (px of the document, before rotation): `centre`
 * is the box's centre on screen (a rotated box turns about it), `rotation` the picture's
 * rotation on the page in degrees, `zoom` the canvas zoom.
 */
export function clientToBox(
  clientX: number,
  clientY: number,
  centre: { x: number; y: number },
  rotation: number,
  zoom: number,
  width: number,
  height: number,
): [number, number] {
  const r = (-rotation * Math.PI) / 180
  const dx = (clientX - centre.x) / zoom
  const dy = (clientY - centre.y) / zoom
  return [
    dx * Math.cos(r) - dy * Math.sin(r) + width / 2,
    dx * Math.sin(r) + dy * Math.cos(r) + height / 2,
  ]
}

type Framed = Pick<
  ImageElement,
  | 'width'
  | 'height'
  | 'naturalAspect'
  | 'cropX'
  | 'cropY'
  | 'cropScale'
  | 'stretch'
  | 'flipH'
  | 'flipV'
>

/**
 * A point of the box (px) as photo coordinates (0–1 of the uncropped photo): the photo lies
 * in the box as `flippedCropGeometry` places it and is mirrored about its own centre by the
 * flips.
 */
export function boxToPhoto(el: Framed, bx: number, by: number): [number, number] {
  const g = flippedCropGeometry(el as ImageElement)
  const u = (bx - g.left) / g.imgW
  const v = (by - g.top) / g.imgH
  return [el.flipH ? 1 - u : u, el.flipV ? 1 - v : v]
}

/** a photo point (0–1) as a point of the box (px): the inverse of `boxToPhoto` */
export function photoToBox(el: Framed, u: number, v: number): [number, number] {
  const g = flippedCropGeometry(el as ImageElement)
  return [g.left + (el.flipH ? 1 - u : u) * g.imgW, g.top + (el.flipV ? 1 - v : v) * g.imgH]
}

/** where the photo lies in the box (px): the tint canvas is placed and flipped as the photo */
export const photoRect = (el: Framed) => flippedCropGeometry(el as ImageElement)
