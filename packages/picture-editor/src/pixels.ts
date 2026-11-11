// SPDX-License-Identifier: Apache-2.0
// RGBA buffers and compositing (docs/spec/picture-editor.md, Document). Plain data, so
// every tool is tested without a browser.
import type { Pixels } from '@gladoffice/cutout/colour'

export type { Pixels }

export function blank(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

export function clone(p: Pixels): Pixels {
  return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) }
}

export interface Layer {
  id: number
  name: string
  visible: boolean
  /** 0–1 */
  opacity: number
  pixels: Pixels
}

/**
 * Draws `src` over `dst` (both premultiplied-free RGBA of the same size) with `opacity`,
 * the source-over rule, inside the box [x0, y0, x1, y1) (the whole picture by default).
 */
export function over(
  dst: Pixels,
  src: Pixels,
  opacity = 1,
  box: [number, number, number, number] = [0, 0, dst.width, dst.height],
): void {
  const d = dst.data
  const s = src.data
  const w = dst.width
  for (let y = box[1]; y < box[3]; y++)
    for (let x = box[0]; x < box[2]; x++) {
      const i = (y * w + x) * 4
      const sa = (s[i + 3]! / 255) * opacity
      if (sa <= 0) continue
      const da = d[i + 3]! / 255
      const oa = sa + da * (1 - sa)
      for (let c = 0; c < 3; c++)
        d[i + c] = (s[i + c]! * sa + d[i + c]! * da * (1 - sa)) / oa
      d[i + 3] = oa * 255
    }
}

/** the visible layers flattened, bottom first */
export function flatten(
  layers: readonly Layer[],
  width: number,
  height: number,
  box?: [number, number, number, number],
): Pixels {
  const out = blank(width, height)
  for (const layer of layers) if (layer.visible) over(out, layer.pixels, layer.opacity, box)
  return out
}

/** whether any pixel is not fully opaque */
export function hasTransparency(p: Pixels): boolean {
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]! < 255) return true
  return false
}

/** `src` scaled (bilinear) to fit in `width` × `height`, centred on a transparent picture */
export function fitInto(src: Pixels, width: number, height: number): Pixels {
  const k = Math.min(1, width / src.width, height / src.height)
  const w = Math.max(1, Math.round(src.width * k))
  const h = Math.max(1, Math.round(src.height * k))
  const out = blank(width, height)
  const ox = Math.floor((width - w) / 2)
  const oy = Math.floor((height - h) / 2)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = sample(src, ((x + 0.5) / w) * src.width - 0.5, ((y + 0.5) / h) * src.height - 0.5)
      const i = ((y + oy) * width + x + ox) * 4
      out.data.set(px, i)
    }
  return out
}

const tmp = new Float64Array(4)
/** bilinear sample at (x, y) in pixel-centre coordinates; transparent outside */
export function sample(p: Pixels, x: number, y: number): Float64Array {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  let r = 0
  let g = 0
  let b = 0
  let alpha = 0
  let wsum = 0
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      const xx = x0 + i
      const yy = y0 + j
      const w = (i ? fx : 1 - fx) * (j ? fy : 1 - fy)
      if (w === 0) continue
      wsum += w
      if (xx < 0 || yy < 0 || xx >= p.width || yy >= p.height) continue
      const k = (yy * p.width + xx) * 4
      const a = p.data[k + 3]! * w
      r += p.data[k]! * a
      g += p.data[k + 1]! * a
      b += p.data[k + 2]! * a
      alpha += a
    }
  if (alpha > 0) {
    r /= alpha
    g /= alpha
    b /= alpha
  }
  tmp[0] = r
  tmp[1] = g
  tmp[2] = b
  tmp[3] = wsum > 0 ? alpha / wsum : 0
  return tmp
}

/** the visible layers flattened inside `box` only, as a picture the size of the box */
export function flattenBox(
  layers: readonly Layer[],
  width: number,
  box: [number, number, number, number],
): Pixels {
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const out = blank(w, h)
  for (const layer of layers) {
    if (!layer.visible) continue
    const part: Pixels = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
    for (let y = 0; y < h; y++)
      part.data.set(layer.pixels.data.subarray(((y0 + y) * width + x0) * 4, ((y0 + y) * width + x1) * 4), y * w * 4)
    over(out, part, layer.opacity)
  }
  return out
}
