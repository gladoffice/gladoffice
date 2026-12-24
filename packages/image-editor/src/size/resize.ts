// SPDX-License-Identifier: Apache-2.0
// Image size (docs/spec/image-editor.md, Full image editor → Formats): a picture resized
// with high-quality smoothing, in halving steps while it shrinks below half, so no pixel is
// skipped. The canvas does it where there is one (`imageSmoothingQuality = 'high'`); our own
// bilinear sampling elsewhere (tests, a worker without OffscreenCanvas).
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { blank, sample, type Layer, type Pixels } from '../pixels'
import { keptBox, splitWhole, wholeBox, wholeLayer, type Fill, type Outside } from '../outside'
import { scaleShape, scaleSource } from './scale-sources'
import { resizeNearest } from '../pixel/stroke'

/** one resampling step: the canvas's high-quality smoothing, else bilinear */
function scale(src: Pixels, width: number, height: number): Pixels {
  if (typeof OffscreenCanvas !== 'undefined') {
    const from = new OffscreenCanvas(src.width, src.height)
    from
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(src.data), src.width, src.height), 0, 0)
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

/** Image size's Resampling (docs/spec/image-editor.md, Pixel art): smoothed, or nearest neighbour */
export type Resample = 'smooth' | 'nearest'

/** `p` resized to `width` × `height` (a copy when the size stays) */
export function resizePixels(
  p: Pixels,
  width: number,
  height: number,
  resample: Resample = 'smooth',
): Pixels {
  if (resample === 'nearest') return resizeNearest(p, width, height)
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

/**
 * `doc.resize` by the same factor on both sides (Image size with its proportions kept, Smart
 * Upscale), in one step named `label`: every text and shape layer keeps its source, scaled with
 * the picture, so its next edit draws it at the new size (a shape is not rasterized). A
 * resize that changes the proportions, a crop or a turn: `doc.resize` alone.
 */
export function resizeUniform(
  doc: PictureDoc,
  width: number,
  height: number,
  pixels: Parameters<PictureDoc['resize']>[2],
  label: Key,
  k = width / doc.width,
): void {
  if (!doc.mayWrite()) return
  const sources = doc.layers.flatMap((layer) =>
    layer.text || layer.shape ? [{ layer, text: layer.text, shape: layer.shape }] : [],
  )
  const last = doc.history.last
  doc.resize(width, height, pixels, label)
  if (!sources.length) return
  const scaled = sources.map(({ layer, text, shape }) => ({
    layer,
    text: text && scaleSource(text, k),
    shape: shape && scaleShape(shape, k),
  }))
  const put = (list: typeof scaled) => {
    for (const { layer, text, shape } of list) {
      if (text) layer.text = text
      if (shape) layer.shape = shape
      else delete layer.shape
    }
  }
  put(scaled)
  // back to the resize's own state: the texts as they were, the shapes rasterized
  const sourcesStep = {
    label,
    bytes: 0,
    undo: () => put(sources.map(({ layer, text }) => ({ layer, text, shape: undefined }))),
    redo: () => put(scaled),
  }
  const resized = doc.history.last
  // in a group (Smart Upscale, an AI batch) the group makes the steps one; else the resize's step
  // takes the sources' change
  if (!resized || resized === last) doc.record(sourcesStep)
  else
    doc.history.replaceLast({
      ...resized,
      undo: () => {
        sourcesStep.undo()
        resized.undo()
      },
      redo: () => {
        resized.redo()
        sourcesStep.redo()
      },
    })
}

/**
 * a layer's pixels outside the canvas scaled with it by `kx`, `ky` onto the new `width` ×
 * `height` canvas, by the same resampler; only the part a layer keeps (`keptBox`) is resampled
 */
function scaledOutside(
  layer: Layer,
  width: number,
  height: number,
  kx: number,
  ky: number,
  fill: Fill,
  resample: Resample,
): Outside | undefined {
  const [bx0, by0, bx1, by1] = wholeBox(layer)
  const kept = keptBox(
    [Math.round(bx0 * kx), Math.round(by0 * ky), Math.round(bx1 * kx), Math.round(by1 * ky)],
    width,
    height,
  )
  const x0 = Math.max(bx0, Math.floor(kept[0] / kx))
  const y0 = Math.max(by0, Math.floor(kept[1] / ky))
  const x1 = Math.min(bx1, Math.ceil(kept[2] / kx))
  const y1 = Math.min(by1, Math.ceil(kept[3] / ky))
  // the box holds the canvas too, so the edge is resampled with its neighbours on both sides;
  // its ends are rounded as the canvas's are, so the result lines up with the canvas part
  const whole = wholeLayer(layer, fill, [x0, y0, x1, y1])
  const [nx0, ny0] = [Math.round(x0 * kx), Math.round(y0 * ky)]
  const pixels = resizePixels(
    whole.pixels,
    Math.max(1, Math.round(x1 * kx) - nx0),
    Math.max(1, Math.round(y1 * ky) - ny0),
    resample,
  )
  return splitWhole({ x: nx0, y: ny0, pixels }, width, height, fill).outside
}

/** every layer and mask of `doc` scaled to `width` × `height`, the pixels outside the canvas with them (Image size, Smart Upscale) */
export function scaling(
  doc: PictureDoc,
  width: number,
  height: number,
  resample: Resample = 'smooth',
): (p: Pixels, layer: Layer) => Pixels | { pixels: Pixels; outside: Outside } {
  const masks = new Set(doc.layers.flatMap((l) => (l.mask ? [l.mask] : [])))
  const [kx, ky] = [width / doc.width, height / doc.height]
  return (p, layer) => {
    const pixels = resizePixels(p, width, height, resample)
    if (!layer.outside) return pixels
    const fill = masks.has(layer) ? 255 : 0
    const outside = scaledOutside(layer, width, height, kx, ky, fill, resample)
    return outside ? { pixels, outside } : pixels
  }
}

/** a factor as a fraction, `by` / `of` (Keep proportions: the side typed over the picture's) */
export type Ratio = readonly [by: number, of: number]
/** side `n` scaled by `ratio`, rounded: the one expression the dialog, the AI and the check use */
export const ofRatio = (n: number, [by, of]: Ratio): number => Math.round((n * by) / of)

/**
 * every layer and mask of `doc` resized to `width` × `height`, as one undo step; with the
 * proportions kept, text and shape layers keep their sources, scaled by `ratio`: the factor of
 * the side the person gave (Keep proportions: the side typed, the other one rounded from it;
 * by default the width). Uniform only when `ratio` gives both sides (`ofRatio`) and neither is
 * capped (a side clamped at the largest one, or a percent that disagrees with the sides given,
 * is a resize that changes the proportions).
 */
export function imageSize(
  doc: PictureDoc,
  width: number,
  height: number,
  ratio: Ratio = [width, doc.width],
  resample: Resample = doc.pixelArt ? 'nearest' : 'smooth',
): void {
  if (width === doc.width && height === doc.height) return
  const resize = scaling(doc, width, height, resample)
  if (ofRatio(doc.width, ratio) === width && ofRatio(doc.height, ratio) === height)
    resizeUniform(doc, width, height, resize, 'imageSize', ratio[0] / ratio[1])
  else doc.resize(width, height, resize, 'imageSize')
}
