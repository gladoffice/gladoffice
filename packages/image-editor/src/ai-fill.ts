// SPDX-License-Identifier: Apache-2.0
// The AI mode of Content-aware fill and the Spot healing brush (docs/spec/image-editor.md,
// Tools › Content-aware fill, AI mode): the page's side. The hole's box with a margin, made
// square, is scaled to the model's 512 × 512, filled by MI-GAN in a worker kept for a while, and
// scaled back; `fillSelection` then writes only the selected pixels. Loaded on first AI use.
import { abortError, untilAborted } from '@gladoffice/platform/worker-task'
import { modelFolder, ortFolder } from '@gladoffice/cutout/folder'
import { serveNativeOnnx } from '@gladoffice/heavy-files/native-page'
import type { AiFillRequest } from './ai-fill.worker'
import type { Picture } from './patchmatch'
import { fillIn, type Fill, type Progress } from './patch'
import type { Pixels } from './pixels'
import { bounds } from './selection'
import { resizePixels } from './size/resize'

/** the model's side */
export const AI_SIZE = 512
/** the least context round the hole, in picture pixels */
export const AI_MARGIN = 128

type Box = [number, number, number, number]

/**
 * the box the model reads: the hole's box grown by max(AI_MARGIN, half its longer side),
 * then its shorter side grown to the longer one where the picture allows, so the scaling
 * to the model's square keeps shapes
 */
export function aiRegion(hole: Uint8Array, width: number, height: number): Box | null {
  const found = bounds(hole, width, height)
  if (!found) return null
  const [x0, y0, x1, y1] = [found[0], found[1], found[2] - 1, found[3] - 1]
  const m = Math.max(AI_MARGIN, Math.ceil(Math.max(x1 - x0 + 1, y1 - y0 + 1) / 2))
  let box: Box = [x0 - m, y0 - m, x1 + 1 + m, y1 + 1 + m]
  const side = Math.max(box[2] - box[0], box[3] - box[1])
  /** grows [a, b) to `side`, evenly, kept inside [0, size) */
  const grow = (a: number, b: number, size: number): [number, number] => {
    const want = Math.min(side, size)
    let from = Math.round((a + b - want) / 2)
    from = Math.max(0, Math.min(size - want, from))
    return [from, from + want]
  }
  const [bx0, bx1] = grow(box[0], box[2], width)
  const [by0, by1] = grow(box[1], box[3], height)
  box = [bx0, by0, bx1, by1]
  return box
}

/**
 * the hole at the model's size, in its convention (0: fill, 255: keep): a model pixel is
 * part of the hole when any picture pixel under it is, grown by one pixel so the scaling
 * back never mixes the removed object into the fill
 */
export function modelMask(hole: Uint8Array, w: number, h: number, size = AI_SIZE): Uint8Array {
  const inHole = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    const ya = Math.floor((y * h) / size)
    const yb = Math.max(ya + 1, Math.ceil(((y + 1) * h) / size))
    for (let x = 0; x < size; x++) {
      const xa = Math.floor((x * w) / size)
      const xb = Math.max(xa + 1, Math.ceil(((x + 1) * w) / size))
      let any = 0
      for (let sy = ya; sy < yb && !any; sy++)
        for (let sx = xa; sx < xb; sx++)
          if (hole[sy * w + sx]) {
            any = 1
            break
          }
      inHole[y * size + x] = any
    }
  }
  const mask = new Uint8Array(size * size).fill(255)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!inHole[y * size + x]) continue
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && ny >= 0 && nx < size && ny < size) mask[ny * size + nx] = 0
        }
    }
  return mask
}

/** the picture's RGB at the model's size, planar (3 × size × size) */
export function modelImage(picture: Picture, size = AI_SIZE): Uint8Array {
  const rgba = resizePixels(picture, size, size).data
  const planar = new Uint8Array(3 * size * size)
  for (let q = 0; q < size * size; q++)
    for (let c = 0; c < 3; c++) planar[c * size * size + q] = rgba[q * 4 + c]!
  return planar
}

/** the model's planar RGB answer at the picture's size, with the picture's own alpha */
export function fromModel(
  result: ArrayLike<number>,
  picture: Picture,
  size = AI_SIZE,
): Uint8ClampedArray {
  const answer = new Uint8ClampedArray(size * size * 4)
  for (let q = 0; q < size * size; q++) {
    for (let c = 0; c < 3; c++) answer[q * 4 + c] = result[c * size * size + q]!
    answer[q * 4 + 3] = 255
  }
  const out = resizePixels(
    { width: size, height: size, data: answer },
    picture.width,
    picture.height,
  ).data
  for (let q = 0; q < picture.width * picture.height; q++) out[q * 4 + 3] = picture.data[q * 4 + 3]!
  return out
}

/** runs the model on a request: the worker, or a stand-in in tests */
export type RunModel = (
  request: AiFillRequest,
  onProgress?: Progress,
  signal?: AbortSignal,
) => Promise<Uint8Array>

/** how long the worker and its model stay after a fill (Off the page: the Spot healing brush's next stroke) */
export const AI_KEEP_MS = 60_000

/** the kept worker, and the timer that lets it go */
let kept: { worker: Worker; timer: ReturnType<typeof setTimeout> | undefined } | null = null

function letGo(): void {
  if (!kept) return
  clearTimeout(kept.timer)
  kept.worker.terminate()
  kept = null
}

/**
 * The model in its worker, kept for AI_KEEP_MS after the fill with its model open (the
 * cut-out's pattern, packages/cutout/src/client.ts). Aborting `signal` terminates it (a
 * cancellation); so does a failure. The worker is shared by every Picture tab, and its
 * replies carry no request id: fills queue, one in the worker at a time.
 */
