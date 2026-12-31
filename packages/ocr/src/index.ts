// SPDX-License-Identifier: Apache-2.0
/**
 * Text recognition shared by the PDF editor's OCR and the image editor's Recognize text
 * (docs/spec/editors/pdf.md, docs/spec/image-editor.md, Recognize text): tesseract.js, a PNG
 * in, word boxes out, and the reading of the best orientation. tesseract.js loads with this
 * module, so callers import it on first use only.
 */
import { encodePng } from '@gladoffice/platform/png'
import type { inkBands } from './bands'
import { createWorker, OEM, type Worker } from 'tesseract.js'
import { largeOcrWorker, type OpenLarge } from './large/adapter'
import { nativeOcrFor, nativeOcrWorker } from './native'

export { nativeOcrWorkerMb, nativeWorkerMbFor } from './native'

/**
 * tesseract.js's worker, or the desktop app's own Tesseract behind the same calls; a
 * tesseract.js worker also says when its thread died.
 */
export type OcrWorker = Pick<Worker, 'recognize' | 'terminate'> & {
  died?: Promise<Error>
  /** the quarter turns that bring the image upright, where the model can tell */
  turn?(image: unknown): Promise<OcrRotation>
  /** the large model reads (native-compute.md, OCR with the large model) */
  readonly large?: boolean
}
export * from './pool'

export interface OcrWord {
  text: string
  /** Pixel box in the recognised image (origin top-left). */
  x0: number
  y0: number
  x1: number
  y1: number
  confidence: number
  /** The word's block and line, counted through the whole image in reading order. */
  block: number
  line: number
}

export interface OcrProgress {
  status: string
  /** 0..1 */
  progress: number
}

export interface OcrAssets {
  /** URL of tesseract.js's worker.min.js on our own origin; required outside Node. */
  workerPath?: string
  /** URL of the tesseract-core*.wasm.js build on our own origin; required outside Node. */
  corePath?: string
  /** Directory (URL or path) holding `<lang>.traineddata.gz` for every language below. */
  langPath?: string
  /** tesseract.js's own cache of the language data: `none` skips it (Node's disk, a browser's IndexedDB). */
  cacheMethod?: string
  /** the desktop app's large model, when it is here (native-compute.md, OCR with the large model) */
  large?: OpenLarge
}

/**
 * The desktop app's large model when it is here, else its Tesseract when it has the languages
 * (native-compute.md, OCR), else tesseract.js.
 */
export async function createOcrWorker(
  langs: string[],
  assets: OcrAssets = {},
  onProgress?: (p: OcrProgress) => void,
): Promise<OcrWorker> {
  const standard = () => createTesseractWorker(langs, assets, onProgress)
  const large = await assets.large?.(langs)
  return large ? largeOcrWorker(large, standard, onProgress) : standard()
}

async function createTesseractWorker(
  langs: string[],
  assets: OcrAssets,
  onProgress?: (p: OcrProgress) => void,
): Promise<OcrWorker> {
  const { langPath } = assets
  if (!langPath) throw new Error('OCR language data path is not configured')
  if (await nativeOcrFor(langs))
    return nativeOcrWorker(
      langs,
      langPath,
      () => createWasmWorker(langs, assets, onProgress),
      onProgress,
    )
  return createWasmWorker(langs, assets, onProgress)
}

/**
 * Outside Node, tesseract.js fetches a worker, core or language data left out from jsdelivr,
 * and loads whatever URL it is given: a third-party request at runtime (AGENTS.md). Each must
 * resolve to the page's own origin and scheme, so no other host, `data:` or `blob:` passes.
 * A path with a scheme is read on its own (`https:evil.com` names evil.com, though a browser
 * would resolve it against the page), and tesseract.js gets the absolute URL checked here.
 */
function ownOrigin(path: string | undefined): string {
  const here = (globalThis as { location?: { href: string; origin: string; protocol: string } })
    .location
  let url: URL | undefined
  try {
    if (path && here) url = /^[a-z][\w+.-]*:/i.test(path) ? new URL(path) : new URL(path, here.href)
  } catch {
    url = undefined
  }
  if (!url || url.origin !== here!.origin || url.protocol !== here!.protocol)
    throw new Error('OCR worker, core and language data must come from the page origin')
  return url.href
}

/**
 * The worker's own start, as tesseract.js would write it, with a Trusted Types policy that lets
 * its `importScripts` load these two files and nothing else (docs/spec/architecture.md, Trusted
 * Types): the page's policy does not reach into a worker.
 */
