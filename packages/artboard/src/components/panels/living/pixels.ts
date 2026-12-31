// SPDX-License-Identifier: Apache-2.0
// The photo's pixels for Living Photo's analysis and Detect off the page
// (docs/spec/living-photo.md, 4.3): the photo is drawn at the masks' size (long side ≤
// 1024), and Detect runs in a module worker, or on the page after a paint where there is none.
import type { Detection } from '@gladoffice/living-photo/analyse'
import { maskSize } from '@gladoffice/living-photo/brush'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import { picturePixels, type PicturePixels } from '../../../utils/picture-pixels'

export type { PicturePixels as PhotoPixels }

/** the photo drawn at w × h (or at the masks' size for its own aspect) */
export const photoPixels = (src: string, size?: { w: number; h: number }): Promise<PicturePixels> =>
  picturePixels(src, (w, h) => size ?? maskSize(w, h))

/** Detect in a module worker; where workers are missing, on the page after a paint */
export async function runDetect(px: PicturePixels): Promise<Detection> {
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
