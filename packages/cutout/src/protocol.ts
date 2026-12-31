// SPDX-License-Identifier: Apache-2.0
/**
 * The models' worker protocol: the one-click cut-out (docs/spec/editors.md, Remove
 * Background) and Smart Upscale & Enhance (docs/spec/image-editor.md). The page sends the
 * picture's pixels, the worker answers with download progress (and, for an upscale, tiles
 * done) and then the alpha mask or the upscaled picture, or an error. Each model is opened
 * once per worker, on its first request: a failed open or run is forgotten (its session
 * released), so the next request tries again; the page ends the worker after a while with no
 * request (src/channel.ts). The page cancels an upscale it no longer wants (`cancel`): the
 * tiles stop, and a request queued behind it runs at once.
 */
import { nativeFirst, type Backend } from '@gladoffice/heavy-files/ort'
import { COLORIZE_SIZE, mergeChroma } from './colorize'
import type { Pixels } from './colour'
import { COLORIZE_MODEL_FILE, LARGER_CUTOUT_FILE, MODEL_FILE } from './folder'
import { LARGER_SIZE, MODEL_SIZE, modelInput, subjectMask } from './mask'
import {
  tilePlan,
  TILE_MODELS,
  upscaleTiles,
  type RunBytes,
  type Scale,
  type TileModelName,
} from './upscale-tiles'

/** the models, in the versioned folder (docs/spec/architecture.md, Heavy files on use) */
export { COLORIZE_MODEL_FILE, DENOISE_MODEL_FILE, UPSCALE_MODEL_FILE } from './folder'

export interface CutRequest {
  type: 'cut'
  id: number
  /** absolute URL of the versioned folder with the models, ending in `/` */
  folder: string
  /** absolute URL of the onnxruntime-web runtime's folder (`@gladoffice/heavy-files/ort`) */
  ort: string
  /** absolute URL the models downloaded on their own are at (`modelsSite`, src/folder.ts) */
  site?: string
  width: number
  height: number
  data: Uint8ClampedArray
  /** by the desktop app's larger model (docs/spec/desktop.md, Larger AI models) */
  larger?: boolean
}

/**
 * A tiled model's job (Smart Upscale & Enhance, Smart Denoise): the same picture fields, the
 * model (the upscaler when left out) and the result's scale (1 is Keep size; the denoiser's
 * only one)
 */
export interface UpscaleRequest extends Omit<CutRequest, 'type' | 'larger'> {
  type: 'upscale'
  model?: TileModelName
  scale: Scale
}

/**
 * Colorize: the model's input, made on the page (`colorizeInput`, 3 × 512 × 512), so the layer
 * is not copied here; one pass answers the picture's a*b*
 */
export interface ColorizeRequest extends Pick<CutRequest, 'id' | 'folder' | 'ort' | 'site'> {
  type: 'colorize'
  input: Float32Array
}

/** Colorize's Apply: the picture's fields and the model's a*b* at `strength`; answers the RGBA */
export interface MergeRequest extends Omit<CutRequest, 'type' | 'larger'> {
  type: 'merge'
  ab: Float32Array
  strength: number
}

/** the page no longer wants request `id` */
export interface CancelRequest {
  type: 'cancel'
  id: number
}

export type WorkerRequest = CutRequest | UpscaleRequest | ColorizeRequest | MergeRequest

/** the model file a request runs (a merge runs none: the cut-out's folder serves) */
function requestFile(request: {
  type: WorkerRequest['type']
  model?: TileModelName
  larger?: boolean
}) {
  if (request.type === 'upscale') return TILE_MODELS[request.model ?? 'upscale'].file
  if (request.type === 'colorize') return COLORIZE_MODEL_FILE
  return request.larger ? LARGER_CUTOUT_FILE : MODEL_FILE
}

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
  | {
      type: 'colorized'
      id: number
      /** 2 × 512 × 512: a* then b* (src/colorize.ts) */
      ab: Float32Array
      backend: string
      ms: number
    }
  | { type: 'merged'; id: number; data: Uint8ClampedArray }
  | { type: 'error'; id: number; message: string }

/** an opened model: input tensor (1 × 3 × height × width) in, the first output out */
export interface Runtime {
  readonly backend: string
  run(input: Float32Array, height: number, width?: number): Promise<ArrayLike<number>>
  /** a tile in and out as bytes, where the runtime takes them (`RunBytes`, src/upscale-tiles.ts) */
  runBytes?: RunBytes
  /** frees its session (and the GPU's memory); the runtime is not used after */
  release?(): Promise<void>
}

type OpenRuntime = (
  folders: { folder: string; ort: string; site?: string },
  progress: (loaded: number, total: number) => void,
  model: string,
) => Promise<Runtime>

/**
 * A model's runtime on the desktop app's native ONNX Runtime (`native`), WebGPU (`gpu`) or
 * WebAssembly. When one cannot open the model or fails to run a tile (a tile larger than the
 * preview's can run out of GPU memory), the session is released and the next path runs it:
 * native → WebGPU (with a real adapter) → WebAssembly. `gpuFailed` hears only WebGPU's own
 * failures, so a native failure never turns WebGPU off. Without `wasm` the model runs on a GPU
 * or fails (the larger models, which would take many minutes there).
 */