function workerScript(workerPath: string, corePath: string): string {
  const code = `const own = ${JSON.stringify([workerPath, corePath])}
self.trustedTypes?.createPolicy('default', {
  createScriptURL: (url) => (own.includes(url) ? url : null),
})
importScripts(own[0])`
  return URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
}

async function createWasmWorker(
  langs: string[],
  assets: OcrAssets,
  onProgress?: (p: OcrProgress) => void,
): Promise<OcrWorker> {
  const node = (globalThis as { process?: { versions?: { node?: string } } }).process?.versions
    ?.node
  let script: string | undefined
  if (!node) {
    assets = {
      ...assets,
      workerPath: ownOrigin(assets.workerPath),
      corePath: ownOrigin(assets.corePath),
      langPath: ownOrigin(assets.langPath),
    }
    script = workerScript(assets.workerPath!, assets.corePath!)
  }
  let failStart: (reason: Error) => void = () => {}
  const startFailed = new Promise<never>((_, reject) => (failStart = reject))
  const options: Record<string, unknown> = {
    gzip: true,
    langPath: assets.langPath,
    // tesseract.js rethrows a failed job inside its worker's message handler unless given
    // one; the job's own promise already rejects, so a failing page stays that page's error.
    // A failed start (language data missing) reaches only this handler: createWorker then
    // never settles.
    errorHandler: (data: unknown) => failStart(new Error(String(data))),
    logger: (msg: { status: string; progress: number }) =>
      onProgress?.({ status: msg.status, progress: msg.progress }),
  }
  if (script) Object.assign(options, { workerPath: script, workerBlobURL: false })
  else if (assets.workerPath) options.workerPath = assets.workerPath
  if (assets.corePath) options.corePath = assets.corePath
  if (assets.cacheMethod) options.cacheMethod = assets.cacheMethod
  const started = nodeThreadOf(() => createWorker(langs, OEM.LSTM_ONLY, options))
  try {
    const worker = await Promise.race([started.value, startFailed])
    return Object.assign(worker, { died: deathOf((worker as { worker?: unknown }).worker) })
  } catch (err) {
    // the thread of a start that never settles keeps Node running
    void started.thread?.terminate()
    throw err
  } finally {
    if (script) URL.revokeObjectURL(script)
  }
}

type DiagnosticsChannel = typeof import('node:diagnostics_channel')
type NodeThread = { terminate(): Promise<number> }

/**
 * `start()`'s value, and in Node the worker thread it spawned: tesseract.js hands its thread
 * out only once the start succeeded. createWorker spawns it synchronously, so the thread
 * created while `start` runs is its own.
 */
function nodeThreadOf<T>(start: () => T): { value: T; thread?: NodeThread | undefined } {
  const dc = (
    globalThis as { process?: { getBuiltinModule?(id: string): unknown } }
  ).process?.getBuiltinModule?.('node:diagnostics_channel') as DiagnosticsChannel | undefined
  if (!dc) return { value: start() }
  let thread: NodeThread | undefined
  const spawned = (message: unknown) => (thread ??= (message as { worker: NodeThread }).worker)
  dc.subscribe('worker_threads', spawned)
  try {
    return { value: start(), thread }
  } finally {
    dc.unsubscribe('worker_threads', spawned)
  }
}

/**
 * tesseract.js rejects only a starting worker's promise when its thread crashes; the jobs
 * of a running one then never settle, so the pool races them against this.
 */
function deathOf(thread: unknown): Promise<Error> {
  return new Promise((resolve) => {
    const node = thread as { once?(event: string, on: (value: unknown) => void): void }
    if (typeof node?.once === 'function') {
      node.once('error', (error) => resolve(error as Error))
      node.once('exit', (code) => resolve(new Error(`OCR worker exited (${String(code)})`)))
      return
    }
    const web = thread as EventTarget | undefined
    web?.addEventListener?.('error', (event) =>
      resolve(new Error((event as ErrorEvent).message || 'OCR worker crashed')),
    )
  })
}

function imageInput(png: Uint8Array): Blob | Buffer {
  if (typeof process === 'undefined' || !process.versions?.node)
    return new Blob([png as BlobPart], { type: 'image/png' })
  return Buffer.from(png.buffer, png.byteOffset, png.byteLength)
}

interface Bbox {
  x0: number
  y0: number
  x1: number
  y1: number
}
/** the part of tesseract.js's result this module reads */
export interface OcrBlocks {
  blocks?:
    | { paragraphs: { lines: { words: { text: string; bbox: Bbox; confidence: number }[] }[] }[] }[]
    | null
}

