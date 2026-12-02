// SPDX-License-Identifier: Apache-2.0
/**
 * The agent's Smart Upscale & Enhance (the `upscale` op; docs/spec/image-editor.md, Smart
 * Upscale & Enhance). Only the agent's surface imports it: the cut-out module (./cut-out) is
 * loaded by other editors too (Remove background), and the upscale chunk it would reach needs
 * the image editor's own code, which would then be split out of its first open.
 */
import type { Pixels } from '../pixels'

/**
 * The picture through the upscale model, stopped with the run (`signal`: the worker stops its
 * tiles), and refused when the run was stopped while it ran, so its batch rolls back and
 * nothing is committed
 */
export async function agentUpscale(
  picture: Pixels,
  scale: 1 | 2 | 4,
  signal?: AbortSignal,
): Promise<Pixels> {
  const { upscale } = await import('@gladoffice/cutout/upscale')
  const copy = {
    width: picture.width,
    height: picture.height,
    data: new Uint8ClampedArray(picture.data),
  }
  const result = await upscale(copy, scale, signal ? { signal } : {})
  signal?.throwIfAborted()
  return result
}
