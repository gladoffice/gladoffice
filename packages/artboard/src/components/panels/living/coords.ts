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

const WAYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
/**
 * Where an arrow key puts a handle that stands at (x, y) of the box, in photo coordinates: that
 * way on the screen, however the picture is turned, by the share `by` of the frame. It stays in
 * the frame, or the handle would go, and the focus with it. Null for another key, and for one
 * that goes along the `horizon` rather than across it.
 */
export function arrowToPhoto(
  el: Framed,
  [x, y]: [number, number],
  key: string,
  by: number,
  rotation: number,
  horizon = false,
): [number, number] | null {
  const way = WAYS[key]
  if (!way) return null
  const [dx, dy] = clientToBox(...way, { x: 0, y: 0 }, rotation, 1, 0, 0)
  if (horizon && Math.abs(dx) > Math.abs(dy)) return null
  const within = (n: number, size: number) => Math.min(size, Math.max(0, n))
  return boxToPhoto(
    el,
    within(x + dx * by * el.width, el.width),
    within(y + dy * by * el.height, el.height),
  )
}

/** a point of the box as a screen reader hears it: how far across and down what is shown, in % */
export const spokenAt = (el: Framed, [x, y]: [number, number]): [number, number] => {
  const percent = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100)
  return [percent(x / el.width), percent(y / el.height)]
}

/** where the photo lies in the box (px): the tint canvas is placed and flipped as the photo */
export const photoRect = (el: Framed) => flippedCropGeometry(el as ImageElement)
