// SPDX-License-Identifier: Apache-2.0
// Pages read by the desktop app's own Tesseract (docs/spec/native-compute.md, OCR): a worker
// with tesseract.js's `recognize`, so the orientation passes and the page pool stay as they are.
import { invokeNative, nativeCaps, withNativeFallback } from '@gladoffice/platform/native-compute'
import type { OcrBlocks, OcrWorker } from './index'

/** `pdf/tessdata/<hash>` from the language files' URL, as the app's assets name the folder. */
export function tessdataFolder(langPath: string): string {
  return new URL(langPath, 'http://app/').pathname.replace(/^\/+|\/+$/g, '')
}

/** True in the desktop app when its Tesseract has every language asked for. */
export async function nativeOcrFor(langs: readonly string[]): Promise<boolean> {
  const ocr = (await nativeCaps())?.ocr
  return !!ocr && langs.length > 0 && langs.every((lang) => ocr.langs.includes(lang))
}

async function bytesOf(image: unknown): Promise<Uint8Array> {
  if (image instanceof Uint8Array) return image
  if (image instanceof Blob) return new Uint8Array(await image.arrayBuffer())
  throw new Error('The native OCR reads PNG bytes only.')
}

/**
 * One worker of the page pool on the app's Tesseract. A page that fails natively is read by
 * tesseract.js, on a worker made the first time one is needed and ended with this one.
 */
export function nativeOcrWorker(
  langs: readonly string[],
  langPath: string,
  wasmWorker: () => Promise<OcrWorker>,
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
  const worker = {
    async recognize(image: unknown, options?: unknown, output?: unknown) {
      return withNativeFallback(
        async () => {
          const answer = await invokeNative('native_ocr_recognize', await bytesOf(image), {
            ...meta,
            format: 'png',
          })
          const data = JSON.parse(new TextDecoder().decode(answer)) as OcrBlocks
          return { data }
        },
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
