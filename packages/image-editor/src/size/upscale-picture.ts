// SPDX-License-Identifier: Apache-2.0
// Smart Upscale & Enhance on another editor's picture (docs/spec/image-editor.md, Smart Upscale
// & Enhance): the image editor's dialog and model on the decoded picture, without the editor.
import { fitsLimits, jobTexts, upscale } from '@gladoffice/cutout/upscale'
import { openUpscale } from '@gladoffice/cutout/upscale-dialog'
import { decode, encode } from '../codec'
import { MAX_AREA, MAX_SIDE } from '../doc'
import type { UpscalePictureOptions, UpscaledPicture } from '../index'
import { hasTransparency } from '../pixels'

export async function upscalePicture({
  src,
  lang,
  signal,
  target,
  scale,
  onProgress,
}: UpscalePictureOptions): Promise<UpscaledPicture | null> {
  const { pixels, type, scaled } = await decode(src)
  // opened smaller than it is: even Keep size would lose pixels
  if (scaled) return { failed: (await jobTexts(lang())).tooLarge(MAX_SIDE) }
  if (scale && !fitsLimits(pixels.width, pixels.height, scale, MAX_SIDE, MAX_AREA))
    return {
      failed: `${pixels.width} × ${pixels.height} px at ${scale}× is above the largest picture, ${MAX_SIDE} px a side`,
    }
  const chosen = scale
    ? { scale, estimateMs: 0 }
    : await openUpscale({
        pixels,
        lang,
        maxSide: MAX_SIDE,
        maxArea: MAX_AREA,
        ...(signal ? { signal } : {}),
        ...(target ? { target } : {}),
      })
  if (!chosen) return null
  const texts = await jobTexts(lang())
  const started = performance.now()
  onProgress?.(texts.progress(0, 0))
  try {
    const result = await upscale(pixels, chosen.scale, {
      onTiles: (done, tiles) => {
        const elapsed = performance.now() - started
        const left = done ? (elapsed / done) * (tiles - done) : chosen.estimateMs - elapsed
        onProgress?.(texts.progress(done, tiles, Math.max(0, left)))
      },
      ...(signal ? { signal } : {}),
    })
    const jpeg = type === 'image/jpeg' && !hasTransparency(result)
    return { blob: await encode(result, jpeg ? 'image/jpeg' : 'image/png') }
  } catch (error) {
    if (signal?.aborted) return null
    return { failed: texts.failed(error) }
  }
}
