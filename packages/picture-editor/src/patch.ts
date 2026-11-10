// SPDX-License-Identifier: Apache-2.0
// The page's side of the patch tool: crops the picture round the hole (the fill looks
// near it first), sends it to the worker and pastes the answer back.
import type { Pixels } from './pixels'
import type { PatchRequest } from './patch.worker'

let worker: Worker | null = null
let next = 0
const waiting = new Map<number, (data: Uint8ClampedArray | Error) => void>()

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./patch.worker.ts', import.meta.url), {
    type: 'module',
    name: 'picture-patch',
  })
  worker.onmessage = (event: MessageEvent<{ id: number; data?: Uint8ClampedArray; error?: string }>) => {
    const { id, data, error } = event.data
    waiting.get(id)?.(data ?? new Error(error ?? 'patch failed'))
    waiting.delete(id)
  }
  worker.onerror = (event) => {
    for (const done of waiting.values()) done(new Error(event.message || 'patch worker failed'))
    waiting.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/** the box round the hole the fill reads from: the hole's box grown by twice its size */
export function patchRegion(
  hole: Uint8Array,
  width: number,
  height: number,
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
  const m = Math.max(48, 2 * Math.max(x1 - x0, y1 - y0))
  return [
    Math.max(0, x0 - m),
    Math.max(0, y0 - m),
    Math.min(width, x1 + 1 + m),
    Math.min(height, y1 + 1 + m),
  ]
}

/** fills `hole` in `p` from the rest of it (in place); resolves once done */
export async function patch(p: Pixels, hole: Uint8Array): Promise<boolean> {
  const box = patchRegion(hole, p.width, p.height)
  if (!box) return false
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const data = new Uint8ClampedArray(w * h * 4)
  const crop = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    data.set(p.data.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x1) * 4), y * w * 4)
    crop.set(hole.subarray((y + y0) * p.width + x0, (y + y0) * p.width + x1), y * w)
  }
  const id = ++next
  const result = await new Promise<Uint8ClampedArray | Error>((resolve) => {
    waiting.set(id, resolve)
    const request: PatchRequest = { id, picture: { width: w, height: h, data }, hole: crop }
    start().postMessage(request, [data.buffer, crop.buffer])
  })
  if (result instanceof Error) throw result
  for (let y = 0; y < h; y++)
    p.data.set(result.subarray(y * w * 4, (y + 1) * w * 4), ((y + y0) * p.width + x0) * 4)
  return true
}
