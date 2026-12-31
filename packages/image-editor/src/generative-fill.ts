// SPDX-License-Identifier: Apache-2.0
// Generative fill (docs/spec/generated-pictures.md): the user's own provider draws what the
// selection shall hold, and it goes on a layer of its own. Loaded on first use.
import './late/words'
import { askPicture } from '@gladoffice/ai-web/picture-dialog'
import { openAiSize } from '@gladoffice/ai-web/pictures'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { decode } from './codec'
import { encodeAs } from './convert'
import type { PictureDoc } from './doc'
import type { EditorState } from './editor/state.svelte'
import { blank, type Pixels } from './pixels'
import { bounds } from './selection'
import { resizePixels } from './size/resize'
import type { Box } from './transform'

/**
 * What the provider sees: the selection's box and half its longer side round it, at least 128
 * px. Not the on-device fill's box, which is squared for its model: this one leaves the device.
 */
export function fillRegion(mask: Uint8Array, width: number, height: number): Box | null {
  const box = bounds(mask, width, height)
  if (!box) return null
  const [x0, y0, x1, y1] = box
  const margin = Math.max(128, Math.ceil(Math.max(x1 - x0, y1 - y0) / 2))
  return [
    Math.max(0, x0 - margin),
    Math.max(0, y0 - margin),
    Math.min(width, x1 + margin),
    Math.min(height, y1 + margin),
  ]
}

/** The selection inside `box` at the size sent, as each provider reads a mask. */
export function fillMasks(
  mask: Uint8Array,
  docWidth: number,
  [x0, y0, x1, y1]: Box,
  size: { width: number; height: number },
): { transparent: Pixels; white: Pixels } {
  const area = blank(x1 - x0, y1 - y0)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (mask[y * docWidth + x]) area.data[((y - y0) * area.width + x - x0) * 4 + 3] = 255
  const transparent = resizePixels(area, size.width, size.height)
  const white = blank(size.width, size.height)
  for (let i = 0; i < white.data.length; i += 4) {
    const chosen = transparent.data[i + 3]! > 0
    transparent.data.set([0, 0, 0, chosen ? 0 : 255], i)
    white.data.set(chosen ? [255, 255, 255, 255] : [0, 0, 0, 255], i)
  }
  return { transparent, white }
}

/** A layer the document's size that shows `drawn` over `box`, only where `mask` selects. */
export function fillLayer(
  drawn: Pixels,
  mask: Uint8Array,
  width: number,
  height: number,
  [x0, y0, x1, y1]: Box,
): Pixels {
  const part = resizePixels(drawn, x1 - x0, y1 - y0)
  const layer = blank(width, height)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const chosen = mask[y * width + x]!
      if (!chosen) continue
      const from = ((y - y0) * part.width + x - x0) * 4
      const to = (y * width + x) * 4
      layer.data.set(part.data.subarray(from, from + 3), to)
      layer.data[to + 3] = Math.round((part.data[from + 3]! * chosen) / 255)
    }
  return layer
}

/** The fill of the selection as it is now, for the dialog and the assistant; null without one. */
export function selectionFill(doc: PictureDoc) {
  const { width, height, selection: mask } = doc
  const box = mask && fillRegion(mask, width, height)
  if (!box) return null
  const size = openAiSize((box[2] - box[0]) / (box[3] - box[1]))
  const url = async (p: Pixels) => blobToDataUrl(await encodeAs(p, 'png'))
  return {
    aspect: size.width / size.height,
    /** the picture and masks to send */
    parts: async () => {
      const masks = fillMasks(mask, width, box, size)
      const [image, transparent, white] = await Promise.all([
        url(resizePixels(doc.flattenBox(box), size.width, size.height)),
        url(masks.transparent),
        url(masks.white),
      ])
      return { image, transparent, white }
    },
    layer: async (blob: Blob) => fillLayer((await decode(blob)).pixels, mask, width, height, box),
    /** on top: it was drawn from the whole visible picture */
    add: (layer: Pixels, name: string) =>
      void doc.addLayer(layer, name, 'generativeFill', doc.layers.length),
  }
}

/** Asks for a description and adds the fill's layer; run in the editor's turn. */
export async function generativeFill(ed: EditorState): Promise<void> {
  const fill = selectionFill(ed.doc)
  if (!fill) return
  const made = await askPicture({
    lang: ed.code,
    aspect: fill.aspect,
    signal: ed.lifetime.signal,
    fill: fill.parts,
  })
  if (!made) return
  try {
    const layer = await fill.layer(made.blob)
    if (!ed.lifetime.signal.aborted) fill.add(layer, ed.t('generativeFill'))
  } catch {
    ed.notice = ed.t('patchFailed')
  }
}
