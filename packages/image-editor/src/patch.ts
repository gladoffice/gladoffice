// SPDX-License-Identifier: Apache-2.0
// The page's side of Content-aware fill and the Patch tool (docs/spec/image-editor.md,
// Tools): crops the picture round the selection (the fill looks near it first; the Patch
// blend reads its source area), sends it to the patch worker and mixes the answer back in
// by the selection's value.
import type { Picture } from './patchmatch'
import type { Pixels } from './pixels'
import type { PatchRequest } from './patch.worker'
import { bounds } from './selection'
import { fillMode } from './fill-mode'
import { runWorkerTask } from '@gladoffice/platform/worker-task'

/** the share of the fill done, 0–1 */
export type Progress = (share: number) => void

/**
 * runs `request` in a patch worker of its own; resolves to the pixels it answers with.
 * Aborting `signal` terminates the worker and rejects as a cancellation.
 */
async function inWorker(
  request: PatchRequest,
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray> {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./patch.worker.ts', import.meta.url), {
    type: 'module',
    name: 'picture-patch',
  })
  const { data } = await runWorkerTask<{ data: Uint8ClampedArray }>(worker, request, {
    transfer: [request.picture.data.buffer, request.hole.buffer],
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
  const found = bounds(hole, width, height)
  if (!found) return null
  const [x0, y0, x1, y1] = [found[0], found[1], found[2] - 1, found[3] - 1]
  const m = margin ?? Math.max(48, 2 * Math.max(x1 - x0, y1 - y0))
  return [
    Math.max(0, x0 - m),
    Math.max(0, y0 - m),
    Math.min(width, x1 + 1 + m),
    Math.min(height, y1 + 1 + m),
  ]
}

/** how far round its stroke the spot healing brush searches: max(24, the brush size) px */
export const spotHealMargin = (size: number): number => Math.max(24, size)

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
 * Without `fill`, the AI option (src/fill-mode.ts) chooses the model (src/ai-fill.ts, loaded
 * then) over the patch worker. `onProgress` hears the share done; aborting `signal` stops
 * the fill and leaves `p` as it was. False when nothing is selected.
 */
export async function fillSelection(
  p: Pixels,
  mask: Uint8Array,
  fill?: Fill,
  margin?: number,
  onProgress?: Progress,
  signal?: AbortSignal,
  smart = fillMode.ai,
): Promise<boolean> {
  if (!fill && smart) {
    const { fillByAi } = await import('./ai-fill')
    signal?.throwIfAborted()
    return fillByAi(p, mask, undefined, onProgress, signal)
  }
  return fillIn(
    p,
    mask,
    patchRegion(mask, p.width, p.height, margin),
    fill ??
      ((picture, hole, onProgress, signal) => inWorker({ picture, hole }, onProgress, signal)),
    onProgress,
    signal,
  )
}

/**
 * Fills the selected pixels of `p` (in place) by `fill` run on the crop `box`: only the
 * selected pixels change, mixed in by the selection's value. False when `box` is null.
 */
export async function fillIn(
  p: Pixels,
  mask: Uint8Array,
  box: [number, number, number, number] | null,
  fill: Fill,
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!box) return false
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const data = new Uint8ClampedArray(w * h * 4)
  const crop = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    data.set(
      p.data.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x1) * 4),
      y * w * 4,
    )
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
      for (let k = 0; k < 4; k++)
        p.data[to + k] = Math.round(
          p.data[to + k]! + ((result[from + k]! - p.data[to + k]!) * m) / 255,
        )
    }
  return true
}

/** the Patch blend of a picture (`src/clone.ts`): the patch worker, or a stand-in in tests */
type Blend = (
  picture: Picture,
  mask: Uint8Array,
  shift: [number, number],
  onProgress?: Progress,
  signal?: AbortSignal,
) => Promise<Uint8ClampedArray>

/**
 * The Patch tool: the selected pixels of `p` (in place) take the texture (dx, dy) away,
 * blended at the edge, in the patch worker. Only the selection's box with its ring of one
 * pixel and the source area the blend reads (clamped to the picture, as the blend clamps)
 * go to the worker. `onProgress` hears the share done; aborting `signal` stops it and
 * leaves `p` as it was. False when nothing is selected.
 */
