// SPDX-License-Identifier: Apache-2.0
// Animated GIFs for the frame-timing tests (unit and E2E): one written with gifenc, and the
// delays a GIF's frames carry, read with gifuct-js.
import { decompressFrames, parseGIF } from 'gifuct-js'
import { GIFEncoder } from 'gifenc'

/** an animated 8 × 4 GIF, a frame a delay (ms, in steps of 10): red, blue, green, … */
export function timedGif(delays: readonly number[]): Uint8Array {
  const gif = GIFEncoder()
  const palette = [
    [255, 0, 0],
    [0, 0, 255],
    [0, 255, 0],
  ]
  delays.forEach((delay, n) =>
    gif.writeFrame(new Uint8Array(32).fill(n % 3), 8, 4, { palette, delay, repeat: 0 }),
  )
  gif.finish()
  return gif.bytes()
}

/** each frame's delay in ms */
export const gifDelays = (gif: Uint8Array): number[] =>
  decompressFrames(parseGIF(new Uint8Array(gif).buffer), true).map((f) => f.delay)
