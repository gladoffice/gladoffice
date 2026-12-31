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
import { platform } from '@gladoffice/platform'
import { freeMemoryGb, nativeCaps } from '@gladoffice/platform/native-compute'
import { showToast } from '@gladoffice/ui/toast-bus'
import { modelFolder, modelsSite } from './folder'
import { stringsFor, text, uiLang, type Key } from './i18n'

/**
 * Each runs on the app's own ONNX Runtime only, on the processor (`serveNativeOnnx` with `cpu`):
 * an Intel Mac has none, and an older app's cannot
 */
interface LargerModel {
  /** its files' names in the build's list: `larger/` and the name in packages/cutout/larger/ */
  files: readonly string[]
  /** the tool's name in Settings (src/locales) */
  name: Key
  /** the free memory (GB) below which it is neither offered nor run */
  memoryGb: number
}

export const LARGER_MODELS = {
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
    memoryGb: 3,
  },
  // speech to text's Whisper large-v3-turbo (docs/spec/stt.md, 11), each file gzipped
  speech: {
    files: ['encoder.onnx', 'decoder.onnx', 'config.json', 'vocab.tiktoken', 'vad.onnx'].map(
      (name) => `larger/turbo/${name}.gzip`,
    ),
    name: 'speechToText',
    // 4.8 GB is the sum of each process's highest while the graphs open (docs/spec/stt.md, 11)
    memoryGb: 5,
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

async function fits({ memoryGb }: LargerModel): Promise<boolean> {
  if (!(await nativeCaps())?.onnx?.keep) return false
  return ((await freeMemoryGb()) ?? 0) >= memoryGb
}

export async function largerState(id: LargerId): Promise<LargerState> {
  const none: LargerState = { state: 'none', bytes: 0 }
  if (platform.app !== 'desktop') return none
  const pieces = await piecesOf(id).catch(() => [])
  if (!pieces.length) return none
  const missing = await missingPieces(pieces, modelsSite())
  const fit = await fits(LARGER_MODELS[id])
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
export async function withLarger<T>(
  id: LargerId,
  larger: () => Promise<T>,
  standard: () => Promise<T>,
  tell: () => void = tellUser,
): Promise<T> {
  if (failed.has(id)) return standard()
  const { state } = await largerState(id)
  if (state === 'ready')
    try {
      return await larger()
    } catch (error) {
      console.warn(`GladOffice: the larger model (${id}) failed`, error)
      failed.add(id)
    }
  if (state === 'ready' || state === 'unfit') {
    if (!told.has(id)) tell()
    told.add(id)
  }
  return standard()
}
