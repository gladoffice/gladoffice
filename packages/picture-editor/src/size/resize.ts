// SPDX-License-Identifier: Apache-2.0
// Image size (docs/spec/picture-editor.md, Full picture editor → Formats): a picture resized
// with high-quality smoothing, in halving steps while it shrinks below half, so no pixel is
// skipped. The canvas does it where there is one (`imageSmoothingQuality = 'high'`); our own
// bilinear sampling elsewhere (tests, a worker without OffscreenCanvas).
import type { PictureDoc } from '../doc'
import { blank, sample, type Pixels } from '../pixels'

/** one resampling step: the canvas's high-quality smoothing, else bilinear */
function scale(src: Pixels, width: number, height: number): Pixels {
  if (typeof OffscreenCanvas !== 'undefined') {
    const from = new OffscreenCanvas(src.width, src.height)
    from.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(src.data), src.width, src.height), 0, 0)
    const to = new OffscreenCanvas(width, height)
    const c = to.getContext('2d', { willReadFrequently: true })!
    c.imageSmoothingEnabled = true
    c.imageSmoothingQuality = 'high'
    c.drawImage(from, 0, 0, width, height)
    return { width, height, data: c.getImageData(0, 0, width, height).data }
  }
  const out = blank(width, height)
  const kx = src.width / width
  const ky = src.height / height
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.max(0, (y + 0.5) * ky - 0.5))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(src.width - 1, Math.max(0, (x + 0.5) * kx - 0.5))
      out.data.set(sample(src, sx, sy), (y * width + x) * 4)
    }
  }
  return out
}

/** `p` resized to `width` × `height` (a copy when the size stays) */
export function resizePixels(p: Pixels, width: number, height: number): Pixels {
  let current = p
  // halve each side while it is still at least twice the size wanted
  for (;;) {
    const w = current.width >= width * 2 ? Math.ceil(current.width / 2) : current.width
    const h = current.height >= height * 2 ? Math.ceil(current.height / 2) : current.height
    if (w === current.width && h === current.height) break
    current = scale(current, w, h)
  }
  if (current.width === width && current.height === height)
    return current === p ? { width, height, data: new Uint8ClampedArray(p.data) } : current
  return scale(current, width, height)
}

/** every layer and mask of `doc` resized to `width` × `height`, as one undo step */
export function imageSize(doc: PictureDoc, width: number, height: number): void {
  if (width === doc.width && height === doc.height) return
  doc.resize(width, height, (p) => resizePixels(p, width, height), 'imageSize')
}
