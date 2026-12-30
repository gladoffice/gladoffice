// SPDX-License-Identifier: Apache-2.0
// A picture larger than the editor's largest side, scaled down as it opens (docs/spec/
// image-editor.md, Formats; the app and the CLI). Loaded only with the formats that need it
// (TIFF, TGA, layered files) and the CLI, so the resampler stays out of the editor's first open.
import { fitScale, MAX_AREA, MAX_SIDE } from '../doc'
import type { Pixels } from '../pixels'
import type { TextSource } from '../text/commit'
import { resizePixels } from './resize'
import { scaleSource } from './scale-sources'

/** `p` scaled down to the editor's limits */
export function fitToEditor(p: Pixels): Pixels {
  const k = fitScale(p.width, p.height)
  if (k === 1) return p
  // to exactly the rounded size: no transparent margin when rounding changes the aspect
  return resizePixels(
    p,
    Math.max(1, Math.round(p.width * k)),
    Math.max(1, Math.round(p.height * k)),
  )
}

/** the pixels all layers of a file may hold together: 2 GB */
const ALL_LAYERS = 500_000_000

/**
 * the scale of a layered file: every layer and mask takes the whole canvas in memory, so the
 * area of one is less in a file of many, but never under what every engine opens
 */
export function layersScale(
  width: number,
  height: number,
  layers: readonly { pixels: Pixels; mask?: unknown }[],
  { side, area } = { side: MAX_SIDE, area: MAX_AREA },
): number {
  const held = layers.reduce((n, l) => n + (l.pixels.width ? 1 : 0) + (l.mask ? 1 : 0), 0)
  return fitScale(width, height, {
    side,
    area: Math.min(area, Math.max(4096 * 4096, ALL_LAYERS / Math.max(held, 1))),
  })
}

/**
 * a layered file's layers (masks and texts) scaled down together to the editor's limits, and
 * its new size; the layers are changed in place, so each one's full pixels are free before the
 * next is scaled
 */
export function fitLayersToEditor<
  L extends { pixels: Pixels; mask?: { pixels: Pixels }; text?: TextSource },
>(
  width: number,
  height: number,
  layers: readonly L[],
): { width: number; height: number; layers: L[] } {
  const k = layersScale(width, height, layers)
  // rounded down, so the picture written at this size opens whole the next time
  const side = (n: number) => Math.max(1, Math.floor(n * k + 1e-6))
  const [w, h] = [side(width), side(height)]
  const fit = (p: Pixels) => (k < 1 && p.width ? resizePixels(p, w, h) : p)
  return {
    width: w,
    height: h,
    layers: layers.map((l) => {
      const fitted = Object.assign(l, {
        pixels: fit(l.pixels),
        ...(l.mask
          ? {
              mask: {
                ...l.mask,
                pixels: fit(l.mask.pixels),
                ...(k < 1 ? { outside: undefined } : {}),
              },
            }
          : {}),
        ...(k < 1 && l.text ? { text: scaleSource(l.text, w / width) } : {}),
      })
      // a shape's geometry is not scaled with it: a scaled-down shape layer opens as pixels
      if (k < 1) delete (fitted as { shape?: unknown }).shape
      // nor are its pixels outside the canvas (Pixels outside the canvas)
      if (k < 1) delete (fitted as { outside?: unknown }).outside
      return fitted
    }),
  }
}
