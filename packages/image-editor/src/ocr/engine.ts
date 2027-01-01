// SPDX-License-Identifier: Apache-2.0
// Recognize text's reading (docs/spec/image-editor.md, Recognize text): the shared OCR
// (`@gladoffice/ocr`, the PDF editor's Tesseract and own-origin files), loaded on the first
// Recognize, reading the area in the best orientation. Abort terminates the worker.
import type { OcrPass } from '@gladoffice/ocr'
import { untilAborted } from '@gladoffice/platform/worker-task'
import type { Pixels } from '../pixels'
import { readPicture } from './read'

export async function encodePng(pixels: Pixels): Promise<Uint8Array> {
  const { encode } = await import('../codec')
  return new Uint8Array(await (await encode(pixels, 'image/png')).arrayBuffer())
}

/** reads `pixels` in `langs`; `progress` hears each stage's share (0–1) */
export async function recognize(
  pixels: Pixels,
  langs: string[],
  signal: AbortSignal,
  progress: (share: number) => void,
): Promise<OcrPass> {
  const [{ createOcrWorker }, { browserOcrAssets }] = await untilAborted(
    Promise.all([import('@gladoffice/ocr'), import('@gladoffice/ocr/browser-assets')]),
    signal,
  )
  const made = createOcrWorker(langs, browserOcrAssets(), (p) => progress(p.progress))
  try {
    const worker = await untilAborted(made, signal)
    return await untilAborted(
      readPicture(worker, pixels, encodePng, () => signal.throwIfAborted()),
      signal,
    )
  } finally {
    // a cancelled reading is dropped with its worker
    void made.then((worker) => worker.terminate()).catch(() => {})
  }
}