export async function withFallback(
  open: (backend: Backend) => Promise<Runtime & { release(): Promise<void> }>,
  gpu: boolean,
  native = false,
  gpuFailed: () => void = () => {},
  wasm = true,
): Promise<Runtime & { release(): Promise<void> }> {
  const noGpu = () => {
    gpu = false
    gpuFailed()
  }
  const last = async () => {
    if (!wasm) throw new Error('No GPU here runs this model')
    return open('wasm')
  }
  const web = () =>
    gpu
      ? open('webgpu').catch(() => {
          noGpu()
          return last()
        })
      : last()
  let current = await nativeFirst(native, () => open('native'), web)
  const next = async (error: unknown) => {
    const failed = current.backend
    if (failed === 'wasm') throw error
    await current.release().catch(() => {})
    if (failed === 'webgpu') noGpu()
    current = await web()
  }
  const run: Runtime['run'] = async (input, height, width) => {
    try {
      return await current.run(input, height, width)
    } catch (error) {
      await next(error)
      return run(input, height, width)
    }
  }
  const runBytes: RunBytes = async (input, height, width, block) => {
    try {
      return (await current.runBytes?.(input, height, width, block)) ?? null
    } catch (error) {
      await next(error)
      return runBytes(input, height, width, block)
    }
  }
  return {
    get backend() {
      return current.backend
    },
    run,
    runBytes,
    release: () => current.release(),
  }
}

/**
 * Handles requests one after the other, and cancellations at once; `post` sends a reply
 * (with what it may transfer). A long upscale (more than one tile) yields after each tile:
 * the short requests that came meanwhile (a cut-out, a dialog's one-tile preview) run before
 * its next tile, so Remove background or Select subject never waits for a whole job.
 */
export function cutoutHandler(
  open: OpenRuntime,
  post: (reply: CutReply, transfer?: Transferable[]) => void,
): (message: WorkerRequest | CancelRequest) => Promise<void> {
  const models = new Map<string, Promise<Runtime>>()
  /** the runtimes that ran once: their first run (a GPU's shader compile) is behind them */
  const warm = new WeakSet<Runtime>()
  const cancelled = new Set<number>()
  const short: (() => Promise<void>)[] = []
  const long: (() => Promise<void>)[] = []
  let busy = false
  const forget = (file: string) => {
    const runtime = models.get(file)
    models.delete(file)
    void runtime?.then((r) => r.release?.()).catch(() => {})
  }
  /**
   * the short requests waiting, now: first a turn of the worker's event loop, so the messages
   * that came while a tile ran (WebAssembly runs it synchronously) are read, cancels among them
   */
  const runShort = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    for (let job = short.shift(); job; job = short.shift()) await job()
  }
  const pump = async () => {
    if (busy) return
    busy = true
    try {
      for (let job = short.shift() ?? long.shift(); job; job = short.shift() ?? long.shift())
        await job()
    } finally {
      busy = false
    }
  }

  async function handle(request: WorkerRequest, between: () => Promise<void>) {
    const { id } = request
    if (request.type === 'merge') {
      // no model: the page's main thread would stall seconds on a large layer
      try {
        const data = mergeChroma(request, request.ab, request.strength)
        post({ type: 'merged', id, data }, [data.buffer])
      } catch (error) {
        post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    const file = requestFile(request)
    try {
      if (cancelled.has(id)) throw new DOMException('cancelled', 'AbortError')
      let runtime = models.get(file)
      if (!runtime) {
        runtime = open(
          { folder: request.folder, ort: request.ort, ...(request.site && { site: request.site }) },
          (loaded, total) => post({ type: 'progress', id, loaded, total }),
          file,
        )
        models.set(file, runtime)
      }
      const model = await runtime
      if (request.type === 'colorize') {
        const start = performance.now()
        try {
          // a long download: the page may have given up meanwhile
          if (cancelled.has(id)) throw new DOMException('cancelled', 'AbortError')
          const output = await model.run(request.input, COLORIZE_SIZE, COLORIZE_SIZE)
          const ab = Float32Array.from(output)
          const ms = performance.now() - start
          post({ type: 'colorized', id, ab, backend: model.backend, ms }, [ab.buffer])
        } finally {
          // it runs once a dialog: its weights (about 220 MB) need not wait for the idle end
          forget(file)
        }
        return
      }
      if (cancelled.has(id)) throw new DOMException('cancelled', 'AbortError')
      const { width, height, data } = request
      const pixels: Pixels = { width, height, data }
      if (request.type === 'upscale') {
        const result = await upscaleTiles(
          (input, h, w) => model.run(input, h, w),
          pixels,
          request.scale,
          {
            ...(request.model && { model: request.model }),
            onTiles: (done, total) => post({ type: 'tiles', id, done, total }),
            stop: () => cancelled.has(id),
            between,
            warm: warm.has(model),
            ...(model.runBytes && { runBytes: model.runBytes }),
          },
        )
        warm.add(model)
        post({ type: 'upscaled', id, ...result, backend: model.backend }, [result.data.buffer])
        return
      }
      const size = request.larger ? LARGER_SIZE : MODEL_SIZE
      const input = modelInput(pixels, size, request.larger ? 255 : undefined)
      const output = await model.run(input, size, size)
      warm.add(model)
      const mask = subjectMask(output, width, height, size, !request.larger)
      post({ type: 'mask', id, mask, backend: model.backend }, [mask.buffer])
    } catch (error) {
      // a cancelled request's page no longer listens; a failed model is opened again
      if (!cancelled.has(id)) forget(file)
      post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
    } finally {
      cancelled.delete(id)
    }
  }

  return (message) => {
    if (message.type === 'cancel') {
      cancelled.add(message.id)
      return Promise.resolve()
    }
    const request = message
    // a colorize is one pass, which cannot yield anyway, and its dialog waits for it; a merge
    // is Colorize's Apply, which the editor waits for
    const isShort =
      request.type !== 'upscale' || tilePlan(request.width, request.height).length === 1
    return new Promise<void>((resolve) => {
      const job = () => handle(request, isShort ? async () => {} : runShort).then(resolve)
      ;(isShort ? short : long).push(job)
      void pump()
    })
  }
}
