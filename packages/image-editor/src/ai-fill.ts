// SPDX-License-Identifier: Apache-2.0
// The AI mode of Content-aware fill and the Spot healing brush (docs/spec/image-editor.md,
// Tools › Content-aware fill, AI mode): the page's side. The hole's box with a margin, made
// square, is scaled to the model's 512 × 512, filled by MI-GAN in a worker of its own, and
// scaled back; `fillSelection` then writes only the selected pixels. Loaded on first AI use.
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import { modelFolder, ortFolder } from '@gladoffice/cutout/folder'
import type { AiFillRequest } from './ai-fill.worker'
import type { Picture } from './patchmatch'
import { fillIn, type Fill, type Progress } from './patch'
import type { Pixels } from './pixels'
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

/** the model in a worker of its own; aborting `signal` terminates it (a cancellation) */
const inWorker: RunModel = async (request, onProgress, signal) => {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./ai-fill.worker.ts', import.meta.url), {
    type: 'module',
    name: 'picture-ai-fill',
  })
  const { data } = await runWorkerTask<{ data: Uint8Array }>(worker, request, {
    transfer: [request.image.buffer, request.mask.buffer],
    ...(signal ? { signal } : {}),
    ...(onProgress ? { progress: onProgress } : {}),
    failure: 'AI fill worker failed',
  })
  return data
}

/** a `Fill` (src/patch.ts) by the model: the whole crop, filled where `hole` is set */
export function aiFill(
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
