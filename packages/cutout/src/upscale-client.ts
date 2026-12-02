// SPDX-License-Identifier: Apache-2.0
/**
 * The page's side of Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale &
 * Enhance): the models worker it shares with the one-click cut-out (src/channel.ts) upscales a
 * picture tile by tile with Real-ESRGAN general x4v3. The model is downloaded on first use and
 * kept by the service worker (docs/spec/architecture.md, Heavy files on use).
 */
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { hasGpu, RUNTIMES } from '@gladoffice/heavy-files/ort'
import { ask } from './channel'
import type { Pixels } from './colour'
import { modelFolder, ortFolder, UPSCALE_MODEL_FILE } from './folder'
import { stringsFor, text, uiLang, type Key } from './i18n'
import { formatDuration, type Scale } from './upscale-tiles'

export { fitsMaxSide, formatDuration, upscaleSize, workPixels } from './upscale-tiles'

export interface UpscaleOptions {
  /** bytes of the model and runtime downloaded on first use */
  onDownload?(loaded: number, total: number): void
  /** tiles done of all */
  onTiles?(done: number, total: number): void
  /** cancels: rejects with its reason and stops the tiles */
  signal?: AbortSignal
}

/**
 * The picture `scale` times larger (1 is Keep size: the same size, cleaned and sharper),
 * with the picture's own alpha sampled at the new size; `ms` is the time the model ran.
 * Aborting `signal` rejects with its reason and stops the job (src/channel.ts).
 */
export async function upscale(
  pixels: Pixels,
  scale: Scale,
  opts: UpscaleOptions = {},
): Promise<Pixels & { ms: number }> {
  const reply = await ask(
    { type: 'upscale', width: pixels.width, height: pixels.height, data: pixels.data, scale },
    (reply) => {
      if (reply.type === 'progress') opts.onDownload?.(reply.loaded, reply.total)
      else opts.onTiles?.(reply.done, reply.total)
    },
    opts.signal,
  )
  if (reply.type !== 'upscaled') throw new Error('cutout worker answered out of turn')
  return { width: reply.width, height: reply.height, data: reply.data, ms: reply.ms }
}

const stored = async (url: string) => {
  try {
    return Boolean(await globalThis.caches?.match(url))
  } catch {
    return false
  }
}

/**
 * About how many MB the first use downloads, as files travel compressed: none in the desktop
 * app or once stored; the model alone (about 2.4) when the runtime of the backend that will run
 * it is stored (Remove background, the AI fill or speech fetched it); else the model and that
 * runtime (about 5 with WebAssembly, 7.6 with WebGPU). A binary above the host's file limit is
 * stored as pieces.
 */
export async function firstUseMegabytes(): Promise<number> {
  if (filesInApp()) return 0
  const gpu = await hasGpu()
  const model = await stored(modelFolder() + UPSCALE_MODEL_FILE)
  const at = ortFolder() + RUNTIMES[gpu ? 'webgpu' : 'wasm'].binary
  const runtime = (await stored(at)) || (await stored(at.replace(/\.wasm$/, '.0.wasm')))
  return model && runtime ? 0 : runtime ? 2.4 : gpu ? 7.6 : 5
}

/** a download that failed (offline, the host): worth a retry, unlike a device that cannot run it */
export const isDownloadError = (error: unknown): boolean =>
  /Cannot load|Failed to fetch|NetworkError|Load failed/i.test(
    error instanceof Error ? error.message : String(error),
  )

/**
 * The words an editor shows while the job runs in the background, in UI language `code`:
 * its progress (with the time left, when known), what closing the tab stops, and why it
 * failed (a failed download, or a device that cannot run it)
 */
export async function jobTexts(code: string) {
  const lang = uiLang(code)
  const strings = await stringsFor(lang)
  const t = (key: Key, params?: Record<string, string | number>) => text(strings, lang, key, params)
  const number = new Intl.NumberFormat(lang)
  return {
    progress: (done: number, total: number, leftMs?: number) =>
      t(leftMs === undefined ? 'upscaleWorking' : 'upscaleProgress', {
        done: number.format(done),
        total: number.format(total),
        ...(leftMs === undefined ? {} : { time: formatDuration(leftMs, lang) }),
      }),
    closeStops: t('upscaleCloseStops'),
    failed: (error: unknown) =>
      t(isDownloadError(error) ? 'upscaleDownloadFailed' : 'upscaleFailed'),
  }
}
