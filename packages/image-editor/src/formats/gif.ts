// SPDX-License-Identifier: Apache-2.0
// GIF out with gifenc (MIT), loaded the first time a GIF saves (docs/spec/image-editor.md,
// Formats): one visible layer is a still picture; more make an animation, a frame for each,
// bottom first, each drawn over the frames before it, 100 ms apart, looping.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient module shim, which an import cannot load
/// <reference path="./gifenc.d.ts" />
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import type { LayerData } from '../codec'
import { blank, over } from '../pixels'

export const FRAME_MS = 100

export function encodeGif(layers: readonly LayerData[], width: number, height: number): Uint8Array {
  const gif = GIFEncoder()
  const frame = blank(width, height)
  const shown = layers.filter((layer) => layer.visible)
  for (const layer of shown) {
    over(frame, layer.pixels, layer.opacity)
    const palette = quantize(frame.data, 256, { format: 'rgba4444', oneBitAlpha: true })
    const index = applyPalette(frame.data, palette, 'rgba4444')
    const transparentIndex = palette.findIndex((colour) => colour[3] === 0)
    gif.writeFrame(index, width, height, {
      palette,
      delay: FRAME_MS,
      repeat: 0,
      // each frame is whole: a transparent pixel shows no earlier frame
      ...(transparentIndex >= 0 ? { transparent: true, transparentIndex, dispose: 2 } : {}),
    })
  }
  if (!shown.length) gif.writeFrame(new Uint8Array(width * height), width, height, { palette: [[0, 0, 0, 0]], transparent: true, transparentIndex: 0 })
  gif.finish()
  return gif.bytes()
}
