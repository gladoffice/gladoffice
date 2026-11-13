// SPDX-License-Identifier: Apache-2.0
// The page's side of Content-aware fill (docs/spec/picture-editor.md, Tools): crops the
// picture round the selection (the fill looks near it first), sends it to the patch worker
// and mixes the answer back in by the selection's value.
import type { Picture } from './patchmatch'
import type { Pixels } from './pixels'
import type { PatchRequest } from './patch.worker'
import { runWorkerTask } from '@gladoffice/platform/worker-task'

/** the share of the fill done, 0–1 */
export type Progress = (share: number) => void

/**
 * fills the hole of `picture` in a patch worker of its own; resolves to the filled pixels.
 * Aborting `signal` terminates the worker and rejects as a cancellation.
 */
async function inWorker(
  picture: Picture,
  hole: Uint8Array,
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray> {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./patch.worker.ts', import.meta.url), {
    type: 'module',
    name: 'picture-patch',
  })
  const request: PatchRequest = { picture, hole }
  const { data } = await runWorkerTask<{ data: Uint8ClampedArray }>(worker, request, {
    transfer: [picture.data.buffer, hole.buffer],
    ...(signal ? { signal } : {}),
    ...(onProgress ? { progress: onProgress } : {}),
    failure: 'patch worker failed',
  })
  return data
}

/**
 * the box round the hole the fill reads from: the hole's box grown by twice its size, or
 * by `margin` (the spot healing brush searches only near its stroke)
 */
export function patchRegion(
  hole: Uint8Array,
  width: number,
  height: number,
  margin?: number,
): [number, number, number, number] | null {
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let q = 0; q < hole.length; q++)
    if (hole[q]) {
      const x = q % width
      const y = (q / width) | 0
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  if (x1 < 0) return null
  const m = margin ?? Math.max(48, 2 * Math.max(x1 - x0, y1 - y0))
  return [
    Math.max(0, x0 - m),
    Math.max(0, y0 - m),
    Math.min(width, x1 + 1 + m),
    Math.min(height, y1 + 1 + m),
  ]
}

/** fills the hole of a picture: the patch worker, or a stand-in in tests */
export type Fill = (
  picture: Picture,
  hole: Uint8Array,
  onProgress?: Progress,
  signal?: AbortSignal,
) => Promise<Uint8ClampedArray>

/**
 * Fills the selected pixels of `p` (in place) from the rest of it (within `margin` px of
 * the selection's box, when given); a soft selection mixes the fill in by its value.
 * `onProgress` hears the share done; aborting `signal` stops the fill and leaves `p` as it
 * was. False when nothing is selected.
 */
export async function fillSelection(
  p: Pixels,
  mask: Uint8Array,
  fill: Fill = inWorker,
  margin?: number,
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<boolean> {
  const box = patchRegion(mask, p.width, p.height, margin)
  if (!box) return false
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const data = new Uint8ClampedArray(w * h * 4)
  const crop = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    data.set(p.data.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x1) * 4), y * w * 4)
    for (let x = 0; x < w; x++) crop[y * w + x] = mask[(y + y0) * p.width + x0 + x] ? 1 : 0
  }
  const result = await fill({ width: w, height: h, data }, crop, onProgress, signal)
  // a fill that cannot stop is dropped once cancelled: `p` is written only after this
  signal?.throwIfAborted()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const m = mask[(y + y0) * p.width + x0 + x]!
      if (!m) continue
      const to = ((y + y0) * p.width + x0 + x) * 4
      const from = (y * w + x) * 4
      for (let k = 0; k < 4; k++) p.data[to + k] = Math.round(p.data[to + k]! + ((result[from + k]! - p.data[to + k]!) * m) / 255)
    }
  return true
}
