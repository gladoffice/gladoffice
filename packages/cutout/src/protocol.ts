// SPDX-License-Identifier: Apache-2.0
/**
 * The models' worker protocol: the one-click cut-out (docs/spec/editors.md, Remove
 * Background) and AI Upscale & Enhance (docs/spec/image-editor.md). The page sends the
 * picture's pixels, the worker answers with download progress (and, for an upscale, tiles
 * done) and then the alpha mask or the upscaled picture, or an error. Each model is opened
 * once per worker, on its first request, and kept; a failed open is forgotten, so the next
 * request tries again.
 */
import type { Pixels } from './colour'
import { MODEL_FILE, UPSCALE_MODEL_FILE } from './folder'
import { MODEL_SIZE, modelInput, subjectMask } from './mask'
import { upscaleTiles, type Scale } from './upscale-tiles'

/** the models, in the versioned folder (docs/spec/architecture.md, Heavy files on use) */
export { INPAINT_MODEL_FILE, MODEL_FILE, UPSCALE_MODEL_FILE } from './folder'

export interface CutRequest {
  type: 'cut'
  id: number
  /** absolute URL of the versioned folder with the models, ending in `/` */
  folder: string
  /** absolute URL of the onnxruntime-web runtime's folder (`@gladoffice/heavy-files/ort`) */
  ort: string
  width: number
  height: number
  data: Uint8ClampedArray
}

/** AI Upscale & Enhance: the same picture fields, and the result's scale (1 is Keep size) */
export interface UpscaleRequest extends Omit<CutRequest, 'type'> {
  type: 'upscale'
  scale: Scale
}

export type WorkerRequest = CutRequest | UpscaleRequest

/** every reply of the worker */
export type CutReply =
  | { type: 'progress'; id: number; loaded: number; total: number }
  | { type: 'tiles'; id: number; done: number; total: number }
  | { type: 'mask'; id: number; mask: Uint8ClampedArray; backend: string }
  | {
      type: 'upscaled'
      id: number
      width: number
      height: number
      data: Uint8ClampedArray
      backend: string
    }
  | { type: 'error'; id: number; message: string }

/** an opened model: input tensor (1 × 3 × height × width) in, the first output out */
export interface Runtime {
  backend: string
  run(input: Float32Array, height: number, width?: number): Promise<ArrayLike<number>>
}

type OpenRuntime = (
  folders: { folder: string; ort: string },
  progress: (loaded: number, total: number) => void,
  model: string,
) => Promise<Runtime>

/** handles requests one after the other; `post` sends a reply (with what it may transfer) */
export function cutoutHandler(
  open: OpenRuntime,
  post: (reply: CutReply, transfer?: Transferable[]) => void,
): (request: WorkerRequest) => Promise<void> {
  const models = new Map<string, Promise<Runtime>>()
  let queue = Promise.resolve()
  return (request) =>
    (queue = queue.then(async () => {
      const { id, width, height, data } = request
      const file = request.type === 'upscale' ? UPSCALE_MODEL_FILE : MODEL_FILE
      try {
        let runtime = models.get(file)
        if (!runtime) {
          runtime = open(
            { folder: request.folder, ort: request.ort },
            (loaded, total) => post({ type: 'progress', id, loaded, total }),
            file,
          )
          models.set(file, runtime)
        }
        const model = await runtime
        const pixels: Pixels = { width, height, data }
        if (request.type === 'upscale') {
          const result = await upscaleTiles(
            (input, h, w) => model.run(input, h, w),
            pixels,
            request.scale,
            (done, total) => post({ type: 'tiles', id, done, total }),
          )
          post({ type: 'upscaled', id, ...result, backend: model.backend }, [result.data.buffer])
          return
        }
        const output = await model.run(modelInput(pixels), MODEL_SIZE, MODEL_SIZE)
        const mask = subjectMask(output, width, height)
        post({ type: 'mask', id, mask, backend: model.backend }, [mask.buffer])
      } catch (error) {
        models.delete(file)
        post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
      }
    }))
}
