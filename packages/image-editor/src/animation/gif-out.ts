// SPDX-License-Identifier: Apache-2.0
// An animation as a GIF (docs/spec/image-editor.md, Animation → Formats out), with gifenc
// (MIT) in the format worker: each frame whole (not drawn over the one before), its delay
// rounded to GIF's 10 ms, and the loop: plays 0 forever (repeat 0), 1 once (no NETSCAPE
// extension), n: n − 1 repeats; with the save options' colours (16–256) and dithering.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient module shim, which an import cannot load
/// <reference path="../formats/gifenc.d.ts" />
import { GIFEncoder } from 'gifenc'
import { reduce } from '../formats/palette'
import type { Pixels } from '../pixels'

/** gifenc's repeat for `plays`: 0 forever, -1 no NETSCAPE extension (once), else the repeats after the first play */
const gifRepeat = (plays: number): number => (plays === 0 ? 0 : plays === 1 ? -1 : plays - 1)

export function encodeGifFrames(
  frames: readonly { pixels: Pixels; delay: number }[],
  width: number,
  height: number,
  plays: number,
  colors = 256,
  dither = false,
): Uint8Array {
  const gif = GIFEncoder()
  const repeat = gifRepeat(plays)
  for (const frame of frames) {
    // the save options' colours and dithering (formats/palette.ts, shared with GIF out of plain layers)
    const { palette, index } = reduce(frame.pixels, colors, { dither, oneBitAlpha: true })
    const transparentIndex = palette.findIndex((colour) => colour[3] === 0)
    gif.writeFrame(index, width, height, {
      palette: palette.map((c) => c.slice(0, 3)),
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
