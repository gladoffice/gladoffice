// SPDX-License-Identifier: Apache-2.0
/**
 * The page's side of the one-click cut-out (docs/spec/editors.md, Remove Background): the
 * page's one models worker (src/channel.ts, shared with Smart Upscale & Enhance), started on first
 * use, asked for a picture's alpha mask. The model lives in the build's versioned folder
 * (`cutout/<hash>/`) and the runtime in the build's one runtime folder (`ort/<hash>/`,
 * `@gladoffice/heavy-files`), which the service worker keeps once used
 * (docs/spec/architecture.md, Heavy files on use).
 */
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { ask, isDownloadError } from './channel'
import type { Pixels } from './colour'
import { modelFolder as folder, MODEL_FILE } from './folder'
import { stringsFor, text, uiLang } from './i18n'
import { withLarger } from './larger'

/** in UI language `code`, Smart Upscale's words for a failed download, or null for any other error */
export async function downloadFailedText(error: unknown, code: string): Promise<string | null> {
  if (!isDownloadError(error)) return null
  const lang = uiLang(code)
  return text(await stringsFor(lang), lang, 'upscaleDownloadFailed')
}

/**
 * the subject's alpha mask (0–255 a pixel) for the picture. Aborting `signal` rejects with
 * its reason (a cancellation) and stops the model: the worker is terminated when no other
 * request waits, and the next request starts a new one.
 */
export async function findSubject(
  { width, height, data }: Pixels,
  progress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray> {
  const cut = async (larger: boolean) => {
    const reply = await ask(
      { type: 'cut', width, height, data, larger },
      (reply) => {
        if (reply.type === 'progress') progress?.(reply.loaded, reply.total)
      },
      signal,
    )
    if (reply.type !== 'mask') throw new Error('cutout worker answered out of turn')
    return reply.mask
  }
  const mask = await withLarger(
    'cutout',
    async () => {
      const found = await cut(true)
      // no clear subject: its mask would clear the whole picture
      return found.some((alpha) => alpha > 127) ? found : null
    },
    () => cut(false),
    undefined,
    signal,
  )
  return mask ?? cut(false)
}

/**
 * whether the model is on this device: stored for offline use (the first use downloads it), or
 * carried by the desktop app, which downloads nothing
 */
export async function isStored(): Promise<boolean> {
  if (filesInApp()) return true
  try {
    return Boolean(await globalThis.caches?.match(folder() + MODEL_FILE))
  } catch {
    return false
  }
}
