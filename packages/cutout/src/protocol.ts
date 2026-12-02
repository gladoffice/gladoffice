// SPDX-License-Identifier: Apache-2.0
/**
 * The models' worker protocol: the one-click cut-out (docs/spec/editors.md, Remove
 * Background) and Smart Upscale & Enhance (docs/spec/image-editor.md). The page sends the
 * picture's pixels, the worker answers with download progress (and, for an upscale, tiles
 * done) and then the alpha mask or the upscaled picture, or an error. Each model is opened
 * once per worker, on its first request, and kept while it is used: a failed open or run is
 * forgotten (its session released), so the next request tries again, and the sessions are
 * released after a while with no request (`idleMs`). The page cancels an upscale it no
 * longer wants (`cancel`): the tiles stop, and a request queued behind it runs at once.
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

/** Smart Upscale & Enhance: the same picture fields, and the result's scale (1 is Keep size) */
export interface UpscaleRequest extends Omit<CutRequest, 'type'> {
  type: 'upscale'
  scale: Scale
}

/** the page no longer wants request `id` */
export interface CancelRequest {
  type: 'cancel'
  id: number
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
      /** the time the model ran, for the estimate of a larger job */
      ms: number
    }
  | { type: 'error'; id: number; message: string }

/** an opened model: input tensor (1 × 3 × height × width) in, the first output out */
export interface Runtime {
  readonly backend: string
  run(input: Float32Array, height: number, width?: number): Promise<ArrayLike<number>>
  /** frees its session (and the GPU's memory); the runtime is not used after */
  release?(): Promise<void>
}

type OpenRuntime = (
  folders: { folder: string; ort: string },
  progress: (loaded: number, total: number) => void,
  model: string,
) => Promise<Runtime>

type Backend = 'webgpu' | 'wasm'

/**
 * A model's runtime on WebGPU (`gpu`) or WebAssembly that moves to WebAssembly when the GPU
 * cannot open the model or fails to run a tile (a tile larger than the preview's can run out
 * of GPU memory): the GPU session is released and the tile runs again on WebAssembly.
 */
export async function withFallback(
  open: (backend: Backend) => Promise<Runtime & { release(): Promise<void> }>,
  gpu: boolean,
): Promise<Runtime & { release(): Promise<void> }> {
  let current = gpu ? await open('webgpu').catch(() => open('wasm')) : await open('wasm')
  return {
    get backend() {
      return current.backend
    },
    async run(input, height, width) {
      try {
        return await current.run(input, height, width)
      } catch (error) {
        if (current.backend !== 'webgpu') throw error
        await current.release().catch(() => {})
        current = await open('wasm')
        return current.run(input, height, width)
      }
    },
    release: () => current.release(),
  }
}

/**
 * handles requests one after the other, and cancellations at once; `post` sends a reply
 * (with what it may transfer)
 */
export function cutoutHandler(
  open: OpenRuntime,
  post: (reply: CutReply, transfer?: Transferable[]) => void,
  { idleMs = 120_000 }: { idleMs?: number } = {},
): (message: WorkerRequest | CancelRequest) => Promise<void> {
  const models = new Map<string, Promise<Runtime>>()
  const cancelled = new Set<number>()
  let queue = Promise.resolve()
  let waiting = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  const forget = (file: string) => {
    const runtime = models.get(file)
    models.delete(file)
    void runtime?.then((r) => r.release?.()).catch(() => {})
  }
  return (message) => {
    if (message.type === 'cancel') {
      cancelled.add(message.id)
      return Promise.resolve()
    }
    const request = message
    clearTimeout(idle)
    waiting++
    return (queue = queue.then(async () => {
      const { id, width, height, data } = request
      const file = request.type === 'upscale' ? UPSCALE_MODEL_FILE : MODEL_FILE
      try {
        if (cancelled.has(id)) throw new DOMException('cancelled', 'AbortError')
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
            {
              onTiles: (done, total) => post({ type: 'tiles', id, done, total }),
              stop: () => cancelled.has(id),
            },
          )
          post({ type: 'upscaled', id, ...result, backend: model.backend }, [result.data.buffer])
          return
        }
        const output = await model.run(modelInput(pixels), MODEL_SIZE, MODEL_SIZE)
        const mask = subjectMask(output, width, height)
        post({ type: 'mask', id, mask, backend: model.backend }, [mask.buffer])
      } catch (error) {
        // a cancelled request's page no longer listens; a failed model is opened again
        if (!cancelled.has(id)) forget(file)
        post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
      } finally {
        cancelled.delete(id)
        // no request for a while: the sessions go, the next request opens them again
        if (!--waiting)
          idle = setTimeout(() => {
            for (const file of [...models.keys()]) forget(file)
          }, idleMs)
      }
    }))
  }
}
