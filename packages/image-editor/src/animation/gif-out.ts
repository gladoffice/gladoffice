// SPDX-License-Identifier: Apache-2.0
// An animation as a GIF (docs/spec/image-editor.md, Animation → Formats out), with gifenc
// (MIT) in the format worker: each frame whole (not drawn over the one before), its delay
// rounded to GIF's 10 ms, and the loop: plays 0 forever (repeat 0), 1 once (no NETSCAPE
// extension), n: n − 1 repeats.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient module shim, which an import cannot load
/// <reference path="../formats/gifenc.d.ts" />
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import type { Pixels } from '../pixels'

/** gifenc's repeat for `plays`: 0 forever, -1 no NETSCAPE extension (once), else the repeats after the first play */
export const gifRepeat = (plays: number): number => (plays === 0 ? 0 : plays === 1 ? -1 : plays - 1)

export function encodeGifFrames(frames: readonly { pixels: Pixels; delay: number }[], width: number, height: number, plays: number): Uint8Array {
  const gif = GIFEncoder()
  const repeat = gifRepeat(plays)
  for (const frame of frames) {
    const palette = quantize(frame.pixels.data, 256, { format: 'rgba4444', oneBitAlpha: true })
    const index = applyPalette(frame.pixels.data, palette, 'rgba4444')
    const transparentIndex = palette.findIndex((colour) => colour[3] === 0)
    gif.writeFrame(index, width, height, {
      palette,
      // GIF counts in 10 ms
      delay: Math.max(10, Math.round(frame.delay / 10) * 10),
      repeat,
      // each frame is whole: cleared after it is shown, so a transparent pixel shows no earlier frame
      ...(transparentIndex >= 0 ? { transparent: true, transparentIndex } : {}),
      dispose: 2,
    })
  }
  if (!frames.length) gif.writeFrame(new Uint8Array(width * height), width, height, { palette: [[0, 0, 0, 0]], transparent: true, transparentIndex: 0 })
  gif.finish()
  return gif.bytes()
}
