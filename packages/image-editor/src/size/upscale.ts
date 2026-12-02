// SPDX-License-Identifier: Apache-2.0
// AI Upscale & Enhance (docs/spec/image-editor.md, AI Upscale & Enhance): the model's result put
// into the picture, shared by the Image menu, the Crop flyout and the AI's `upscale` op. With
// 2× or 4× the canvas grows: every other pixel layer and mask is resized as Image size resizes
// it and the active layer becomes the result, its alpha resized from its own; one step through
// `doc.resize`. Keep size: the active layer takes the result's colours and keeps its alpha.
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import type { Layer, Pixels } from '../pixels'
import { resizePixels } from './resize'

export type UpscaleScale = 1 | 2 | 4

/**
 * `layer` (a pixel layer of `doc`) replaced by `result`, the model's output at `scale`, as one
 * step named `label` (a late string, "AI Upscale" or "AI Enhance", in the user's language)
 */
export function applyUpscale(
  doc: PictureDoc,
  layer: Layer,
  scale: UpscaleScale,
  result: Pixels,
  label: string,
): void {
  const width = doc.width * scale
  const height = doc.height * scale
  if (result.width !== width || result.height !== height)
    throw new Error(`the upscaled layer must be ${width} × ${height}`)
  if (scale === 1) {
    doc.edit(
      label as Key,
      (p) => {
        for (let i = 0; i < p.data.length; i += 4) p.data.set(result.data.subarray(i, i + 3), i)
      },
      layer,
    )
    return
  }
  doc.resize(
    width,
    height,
    (p) => {
      const resized = resizePixels(p, width, height)
      if (p !== layer.pixels) return resized
      const data = new Uint8ClampedArray(result.data)
      for (let i = 3; i < data.length; i += 4) data[i] = resized.data[i]!
      return { width, height, data }
    },
    label as Key,
  )
}
