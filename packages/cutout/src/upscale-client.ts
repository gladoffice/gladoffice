// SPDX-License-Identifier: Apache-2.0
/**
 * The page's side of the tiled models (docs/spec/image-editor.md, Smart Upscale & Enhance and
 * Smart Denoise): the models worker they share with the one-click cut-out (src/channel.ts) runs
 * a picture tile by tile through Real-ESRGAN general x4v3 or NAFNet-SIDD. Each model is
 * downloaded on first use and kept by the service worker (docs/spec/architecture.md, Heavy
 * files on use).
 */
import {
  DOWNLOADS_FILE,
  LIST_FILE,
  pieceUrls,
  type FileSizes,
  type Piece,
} from '@gladoffice/heavy-files'
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { hasGpu, RUNTIMES } from '@gladoffice/heavy-files/ort'
import { ask, modelInApp } from './channel'
import type { Pixels } from './colour'
import { APP_DOWNLOADS, COLORIZE_MODEL_FILE, modelFolder, modelsSite, ortFolder } from './folder'
import { stringsFor, text, uiLang, type Key } from './i18n'
import { formatDuration, TILE_MODELS, type Scale, type TileModelName } from './upscale-tiles'

export { fitsMaxSide, formatDuration, upscaleSize, workPixels } from './upscale-tiles'

export interface UpscaleOptions {
  /** bytes of the model and runtime downloaded on first use */
  onDownload?(loaded: number, total: number): void
  onTiles?(done: number, total: number): void
  /** cancels: rejects with its reason and stops the tiles */
  signal?: AbortSignal
}

/**
 * The picture `scale` times larger (1 is Keep size: the same size, cleaned and sharper),
 * with the picture's own alpha sampled at the new size; `ms` is the time the model ran.
 * Aborting `signal` rejects with its reason and stops the job (src/channel.ts).
 */
export function upscale(
  pixels: Pixels,
  scale: Scale,
  opts: UpscaleOptions = {},
): Promise<Pixels & { ms: number }> {
  return tiled('upscale', pixels, scale, opts)
}

/**
 * The picture through Smart Denoise's model at its own size, with its own alpha; `ms` and
 * aborting as for `upscale`
 */
export function denoise(
  pixels: Pixels,
  opts: UpscaleOptions = {},
): Promise<Pixels & { ms: number }> {
  return tiled('denoise', pixels, 1, opts)
}

async function tiled(
  model: TileModelName,
  pixels: Pixels,
  scale: Scale,
  opts: UpscaleOptions,
): Promise<Pixels & { ms: number }> {
  const { width, height, data } = pixels
  const reply = await ask(
    { type: 'upscale', model, width, height, data, scale },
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
 * Whether file `name` of a heavy folder is stored: every piece of it, when the folder's stored
 * list says it is served in pieces (a file above the host's file limit); without the list, the
 * file or its first piece
 */
async function storedFile(folder: string, name: string): Promise<boolean> {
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
  return (await stored(folder + name)) || stored(folder + name.replace(/(\.[^.]+)$/, '.0$1'))
}

/** whether the worker kept every piece of a model downloaded on its own (the build's list) */
async function storedDownload(name: string): Promise<boolean> {
  try {
    const response = await fetch(modelFolder() + DOWNLOADS_FILE)
    const pieces = ((await response.json()) as Record<string, Piece[]>)[name] ?? []
    for (const { url } of pieces) if (!(await stored(new URL(url, modelsSite()).href))) return false
    return pieces.length > 0
  } catch {
    return false
  }
}

/** each model's MB as it travels compressed */
const MODEL_MB: Record<TileModelName | 'colorize', number> = {
  upscale: 2.4,
  denoise: 53.6,
  colorize: 124,
}

/**
 * About how many MB the first use of `model` downloads, as files travel compressed: none for a
 * model the desktop or mobile app carries, or once stored; else what is not stored of the model
 * (about 2.4 for the upscaler, 53.6 for the denoiser, 124 for Colorize's, whose pieces are
 * stored together) and, outside the apps, the runtime of the backend that will run it (about
 * 2.6 for WebAssembly, 5.2 for WebGPU; Remove background, the AI fill or speech may have
 * fetched it). The apps have no service worker: their HTTP cache keeps a downloaded model,
 * which the page cannot ask, so there the note shows each time.
 */
export async function firstUseMegabytes(
  model: TileModelName | 'colorize' = 'upscale',
): Promise<number> {
  const file = model === 'colorize' ? COLORIZE_MODEL_FILE : TILE_MODELS[model].file
  if (modelInApp(file)) return 0
  const gpu = await hasGpu()
  const stored = APP_DOWNLOADS.includes(file)
    ? await storedDownload(file)
    : await storedFile(modelFolder(), file)
  // the apps carry the runtime even when they download the model
  const runtime =
    filesInApp() || (await storedFile(ortFolder(), RUNTIMES[gpu ? 'webgpu' : 'wasm'].binary))
  return Math.round(((stored ? 0 : MODEL_MB[model]) + (runtime ? 0 : gpu ? 5.2 : 2.6)) * 10) / 10
}

/** a download that failed (offline, the host): worth a retry, unlike a device that cannot run it */
export const isDownloadError = (error: unknown): boolean =>
  /Cannot load|Failed to fetch|NetworkError|Load failed/i.test(
    error instanceof Error ? error.message : String(error),
  )

/** each model's words for its background job */
const JOB_KEYS = {
  upscale: ['upscaleWorking', 'upscaleProgress', 'upscaleCloseStops', 'upscaleFailed'],
  denoise: ['denoiseWorking', 'denoiseProgress', 'denoiseCloseStops', 'denoiseFailed'],
} as const satisfies Record<TileModelName, readonly [Key, Key, Key, Key]>

/**
 * The words an editor shows while `model`'s job runs in the background, in UI language `code`:
 * its progress (with the time left, when known), what closing the tab stops, and why it
 * failed (a failed download, or a device that cannot run it)
 */
export async function jobTexts(code: string, model: TileModelName = 'upscale') {
  const lang = uiLang(code)
  const strings = await stringsFor(lang)
  const t = (key: Key, params?: Record<string, string | number>) => text(strings, lang, key, params)
  const number = new Intl.NumberFormat(lang)
  const [working, progress, closeStops, failed] = JOB_KEYS[model]
  return {
    progress: (done: number, total: number, leftMs?: number) =>
      t(leftMs === undefined ? working : progress, {
        done: number.format(done),
        total: number.format(total),
        ...(leftMs === undefined ? {} : { time: formatDuration(leftMs, lang) }),
      }),
    closeStops: t(closeStops),
    failed: (error: unknown) => t(isDownloadError(error) ? 'upscaleDownloadFailed' : failed),
  }
}
