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
  // the channel sends the worker a copy; the picture stays as it is
  const result = await upscale(picture, scale, signal ? { signal } : {})
  signal?.throwIfAborted()
  return result
}

/** the picture through Smart Denoise's model, stopped and refused as `agentUpscale` */
export async function agentDenoise(picture: Pixels, signal?: AbortSignal): Promise<Pixels> {
  const { denoise } = await import('@gladoffice/cutout/upscale')
  const result = await denoise(picture, signal ? { signal } : {})
  signal?.throwIfAborted()
  return result
}
