// SPDX-License-Identifier: Apache-2.0
/**
 * The page's side of AI Upscale & Enhance (docs/spec/image-editor.md, AI Upscale & Enhance):
 * the models worker it shares with the one-click cut-out (src/channel.ts) upscales a picture
 * tile by tile with Real-ESRGAN general x4v3. The model is downloaded on first use and kept by
 * the service worker (docs/spec/architecture.md, Heavy files on use).
 */
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { RUNTIMES } from '@gladoffice/heavy-files/ort'
import { ask } from './channel'
import type { Pixels } from './colour'
import { modelFolder, ortFolder, UPSCALE_MODEL_FILE } from './folder'
import type { Scale } from './upscale-tiles'

export { fitsMaxSide, upscaleSize } from './upscale-tiles'

export interface UpscaleOptions {
  /** bytes of the model and runtime downloaded on first use */
  onDownload?(loaded: number, total: number): void
  /** tiles done of all */
  onTiles?(done: number, total: number): void
  /** cancels: rejects with its reason and stops the worker */
  signal?: AbortSignal
}

/**
 * The picture `scale` times larger (1 is Keep size: the same size, cleaned and sharper),
 * RGBA with alpha 255; the caller handles the picture's own alpha. Aborting `signal` rejects
 * with its reason and terminates the worker when no other request waits.
 */
export async function upscale(
  pixels: Pixels,
  scale: Scale,
  opts: UpscaleOptions = {},
): Promise<Pixels> {
  const reply = await ask(
    { type: 'upscale', width: pixels.width, height: pixels.height, data: pixels.data, scale },
    (reply) => {
      if (reply.type === 'progress') opts.onDownload?.(reply.loaded, reply.total)
      else opts.onTiles?.(reply.done, reply.total)
    },
    opts.signal,
  )
  if (reply.type !== 'upscaled') throw new Error('cutout worker answered out of turn')
  return { width: reply.width, height: reply.height, data: reply.data }
}

/**
 * whether the model and a runtime binary are on this device: stored for offline use (the
 * first use downloads them; a binary above the host's file limit is stored as pieces), or
 * carried by the desktop app, which downloads nothing
 */
export async function isUpscaleStored(): Promise<boolean> {
  if (filesInApp()) return true
  try {
    const stored = async (url: string) => Boolean(await globalThis.caches?.match(url))
    if (!(await stored(modelFolder() + UPSCALE_MODEL_FILE))) return false
    for (const { binary } of Object.values(RUNTIMES)) {
      const at = ortFolder() + binary
      if ((await stored(at)) || (await stored(at.replace(/\.wasm$/, '.0.wasm')))) return true
    }
    return false
  } catch {
    return false
  }
}
