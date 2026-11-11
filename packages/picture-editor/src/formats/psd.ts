// SPDX-License-Identifier: Apache-2.0
// PSD in and out with its layers, with ag-psd (MIT), loaded the first time a PSD opens or
// saves (docs/spec/picture-editor.md, Formats). Groups open as their layers (a hidden group
// hides them, its opacity multiplies theirs); blend modes, masks and effects are not kept.
import { initializeCanvas, readPsd, writePsdUint8Array, type Layer as PsdLayer, type PixelData } from 'ag-psd'
import type { LayerData } from '../codec'
import { blank, type Pixels } from '../pixels'

// pixels as plain buffers, never a page canvas (premultiplied alpha would change them)
initializeCanvas(
  (width, height) => new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement,
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData,
)

function bytes(data: PixelData['data']): Uint8ClampedArray {
  if (data instanceof Uint8ClampedArray || data instanceof Uint8Array)
    return new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)
  const out = new Uint8ClampedArray(data.length)
  const k = data instanceof Uint16Array ? 255 / 65535 : 255
  for (let i = 0; i < data.length; i++) out[i] = data[i]! * k
  return out
}

/** a layer's pixels placed on a picture-sized buffer */
function place(image: PixelData, left: number, top: number, width: number, height: number): Pixels {
  const out = blank(width, height)
  const src = bytes(image.data)
  for (let y = 0; y < image.height; y++) {
    const ty = top + y
    if (ty < 0 || ty >= height) continue
    const x0 = Math.max(0, -left)
    const x1 = Math.min(image.width, width - left)
    if (x1 <= x0) continue
    out.data.set(src.subarray((y * image.width + x0) * 4, (y * image.width + x1) * 4), (ty * width + left + x0) * 4)
  }
  return out
}

export function decodePsd(file: Uint8Array): { width: number; height: number; layers: LayerData[] } {
  const psd = readPsd(file, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true })
  const { width, height } = psd
  const layers: LayerData[] = []
  const walk = (list: PsdLayer[], visible: boolean, opacity: number) => {
    for (const layer of list) {
      const shown = visible && !layer.hidden
      const alpha = opacity * (layer.opacity ?? 1)
      if (layer.children) walk(layer.children, shown, alpha)
      else if (layer.imageData)
        layers.push({
          name: layer.name ?? '',
          visible: shown,
          opacity: alpha,
          pixels: place(layer.imageData, layer.left ?? 0, layer.top ?? 0, width, height),
        })
    }
  }
  walk(psd.children ?? [], true, 1)
  if (!layers.length && psd.imageData)
    layers.push({ name: 'Background', visible: true, opacity: 1, pixels: place(psd.imageData, 0, 0, width, height) })
  if (!layers.length) throw new Error('the PSD has no pictures')
  return { width, height, layers }
}

/** a PSD with each layer (name, visibility, opacity) and the flattened picture */
export function encodePsd(layers: readonly LayerData[], width: number, height: number, flat: Pixels): Uint8Array {
  return writePsdUint8Array(
    {
      width,
      height,
      imageData: flat,
      children: layers.map((layer) => ({
        name: layer.name,
        hidden: !layer.visible,
        opacity: layer.opacity,
        top: 0,
        left: 0,
        imageData: layer.pixels,
      })),
    },
    { noBackground: true },
  )
}
