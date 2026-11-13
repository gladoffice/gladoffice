// SPDX-License-Identifier: Apache-2.0
// The page's side of Content-aware fill (docs/spec/picture-editor.md, Tools): crops the
// picture round the selection (the fill looks near it first), sends it to the patch worker
// and mixes the answer back in by the selection's value.
import type { Picture } from './patchmatch'
import type { Pixels } from './pixels'
import type { PatchRequest } from './patch.worker'

let worker: Worker | null = null
let next = 0
const waiting = new Map<number, (data: Uint8ClampedArray | Error) => void>()
const progress = new Map<number, Progress>()

/** the fill's step: the pyramid level it is on, coarse to fine, of how many */
export type Progress = (level: number, levels: number) => void

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./patch.worker.ts', import.meta.url), {
    type: 'module',
    name: 'picture-patch',
  })
  worker.onmessage = (
    event: MessageEvent<{ id: number; data?: Uint8ClampedArray; error?: string; progress?: [number, number] }>,
  ) => {
    const { id, data, error, progress: step } = event.data
    if (step) return progress.get(id)?.(...step)
    waiting.get(id)?.(data ?? new Error(error ?? 'patch failed'))
    waiting.delete(id)
    progress.delete(id)
  }
  worker.onerror = (event) => {
    for (const done of waiting.values()) done(new Error(event.message || 'patch worker failed'))
    waiting.clear()
    progress.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/** fills the hole of `picture` in the patch worker; resolves to the filled pixels */
async function inWorker(picture: Picture, hole: Uint8Array, onProgress?: Progress): Promise<Uint8ClampedArray> {
  const id = ++next
  const result = await new Promise<Uint8ClampedArray | Error>((resolve) => {
    waiting.set(id, resolve)
    if (onProgress) progress.set(id, onProgress)
    const request: PatchRequest = { id, picture, hole }
    start().postMessage(request, [picture.data.buffer, hole.buffer])
  })
  if (result instanceof Error) throw result
  return result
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
export type Fill = (picture: Picture, hole: Uint8Array, onProgress?: Progress) => Promise<Uint8ClampedArray>

/**
 * Fills the selected pixels of `p` (in place) from the rest of it (within `margin` px of
 * the selection's box, when given); a soft selection mixes the fill in by its value.
 * `onProgress` hears of each step. False when nothing is selected.
 */
export async function fillSelection(
  p: Pixels,
  mask: Uint8Array,
  fill: Fill = inWorker,
  margin?: number,
  onProgress?: Progress,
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
  const result = await fill({ width: w, height: h, data }, crop, onProgress)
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
