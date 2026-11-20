// SPDX-License-Identifier: Apache-2.0
// Recognize text's reading (docs/spec/image-editor.md, Recognize text): the shared OCR
// (`@gladoffice/ocr`, the PDF editor's Tesseract and own-origin files), loaded on the first
// Recognize, reading the area in the best orientation. Abort terminates the worker.
import type { OcrPass, OcrRotation } from '@gladoffice/ocr'
import { untilAborted } from '@gladoffice/platform/worker-task'
import type { Pixels } from '../pixels'
import { turnPixels, type Turn } from '../size/turn'

const TURNS: Record<Exclude<OcrRotation, 0>, Turn> = { 1: 'right', 2: 'half', 3: 'left' }

/** `pixels` turned `rotation` quarter turns clockwise, as a PNG */
async function raster(pixels: Pixels, rotation: OcrRotation) {
  const turned = rotation ? turnPixels(pixels, TURNS[rotation]) : pixels
  const { encode } = await import('../codec')
  const png = new Uint8Array(await (await encode(turned, 'image/png')).arrayBuffer())
  return { png, width: turned.width, height: turned.height }
}

/** reads `pixels` in `langs`; `progress` hears each stage's share (0–1) */
export async function recognize(
  pixels: Pixels,
  langs: string[],
  signal: AbortSignal,
  progress: (share: number) => void,
): Promise<OcrPass> {
  const [{ createOcrWorker, recognizeBestOrientation }, { browserOcrAssets }] = await untilAborted(
    Promise.all([import('@gladoffice/ocr'), import('@gladoffice/ocr/browser-assets')]),
    signal,
  )
  const made = createOcrWorker(langs, browserOcrAssets(), (p) => progress(p.progress))
  try {
    const worker = await untilAborted(made, signal)
    return await untilAborted(
      recognizeBestOrientation(worker, (rotation) => raster(pixels, rotation), true, () => signal.throwIfAborted()),
      signal,
    )
  } finally {
    // a cancelled reading is dropped with its worker
    void made.then((worker) => worker.terminate()).catch(() => {})
  }
}
