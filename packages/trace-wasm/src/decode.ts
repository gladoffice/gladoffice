// SPDX-License-Identifier: Apache-2.0
import type { Rgba } from './types'

type Size = { width: number; height: number }

function fit(size: Size, longEdge: number): Size {
  const k = Math.min(1, longEdge / Math.max(size.width, size.height))
  return {
    width: Math.max(1, Math.round(size.width * k)),
    height: Math.max(1, Math.round(size.height * k)),
  }
}

/**
 * The picture's pixels, its long edge at most `longEdge`. With its size known, the browser is
 * asked for the bitmap at the traced size, which spares the full-size bitmap (a 20000 × 15000
 * scan is 1.2 GB of RGBA in the renderer the editor shares); Chromium also decodes a JPEG
 * scaled down.
 */
export async function decodePicture(
  blob: Blob,
  longEdge: number,
  size?: Size,
): Promise<{ rgba: Rgba; source: Size }> {
  // the long side only: the browser keeps the bitmap's own aspect, which is right even where
  // it applies the EXIF rotation differently from the `<img>` that measured `size`
  const resize =
    size && Math.max(size.width, size.height) > longEdge
      ? size.width >= size.height
        ? { resizeWidth: longEdge }
        : { resizeHeight: longEdge }
      : {}
  const bitmap = await createImageBitmap(blob, { ...resize, resizeQuality: 'high' })
  const source = size ?? { width: bitmap.width, height: bitmap.height }
  const { width, height } = fit(bitmap, longEdge)
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const { data } = context.getImageData(0, 0, width, height)
  return { rgba: { width, height, data }, source }
}
