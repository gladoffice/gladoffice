// SPDX-License-Identifier: Apache-2.0
// The page's side of Colorize (docs/spec/image-editor.md, Colorize): the models worker it shares
// with the cut-out and the upscaler (src/channel.ts) runs DDColor tiny once on the picture; the
// colour strength is mixed here, so moving it never runs the model again.
import { ask } from './channel'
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
    { type: 'colorize', width: pixels.width, height: pixels.height, data: pixels.data },
    (reply) => {
      if (reply.type === 'progress') opts.onDownload?.(reply.loaded, reply.total)
    },
    opts.signal,
  )
  if (reply.type !== 'colorized') throw new Error('cutout worker answered out of turn')
  return { ab: reply.ab, ms: reply.ms }
}
