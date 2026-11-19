// SPDX-License-Identifier: Apache-2.0
// The photo's pixels for Living Photo's analysis and Detect off the page
// (docs/spec/living-photo.md, 4.3): the photo is drawn at the masks' size (long side ≤
// 1024), and Detect runs in a module worker, or on the page after a paint where there is none.
import type { Detection } from '@gladoffice/living-photo/analyse'
import { maskSize } from '@gladoffice/living-photo/brush'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { runWorkerTask } from '@gladoffice/platform/worker-task'

/** the photo's pixels at the masks' size */
export interface PhotoPixels {
  w: number
  h: number
  data: Uint8ClampedArray
}

/** the photo drawn at w × h (or at the masks' size for its own aspect) */
export async function photoPixels(
  src: string,
  size?: { w: number; h: number },
): Promise<PhotoPixels> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = src
  await img.decode()
  const { w, h } = size ?? maskSize(img.naturalWidth, img.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('No 2D canvas')
  ctx.drawImage(img, 0, 0, w, h)
  return { w, h, data: ctx.getImageData(0, 0, w, h).data }
}

/** Detect in a module worker; where workers are missing, on the page after a paint */
export async function runDetect(px: PhotoPixels): Promise<Detection> {
  if (typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('./detect.worker.ts', import.meta.url), {
        type: 'module',
        name: 'living-detect',
      })
      const data = new Uint8ClampedArray(px.data)
      return await runWorkerTask<Detection>(
        worker,
        { w: px.w, h: px.h, data },
        { transfer: [data.buffer], failure: 'Detect failed.' },
      )
    } catch {
      /* a worker that could not start: the page does it */
    }
  }
  await nextPaint()
  const { detect } = await import('@gladoffice/living-photo/analyse')
  return detect(px.data, px.w, px.h)
}
