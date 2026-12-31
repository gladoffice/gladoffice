// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's larger models (docs/spec/desktop.md, Larger AI models): which there are, whether
 * this computer can run one, its download (asked for, never by itself) and removal, and the choice
 * between it and the standard model. Page side. A worker reads a downloaded one as any model
 * downloaded on its own: `readDownloads(folder)[file]`, then `loadVerified`.
 */
import {
  loadVerified,
  missingPieces,
  MODELS_CACHE,
  readDownloads,
  type Piece,
} from '@gladoffice/heavy-files'
import { nativeGpu } from '@gladoffice/heavy-files/native-page'
import { hasGpu } from '@gladoffice/heavy-files/ort'
import { platform } from '@gladoffice/platform'
import { freeMemoryGb, nativeCaps } from '@gladoffice/platform/native-compute'
import { showToast } from '@gladoffice/ui/toast-bus'
import { LARGER_UPSCALE_FILE, modelFolder, modelsSite, MODELS_KEPT_MS } from './folder'
import { stringsFor, text, uiLang, type Key } from './i18n'

interface LargerModel {
  /** its files' names in the build's list: `larger/` and the name in packages/cutout/larger/ */
  files: readonly string[]
  /** the tool's name in Settings (src/locales) */
  name: Key
  /** runs on a GPU only, the app's own runtime's or WebGPU's */
  gpu: boolean
  /** runs on the app's own ONNX Runtime only, which an Intel Mac has not */
  native?: true
  /** the free memory (GB) below which it is neither offered nor run */
  memoryGb: number
}

export const LARGER_MODELS = {
  upscale: {
    files: [LARGER_UPSCALE_FILE],
    name: 'upscaleTitle',
    gpu: true,
    memoryGb: 3,
  },
  ocr: {
    files: [
      'larger/ppocr-characters.json',
      'larger/ppocr-turn.onnx',
      'larger/ppocr-v6-det.onnx',
      'larger/ppocr-v6-rec.onnx',
      'larger/ppocr-v5-korean-rec.onnx',
      'larger/ppocr-v5-devanagari-rec.onnx',
      'larger/ppocr-v5-thai-rec.onnx',
    ],
    name: 'recognizeText',
    gpu: false,
    native: true,
    memoryGb: 3,
  },
} as const satisfies Record<string, LargerModel>

export type LargerId = keyof typeof LARGER_MODELS

/**
 * `none`: nothing to offer (not the desktop app, not in this build, or not for this computer);
 * `offer`: `bytes` to download; `ready`: here, `bytes` large; `unfit`: here, but this computer
 * cannot run it now
 */
export interface LargerState {
  state: 'none' | 'offer' | 'ready' | 'unfit'
  bytes: number
}

const sum = (pieces: readonly Piece[]) => pieces.reduce((n, piece) => n + piece.size, 0)

/** the model's pieces in the build's list; none when the build lacks one of its files */
async function piecesOf(id: LargerId): Promise<Piece[]> {
  const list = await readDownloads(modelFolder())
  const files = LARGER_MODELS[id].files.map((file) => list[file])
  return files.every(Boolean) ? files.flatMap((pieces) => pieces!) : []
}

/** when each model last ran (Infinity: now): while it is open, its own memory is not free */
const ran = new Map<LargerId, number>()

async function fits(id: LargerId): Promise<boolean> {
  const { gpu, native, memoryGb }: LargerModel = LARGER_MODELS[id]
  if (native && !(await nativeCaps())?.onnx) return false
  const open = Date.now() - (ran.get(id) ?? -Infinity) < MODELS_KEPT_MS
  if (!open && ((await freeMemoryGb()) ?? 0) < memoryGb) return false
  return !gpu || (await nativeGpu()) || hasGpu()
}

export async function largerState(id: LargerId): Promise<LargerState> {
  const none: LargerState = { state: 'none', bytes: 0 }
  if (platform.app !== 'desktop') return none
  const pieces = await piecesOf(id).catch(() => [])
  if (!pieces.length) return none
  const missing = await missingPieces(pieces, modelsSite())
  const fit = await fits(id)
  if (!missing.length) return { state: fit ? 'ready' : 'unfit', bytes: sum(pieces) }
  return fit ? { state: 'offer', bytes: sum(missing) } : none
}

/** deletes the stored pieces of the model's files, an earlier version's too, but those at `keep` */
async function forget(id: LargerId, keep: ReadonlySet<string> = new Set()): Promise<void> {
  const store = await caches.open(MODELS_CACHE)
  // `larger/a.onnx` is stored whole or as `larger/a.0.onnx`, …
  const names = LARGER_MODELS[id].files.map(
    (file) => `/${file.slice(0, file.lastIndexOf('.') + 1)}`,
  )
  for (const { url } of await store.keys())
    if (!keep.has(url) && names.some((name) => url.includes(name))) await store.delete(url)
}

export const removeLarger = (id: LargerId): Promise<void> => forget(id)

/**
 * Downloads what is missing of the model, piece after piece, so that memory holds one; each is
 * checked and kept, so a cancelled or failed download goes on from the last whole piece
 */
export async function downloadLarger(
  id: LargerId,
  onBytes: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const pieces = await piecesOf(id)
  const site = modelsSite()
  await forget(id, new Set(pieces.map(({ url }) => new URL(url, site).href)))
  const store = await caches.open(MODELS_CACHE)
  const missing = await missingPieces(pieces, site)
  const total = sum(missing)
  let loaded = 0
  for (const piece of missing) {
    signal?.throwIfAborted()
    await loadVerified([piece], site, store, (count) => onBytes((loaded += count), total), {
      ...(signal && { signal }),
    })
  }
  // loadVerified takes a full disk for no error, as its caller has the bytes; here nobody has
  if ((await missingPieces(pieces, site)).length) throw new Error('The model could not be stored')
}

const tellUser = async () => {
  const lang = uiLang(document.documentElement.lang)
  showToast(text(await stringsFor(lang), lang, 'largerFell'), 'info')
}

/** models that failed in this visit, and those whose user was told */
const failed = new Set<LargerId>()
const told = new Set<LargerId>()

/**
 * `larger` when the model is here and this computer can run it, else `standard`. When a downloaded
 * model cannot run or fails, `standard` does the work, `tell` hears it once a visit, and a failed
 * one is not tried again in that visit.
 */
export function withLarger<T>(
  id: LargerId,
  larger: () => Promise<T>,
  standard: () => Promise<T>,
  tell: () => void = tellUser,
  signal?: AbortSignal,
): Promise<T> {
  if (platform.app !== 'desktop' || failed.has(id)) return standard()
  return choose(id, larger, standard, tell, signal)
}

async function choose<T>(
  id: LargerId,
  larger: () => Promise<T>,
  standard: () => Promise<T>,
  tell: () => void,
  signal?: AbortSignal,
): Promise<T> {
  const { state } = await largerState(id)
  signal?.throwIfAborted()
  if (state === 'ready')
    try {
      ran.set(id, Infinity)
      const result = await larger()
      ran.set(id, Date.now())
      return result
    } catch (error) {
      ran.delete(id)
      if (signal?.aborted) throw error
      console.warn(`GladOffice: the larger model (${id}) failed`, error)
      failed.add(id)
    }
  if (state === 'ready' || state === 'unfit') {
    if (!told.has(id)) tell()
    told.add(id)
  }
  return standard()
}
