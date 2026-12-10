// SPDX-License-Identifier: Apache-2.0
// The agent's Colorize (the `colorize` op; docs/spec/image-editor.md, Colorize). Only the agent's
// surface imports it, as ./upscale: the client joins the upscale chunk, loaded on use.
import type { Pixels } from '../pixels'

/**
 * The picture coloured by the colorize model at `strength` (0–1.5), its own lightness and alpha
 * kept; refused when the run was stopped while the model ran, so the batch rolls back
 */
export async function agentColorize(
  picture: Pixels,
  strength: number,
  signal?: AbortSignal,
): Promise<Pixels> {
  const { colorizeAb, colorizeMerge } = await import('@gladoffice/cutout/colorize')
  const { ab } = await colorizeAb(picture, signal ? { signal } : {})
  signal?.throwIfAborted()
  return {
    width: picture.width,
    height: picture.height,
    data: await colorizeMerge(picture, ab, strength, signal),
  }
}