/** the words of a recognition result, each with its block and line */
export function wordsOf(data: OcrBlocks): OcrWord[] {
  const words: OcrWord[] = []
  let line = 0
  ;(data.blocks ?? []).forEach((b, block) => {
    for (const para of b.paragraphs)
      for (const l of para.lines) {
        for (const w of l.words) {
          const text = w.text.trim()
          if (text) words.push({ text, ...w.bbox, confidence: w.confidence, block, line })
        }
        line++
      }
  })
  return words
}

/** Recognise a PNG image and return its words. */
export async function recognizeImage(worker: OcrWorker, png: Uint8Array): Promise<OcrWord[]> {
  const { data } = await worker.recognize(
    imageInput(png) as never,
    {},
    { blocks: true, text: false },
  )
  return wordsOf(data as OcrBlocks)
}

/** Quarter turns clockwise the image was turned before it was read. */
export type OcrRotation = 0 | 1 | 2 | 3

/** an image to read, turned `rotation` quarter turns clockwise */
export interface OcrRaster {
  bands?: ReturnType<typeof inkBands>
  png: Uint8Array
  width: number
  height: number
}

export interface OcrPass extends OcrRaster {
  rotation: OcrRotation
  words: OcrWord[]
  /** how well it read: the mean confidence of real words, scaled down below five of them */
  score: number
  /** read by the large model, which leaves out what it is unsure of */
  large?: boolean | undefined
}

/** a pass's score from its words; `large`: a column's words are one character each */
export function passScore(words: readonly OcrWord[], large = false): number {
  const real = large ? /[\p{L}\p{N}]{2,}|\p{Lo}/u : /[\p{L}\p{N}]{2,}/u
  const good = words.filter((w) => w.confidence >= 30 && real.test(w.text))
  const mean = good.length ? good.reduce((s, w) => s + w.confidence, 0) / good.length : 0
  return mean * Math.min(1, good.length / 5)
}

/**
 * Reads the image as it stands; when that reads poorly (a sideways scan), reads it turned
 * the other three ways and keeps the most confident pass. A worker that can tell the turn is
 * asked first and starts with it. `beforePass` may throw to stop.
 */
export async function recognizeBestOrientation(
  worker: Pick<OcrWorker, 'recognize' | 'turn' | 'large'>,
  render: (rotation: OcrRotation) => Promise<OcrRaster>,
  detect = true,
  beforePass?: () => void,
  minConfidence = 30,
): Promise<OcrPass> {
  const read = async (rotation: OcrRotation, drawn?: OcrRaster): Promise<OcrPass> => {
    beforePass?.()
    const raster = drawn ?? (await render(rotation))
    const words = await recognizeImage(worker as OcrWorker, raster.png)
    const { large } = worker
    return { ...raster, rotation, words, score: passScore(words, large), large }
  }
  const standing = detect && worker.turn ? await render(0) : undefined
  const first = standing ? await worker.turn!(standing.png) : 0
  let best = await read(first, first ? undefined : standing)
  if (detect && best.score < 60)
    for (const r of [0, 1, 3, 2] as OcrRotation[]) {
      if (r === first) continue
      const pass = await read(r)
      if (pass.score > best.score) best = pass
      if (best.score >= 75) break
    }
  const { words } = best
  for (const band of best.bands ?? []) {
    if (words.some((w) => w.y1 > band.top && w.y0 < band.bottom)) continue
    beforePass?.()
    const png = encodePng(band.width, band.height, band.rgba)
    const extra = await recognizeImage(worker as OcrWorker, png)
    // a photo made small gives words too, of a low confidence; a title stands far above
    const least = Math.max(minConfidence, 80)
    if (!passScore(extra) || extra.some((w) => w.confidence < least)) continue
    const sx = best.width / band.width
    const { sy } = band
    const at = words.findIndex((w) => w.y0 >= band.bottom)
    const previous = words[at === -1 ? words.length - 1 : at - 1]
    const block = (previous?.block ?? -1) + 1
    const line = (previous?.line ?? -1) + 1
    for (const w of extra) {
      w.x0 *= sx
      w.x1 *= sx
      w.y0 = band.start + w.y0 * sy
      w.y1 = band.start + w.y1 * sy
      w.block += block
      w.line += line
    }
    if (at === -1) words.push(...extra)
    else {
      const last = extra[extra.length - 1]!
      const blocks = last.block + 1 - words[at]!.block
      const lines = last.line + 1 - words[at]!.line
      for (const w of words.slice(at)) {
        w.block += blocks
        w.line += lines
      }
      words.splice(at, 0, ...extra)
    }
    best.score = passScore(words, best.large)
  }
  return best
}
