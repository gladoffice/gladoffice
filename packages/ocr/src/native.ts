// SPDX-License-Identifier: Apache-2.0
// Pages read by the desktop app's own Tesseract (docs/spec/native-compute.md, OCR): a worker
// with tesseract.js's `recognize`, so the orientation passes and the page pool stay as they are.
import {
  invokeNative,
  nativeCaps,
  onNativeEvent,
  withNativeFallback,
} from '@gladoffice/platform/native-compute'
import type { OcrBlocks, OcrProgress, OcrWorker } from './index'

/** `pdf/tessdata/<hash>` from the language files' URL, as the app's assets name the folder. */
export function tessdataFolder(langPath: string): string {
  return new URL(langPath, 'http://app/').pathname.replace(/^\/+|\/+$/g, '')
}

/** True in the desktop app when its Tesseract has every language asked for. */
export async function nativeOcrFor(langs: readonly string[]): Promise<boolean> {
  const ocr = (await nativeCaps())?.ocr
  return !!ocr && langs.length > 0 && langs.every((lang) => ocr.langs.includes(lang))
}

/**
 * One native engine's memory reading a page of `megapixels`, measured (native-compute.md,
 * OCR): about 20 MB with its language data, about 3 MB a megapixel for the page it holds.
 */
export function nativeOcrWorkerMb(megapixels: number): number {
  return 20 + 3 * megapixels
}

/**
 * The per-worker memory the page pool plans with for `langs`: the native figure when the
 * desktop app reads them, null for tesseract.js's own (`ocrWorkerMb` of Multi-core OCR).
 */
export async function nativeWorkerMbFor(
  langs: readonly string[],
): Promise<((megapixels: number) => number) | null> {
  return (await nativeOcrFor(langs)) ? nativeOcrWorkerMb : null
}

async function bytesOf(image: unknown): Promise<Uint8Array> {
  if (image instanceof Uint8Array) return image
  if (image instanceof Blob) return new Uint8Array(await image.arrayBuffer())
  throw new Error('The native OCR reads PNG bytes only.')
}

/** The pages being read, by job, for the app's `native-ocr-progress` events. */
const reading = new Map<number, (progress: number) => void>()
let listening: Promise<void> | undefined
let jobs = 0

function listen(): Promise<void> {
  listening ??= onNativeEvent('native-ocr-progress', (payload) => {
    const { job, progress } = payload as { job: number; progress: number }
    reading.get(job)?.(progress / 100)
  }).catch(() => {}) // no progress is no failure
  return listening
}

/**
 * One worker of the page pool on the app's Tesseract. A page that fails natively is read by
 * tesseract.js, on a worker made the first time one is needed and ended with this one.
 * Progress comes as tesseract.js's `recognizing text`.
 */
export function nativeOcrWorker(
  langs: readonly string[],
  langPath: string,
  wasmWorker: () => Promise<OcrWorker>,
  onProgress?: (p: OcrProgress) => void,
): OcrWorker {
  const meta = { langs, tessdata: tessdataFolder(langPath) }
  let wasm: Promise<OcrWorker> | undefined
  const fallback = () => {
    const made = (wasm ??= wasmWorker())
    // one that could not start is tried again on the next page
    made.catch(() => {
      if (wasm === made) wasm = undefined
    })
    return made
  }
  const native = async (image: unknown) => {
    const job = ++jobs
    if (onProgress) {
      await listen()
      reading.set(job, (progress) => onProgress({ status: 'recognizing text', progress }))
    }
    try {
      const answer = await invokeNative('native_ocr_recognize', await bytesOf(image), {
        ...meta,
        format: 'png',
        job,
      })
      const data = JSON.parse(new TextDecoder().decode(answer)) as OcrBlocks
      return { data }
    } finally {
      reading.delete(job)
    }
  }
  const worker = {
    async recognize(image: unknown, options?: unknown, output?: unknown) {
      return withNativeFallback(
        () => native(image),
        async () => (await fallback()).recognize(image as never, options as never, output as never),
        'ocr',
      )
    },
    async terminate() {
      await invokeNative('native_ocr_release', new Uint8Array(), meta).catch(() => {})
      await wasm?.then((w) => w.terminate()).catch(() => {})
    },
  }
  return worker as unknown as OcrWorker
}
