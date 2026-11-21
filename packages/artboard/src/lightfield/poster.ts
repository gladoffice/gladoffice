// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's picture (docs/spec/video.md, 14, Picture): its `still` moment drawn at the
 * element's size (at most 2048 px a side), the key it was drawn for, and the drawing on a
 * canvas of the page. Light: the drawing (`./draw`) loads with `import()` on first use.
 */
import { canonicalJson } from '@gladoffice/platform/canonical-json'
import { fnv1a } from '../animation/random'
import type { LightFieldElement } from '../types'
import type { LightField } from '../types-lightfield'

/** the most pixels a side of a light field's picture */
export const MAX_SIDE = 2048

type Sized = Pick<LightFieldElement, 'field' | 'width' | 'height'>

const keyOf = (json: string, el: Sized) =>
  `${fnv1a(json).toString(36)}.${json.length.toString(36)}.${Math.round(el.width)}x${Math.round(el.height)}`

/**
 * what a poster is drawn from: a short key of the field (whatever its keys' order, so a
 * file read back keeps its poster) and the element's rounded size
 */
export const posterKey = (el: Sized): string => keyOf(canonicalJson(el.field), el)

/** the poster is missing, or drawn from another field or size */
export const isPosterStale = (el: LightFieldElement): boolean =>
  !el.poster || el.posterOf !== posterKey(el)

/** the pixel size of a picture of a `width` × `height` box at `scale`, at most MAX_SIDE a side */
export function pictureSize(
  box: { width: number; height: number },
  scale = 1,
): { width: number; height: number } {
  const w = Math.max(1, box.width * scale)
  const h = Math.max(1, box.height * scale)
  const k = Math.min(1, MAX_SIDE / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

/** Draws `field`'s still moment over the whole of `canvas`, sized `width` × `height`; false without a 2D context. */
export async function drawStill(
  canvas: HTMLCanvasElement,
  field: LightField,
  width: number,
  height: number,
): Promise<boolean> {
  const [{ drawField }, { sampleField }] = await Promise.all([import('./draw'), import('./sample')])
  // its targets sampled first (fonts loaded, pictures decoded): `{}` without any
  const samples = await sampleField(field)
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  drawField(ctx, field, field.still ?? 0, width, height, undefined, samples)
  return true
}

/** draws a field's still moment `width` × `height` as a PNG data URL (tests inject one) */
export type PaintPoster = (field: LightField, width: number, height: number) => Promise<string>

const paintOnCanvas: PaintPoster = async (field, width, height) => {
  const canvas = document.createElement('canvas')
  if (!(await drawStill(canvas, field, width, height))) throw new Error('No 2D canvas.')
  return canvas.toDataURL('image/png')
}

/** The poster of `el` as it is now: its PNG data URL and the key it was drawn for. */
export async function renderPoster(
  el: Sized,
  paint: PaintPoster = paintOnCanvas,
): Promise<{ poster: string; posterOf: string }> {
  // a copy: the field may change while the drawing loads
  const json = canonicalJson(el.field)
  const { width, height } = pictureSize(el)
  return {
    poster: await paint(JSON.parse(json) as LightField, width, height),
    posterOf: keyOf(json, el),
  }
}