let queue: Promise<unknown> = Promise.resolve()
const inWorker: RunModel = (request, onProgress, signal) => {
  const turn = queue.then(() => runOne(request, onProgress, signal))
  queue = turn.catch(() => undefined)
  // a fill cancelled while it waits ends now; its turn then throws without running
  return untilAborted(turn, signal)
}

const runOne: RunModel = (request, onProgress, signal) => {
  signal?.throwIfAborted()
  if (kept) clearTimeout(kept.timer)
  else {
    kept = {
      worker: new Worker(new URL('./ai-fill.worker.ts', import.meta.url), {
        type: 'module',
        name: 'picture-ai-fill',
      }),
      timer: undefined,
    }
    serveNativeOnnx(kept.worker)
  }
  const { worker } = kept
  return new Promise<Uint8Array>((resolve, reject) => {
    const end = (settle: () => void, keep: boolean) => {
      signal?.removeEventListener('abort', onAbort)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      if (keep && kept?.worker === worker) kept.timer = setTimeout(letGo, AI_KEEP_MS)
      else if (kept?.worker === worker) letGo()
      settle()
    }
    const onAbort = () => end(() => reject(signal!.reason ?? abortError()), false)
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (
      event: MessageEvent<{ progress?: number; data?: Uint8Array; error?: string }>,
    ) => {
      const reply = event.data
      if (typeof reply.progress === 'number') return onProgress?.(reply.progress)
      if (typeof reply.error === 'string') return end(() => reject(new Error(reply.error)), false)
      end(() => resolve(reply.data!), true)
    }
    worker.onerror = (event) =>
      end(() => reject(new Error(event.message || 'AI fill worker failed')), false)
    worker.onmessageerror = () => end(() => reject(new Error('AI fill worker failed')), false)
    worker.postMessage(request, [request.image.buffer, request.mask.buffer])
  })
}

/** a `Fill` (src/patch.ts) by the model: the whole crop, filled where `hole` is set */
function aiFill(
  run: RunModel = inWorker,
  folders: () => { folder: string; ort: string } = () => ({
    folder: modelFolder(),
    ort: ortFolder(),
  }),
): Fill {
  return async (picture, hole, onProgress, signal) => {
    const request: AiFillRequest = {
      ...folders(),
      size: AI_SIZE,
      image: modelImage(picture),
      mask: modelMask(hole, picture.width, picture.height),
    }
    const result = await run(request, onProgress, signal)
    signal?.throwIfAborted()
    return fromModel(result, picture)
  }
}

/** Remove Scratches & Dust's Smart fill: the cell each model window writes, and its context round it */
export const MARK_CELL = 384
const MARK_CONTEXT = (AI_SIZE - MARK_CELL) / 2

/**
 * Remove Scratches & Dust's Smart fill (docs/spec/image-editor.md, Blur Background and Remove
 * Scratches & Dust): the marks of `mask` (1) in `p`, in place, by the model at full size. Each
 * cell of MARK_CELL px that holds marks goes to the model in the window of its side round it;
 * every mark in the window is hole to the model (a mark it saw would carry on into the fill),
 * but only the cell's are written.
 */
export async function fillMarksByAi(
  p: Pixels,
  mask: Uint8Array,
  run?: RunModel,
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<void> {
  const { width: w, height: h } = p
  const cells: [number, number][] = []
  for (let cy = 0; cy < h; cy += MARK_CELL)
    for (let cx = 0; cx < w; cx += MARK_CELL) {
      let any = false
      for (let y = cy; y < Math.min(h, cy + MARK_CELL) && !any; y++)
        any = mask.subarray(y * w + cx, y * w + Math.min(w, cx + MARK_CELL)).includes(1)
      if (any) cells.push([cx, cy])
    }
  const fill = aiFill(run)
  const at = (c: number, size: number) => Math.max(0, Math.min(size - AI_SIZE, c - MARK_CONTEXT))
  // a picture narrower or lower than the window is mirrored out to it, never scaled
  const mirror = (v: number, size: number) => {
    const m = v % (2 * size)
    return m < size ? m : 2 * size - 1 - m
  }
  const S = AI_SIZE
  for (const [i, [cx, cy]] of cells.entries()) {
    const [x0, y0] = [at(cx, w), at(cy, h)]
    const [bw, bh] = [Math.min(w - x0, S), Math.min(h - y0, S)]
    const data = new Uint8ClampedArray(S * S * 4)
    const hole = new Uint8Array(S * S)
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const from = (y0 + mirror(y, bh)) * w + x0 + mirror(x, bw)
        data.set(p.data.subarray(from * 4, from * 4 + 4), (y * S + x) * 4)
        hole[y * S + x] = mask[from]!
      }
    const share = (s: number) => onProgress?.((i + s) / cells.length)
    const out = await fill({ width: S, height: S, data }, hole, share, signal)
    for (let y = cy; y < Math.min(h, cy + MARK_CELL); y++)
      for (let x = cx; x < Math.min(w, cx + MARK_CELL); x++) {
        if (!mask[y * w + x]) continue
        const from = ((y - y0) * S + x - x0) * 4
        p.data.set(out.subarray(from, from + 4), (y * w + x) * 4)
      }
    share(1)
  }
  onProgress?.(1)
}

/**
 * Content-aware fill and the Spot healing brush in AI mode: the selected pixels of `p` (in
 * place) filled by the model from the square round them; only they change, mixed in by the
 * selection's value. False when nothing is selected.
 */
export function fillByAi(
  p: Pixels,
  mask: Uint8Array,
  run?: RunModel,
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<boolean> {
  return fillIn(p, mask, aiRegion(mask, p.width, p.height), aiFill(run), onProgress, signal)
}
