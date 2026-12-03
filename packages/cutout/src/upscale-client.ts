// SPDX-License-Identifier: Apache-2.0
/**
 * The page's side of Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale &
 * Enhance): the models worker it shares with the one-click cut-out (src/channel.ts) upscales a
 * picture tile by tile with Real-ESRGAN general x4v3. The model is downloaded on first use and
 * kept by the service worker (docs/spec/architecture.md, Heavy files on use).
 */
import { LIST_FILE, pieceUrls, type FileSizes } from '@gladoffice/heavy-files'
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
 * Whether the runtime binary `name` is stored: every piece of it, when the folder's stored list
 * says it is served in pieces (a binary above the host's file limit); without the list, the
 * file or its first piece
 */
async function storedRuntime(folder: string, name: string): Promise<boolean> {
  let sizes: FileSizes | undefined
  try {
    sizes = (await (await globalThis.caches?.match(folder + LIST_FILE))?.json()) as FileSizes
  } catch {
    sizes = undefined
  }
  if (sizes?.[name]) {
    for (const url of pieceUrls(folder, name, sizes)) if (!(await stored(url))) return false
    return true
  }
  return (await stored(folder + name)) || stored(folder + name.replace(/\.wasm$/, '.0.wasm'))
}

/**
 * About how many MB the first use downloads, as files travel compressed: none in the desktop
 * app or once stored; else what is not stored of the model (about 2.4) and the runtime of the
 * backend that will run it (about 2.6 for WebAssembly, 5.2 for WebGPU; Remove background, the
 * AI fill or speech may have fetched it).
 */
export async function firstUseMegabytes(): Promise<number> {
  if (filesInApp()) return 0
  const gpu = await hasGpu()
  const model = await stored(modelFolder() + UPSCALE_MODEL_FILE)
  const runtime = await storedRuntime(ortFolder(), RUNTIMES[gpu ? 'webgpu' : 'wasm'].binary)
  return Math.round(((model ? 0 : 2.4) + (runtime ? 0 : gpu ? 5.2 : 2.6)) * 10) / 10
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
