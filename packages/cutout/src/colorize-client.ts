// SPDX-License-Identifier: Apache-2.0
// The page's side of Colorize (docs/spec/image-editor.md, Colorize): the models worker it shares
// with the cut-out and the upscaler (src/channel.ts) runs DDColor tiny once on the picture's
// 512 × 512 grey, made here so the layer is not copied for it; the dialog mixes the colour
// strength on its small preview, and Apply merges the full layer in the worker.
import { ask } from './channel'
import { colorizeInput } from './colorize'
import type { Pixels } from './colour'

export { COLORIZE_SIZE, mergeChroma } from './colorize'

export interface ColorizeOptions {
  /** bytes of the model and runtime downloaded on first use */
  onDownload?(loaded: number, total: number): void
  /** cancels: rejects with its reason */
  signal?: AbortSignal
}

/** the model's a*b* for the picture (2 × 512 × 512; `mergeChroma` applies it), and its run time */
export async function colorizeAb(
  pixels: Pixels,
  opts: ColorizeOptions = {},
): Promise<{ ab: Float32Array; ms: number }> {
  const reply = await ask(
    { type: 'colorize', input: colorizeInput(pixels) },
    (reply) => {
      if (reply.type === 'progress') opts.onDownload?.(reply.loaded, reply.total)
    },
    opts.signal,
  )
  if (reply.type !== 'colorized') throw new Error('cutout worker answered out of turn')
  return { ab: reply.ab, ms: reply.ms }
}

/** `mergeChroma` in the models worker: the picture coloured at `strength` (0–1.5), a new RGBA */
export async function colorizeMerge(
  pixels: Pixels,
  ab: Float32Array,
  strength: number,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray> {
  const { width, height, data } = pixels
  const reply = await ask({ type: 'merge', width, height, data, ab, strength }, undefined, signal)
  if (reply.type !== 'merged') throw new Error('cutout worker answered out of turn')
  return reply.data
}