export async function patchSelection(
  p: Pixels,
  mask: Uint8Array,
  dx: number,
  dy: number,
  blend: Blend = (picture, hole, shift, onProgress, signal) =>
    inWorker({ picture, hole, shift }, onProgress, signal),
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<boolean> {
  const { width: W, height: H } = p
  const box = bounds(mask, W, H)
  if (!box) return false
  dx = Math.round(dx)
  dy = Math.round(dy)
  const clamp = (v: number, size: number) => Math.min(size - 1, Math.max(0, v))
  // the box and its ring, then the area its source reads
  const rx0 = Math.max(0, box[0] - 1)
  const ry0 = Math.max(0, box[1] - 1)
  const rx1 = Math.min(W, box[2] + 1)
  const ry1 = Math.min(H, box[3] + 1)
  const x0 = Math.min(rx0, clamp(rx0 + dx, W))
  const y0 = Math.min(ry0, clamp(ry0 + dy, H))
  const x1 = Math.max(rx1, clamp(rx1 - 1 + dx, W) + 1)
  const y1 = Math.max(ry1, clamp(ry1 - 1 + dy, H) + 1)
  const w = x1 - x0
  const h = y1 - y0
  const data = new Uint8ClampedArray(w * h * 4)
  const crop = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    data.set(p.data.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x1) * 4), y * w * 4)
    crop.set(mask.subarray((y + y0) * W + x0, (y + y0) * W + x1), y * w)
  }
  const result = await blend({ width: w, height: h, data }, crop, [dx, dy], onProgress, signal)
  signal?.throwIfAborted()
  // the blend changed the selected pixels only
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[(y + y0) * W + x0 + x]) continue
      const from = (y * w + x) * 4
      p.data.set(result.subarray(from, from + 4), ((y + y0) * W + x0 + x) * 4)
    }
  return true
}

// Patch's preview while the selection is dragged (the drawing is in editor/canvas.ts)

/** a selection's shape in its box: the runs of fully selected pixels, and the partly selected pixels */
export interface SelectionRuns {
  /** y, first x, end x for each run of fully selected pixels */
  full: Int32Array
  /** the indexes of the partly selected pixels */
  partial: Int32Array
}

export function selectionRuns(
  selection: Uint8Array,
  width: number,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
): SelectionRuns {
  const full: number[] = []
  const partial: number[] = []
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1;) {
      const m = selection[y * width + x]!
      if (m !== 255) {
        if (m) partial.push(y * width + x)
        x++
        continue
      }
      const start = x
      while (x < x1 && selection[y * width + x] === 255) x++
      full.push(y, start, x)
    }
  return { full: Int32Array.from(full), partial: Int32Array.from(partial) }
}

/**
 * Patch's preview pixels in `box` (into `out`, zeroed, the box's size): the layer's pixels
 * `dx`, `dy` away, clamped at the picture's edges, their alpha faded by the selection. The part
 * of a run whose source is inside the picture is one block copy, and each clamped stretch beside
 * it one fill (`out` is the caller's own, aligned to whole pixels).
 */
export function patchPreviewPixels(
  { data, width, height }: { data: Uint8ClampedArray; width: number; height: number },
  selection: Uint8Array,
  {
    box: [x0, y0, x1],
    full,
    partial,
  }: SelectionRuns & { box: readonly [number, number, number, number] },
  dx: number,
  dy: number,
  out: Uint8ClampedArray,
): void {
  const w = x1 - x0
  // whole pixels at once, for the clamped stretches beside a run (one source pixel each)
  const pixels = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2)
  const one = (x: number, y: number) => {
    const from =
      (Math.min(height - 1, Math.max(0, y + dy)) * width +
        Math.min(width - 1, Math.max(0, x + dx))) *
      4
    const to = ((y - y0) * w + x - x0) * 4
    out[to] = data[from]!
    out[to + 1] = data[from + 1]!
    out[to + 2] = data[from + 2]!
    out[to + 3] = (data[from + 3]! * selection[y * width + x]!) / 255
  }
  for (let i = 0; i < full.length; i += 3) {
    const y = full[i]!
    const start = full[i + 1]!
    const end = full[i + 2]!
    // the run's part whose source is inside the picture, and the clamped pixels on either side
    const a = Math.min(end, Math.max(start, -dx))
    const b = Math.max(a, Math.min(end, width - dx))
    const row = (y - y0) * w - x0
    if (a > start) {
      one(start, y)
      pixels.fill(pixels[row + start]!, row + start + 1, row + a)
    }
    const source = Math.min(height - 1, Math.max(0, y + dy)) * width + dx
    if (b > a) out.set(data.subarray((source + a) * 4, (source + b) * 4), (row + a) * 4)
    if (end > b) {
      one(b, y)
      pixels.fill(pixels[row + b]!, row + b + 1, row + end)
    }
  }
  for (const q of partial) one(q % width, Math.floor(q / width))
}
