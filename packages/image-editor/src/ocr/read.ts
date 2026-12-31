// SPDX-License-Identifier: Apache-2.0
// Reading a picture's text in its best orientation (docs/spec/image-editor.md, Recognize text,
// One core): shared by the Image tab (the browser's codec) and the command line (Node's PNG).
import {
  recognizeBestOrientation,
  type OcrPass,
  type OcrRotation,
  type OcrWorker,
} from '@gladoffice/ocr'
import type { Pixels } from '../pixels'
import { turnPixels, type Turn } from '../size/turn'

export const TURNS: Record<Exclude<OcrRotation, 0>, Turn> = { 1: 'right', 2: 'half', 3: 'left' }

/** reads `pixels` on `worker`, each turn as the PNG `encode` gives; `beforePass` may throw to stop */
export function readPicture(
  worker: Pick<OcrWorker, 'recognize'>,
  pixels: Pixels,
  encode: (pixels: Pixels) => Promise<Uint8Array>,
  beforePass?: () => void,
): Promise<OcrPass> {
  const raster = async (rotation: OcrRotation) => {
    const turned = rotation ? turnPixels(pixels, TURNS[rotation]) : pixels
    return { png: await encode(turned), width: turned.width, height: turned.height }
  }
  return recognizeBestOrientation(worker, raster, true, beforePass)
}
