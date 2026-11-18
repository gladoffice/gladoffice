// SPDX-License-Identifier: Apache-2.0
// GIF out with gifenc (MIT), loaded the first time a GIF saves (docs/spec/image-editor.md,
// Formats): one visible layer is a still picture; more make an animation, a frame for each,
// bottom first, each drawn over the frames before it, looping. A frame is shown for its
// layer's own delay (a GIF opened with its frames) or the frame delay of the save options.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient module shim, which an import cannot load
/// <reference path="./gifenc.d.ts" />
import { GIFEncoder } from 'gifenc'
import type { LayerData } from '../codec'
import { blank, over } from '../pixels'
import { reduce } from './palette'
import { FRAME_MS, type SaveOptions } from './save-options'

export function encodeGif(layers: readonly LayerData[], width: number, height: number, options: SaveOptions = {}): Uint8Array {
  const { colors = 256, dither = false, delay = FRAME_MS, original = true } = options
  const gif = GIFEncoder()
  const frame = blank(width, height)
  const shown = layers.filter((layer) => layer.visible)
  for (const layer of shown) {
    over(frame, layer.pixels, layer.opacity)
    const { palette, index } = reduce(frame, colors, { dither, oneBitAlpha: true })
    const transparentIndex = palette.findIndex((colour) => colour[3] === 0)
    gif.writeFrame(index, width, height, {
      palette: palette.map((c) => c.slice(0, 3)),
      delay: original && layer.delay !== undefined ? layer.delay : delay,
      repeat: 0,
      // each frame is whole: a transparent pixel shows no earlier frame
      ...(transparentIndex >= 0 ? { transparent: true, transparentIndex, dispose: 2 } : {}),
    })
  }
  if (!shown.length) gif.writeFrame(new Uint8Array(width * height), width, height, { palette: [[0, 0, 0, 0]], transparent: true, transparentIndex: 0 })
  gif.finish()
  return gif.bytes()
}
