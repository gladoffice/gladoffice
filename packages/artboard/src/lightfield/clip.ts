// SPDX-License-Identifier: Apache-2.0
// A light field in a video's export (docs/spec/video.md, 14, Video export): its frames drawn
// at the element's size in output pixels for the seconds on its clock, in the export's worker
// (an OffscreenCanvas) or on the page. The drawing is imported only when a page has one.
import type { LightField } from '../types-lightfield'
import type { AnyCanvas, Ctx2D } from './draw'
import type { FieldSamples } from './targets'

/** what the frame loop opens a light field with: the field and its output size (cloneable) */
export interface LightFieldClip {
  field: LightField
  width: number
  height: number
  /** its targets' points, sampled on the page where the fonts are (`sample.ts`) */
  samples?: FieldSamples
}

/** whether a field has dust with a target to sample before it draws */
export const needsSamples = (field: LightField): boolean =>
  field.layers.some((l) => l.kind === 'dust' && !!(l.from || l.to))

/** the element's field at `scale` output px per page px (at most 4096 a side) */
export function lightFieldClip(
  el: { field: LightField; width: number; height: number },
  scale: number,
): LightFieldClip {
  const w = Math.max(1, el.width * scale)
  const h = Math.max(1, el.height * scale)
  const down = Math.min(1, 4096 / Math.max(w, h))
  // a plain copy: it crosses to the worker, and the editor's document may be reactive
  const field = JSON.parse(JSON.stringify(el.field)) as LightField
  return { field, width: Math.round(w * down), height: Math.round(h * down) }
}

const makeCanvas = (width: number, height: number): AnyCanvas =>
  typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement('canvas'), { width, height })

/**
 * a light field's frames by the seconds on its clock: one canvas drawn again for each, its
 * canvases from `make` (run.ts: with filters where the browser has none)
 */
export function lightFieldReader(view: LightFieldClip, make = makeCanvas) {
  let canvas: AnyCanvas | null = null
  let ctx: Ctx2D | null = null
  return {
    async frame(seconds: number): Promise<AnyCanvas | null> {
      // a new task each frame: drawing is synchronous work, and an export of only light fields
      // would otherwise never let the page answer anything else (the CLI's progress checks)
      await new Promise((resolve) => setTimeout(resolve, 0))
      const { drawField } = await import('./draw')
      if (!canvas) {
        canvas = make(view.width, view.height)
        ctx = canvas.getContext('2d') as Ctx2D | null
      }
      if (!ctx) return null
      drawField(ctx, view.field, seconds * 1000, view.width, view.height, make, view.samples)
      return canvas
    },
    close() {
      canvas = null
      ctx = null
    },
  }
}
