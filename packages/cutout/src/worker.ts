// SPDX-License-Identifier: Apache-2.0
/**
 * The models' worker: the one-click cut-out (docs/spec/editors.md, Remove Background; U²-Net
 * small) and Smart Upscale & Enhance (docs/spec/image-editor.md; Real-ESRGAN general x4v3), fp16
 * weights in one onnxruntime-web, on WebGPU when the device has a real adapter, else
 * WebAssembly; the desktop app's native ONNX Runtime first (docs/spec/native-compute.md). The
 * models come from our own origin's versioned folder and the runtime from the build's one
 * runtime folder (docs/spec/architecture.md, Heavy files on use), opened once for both models;
 * a model file is data, read only by onnxruntime.
 */
import {
  downloadBytes,
  loadFile,
  loadVerified,
  MODELS_CACHE,
  readDownloads,
  readList,
} from '@gladoffice/heavy-files'
import { APP_DOWNLOADS } from './folder'
import {
  openOrt,
  readOrt,
  hasGpu,
  hasNative,
  nativeTakesUnorm8,
  runtimeBytes,
  type NativeRunOptions,
  type Backend,
  type OrtFolder,
} from '@gladoffice/heavy-files/ort'
import {
  cutoutHandler,
  withFallback,
  type CancelRequest,
  type Runtime,
  type WorkerRequest,
} from './protocol'

type Ort = Awaited<ReturnType<typeof openOrt>>

/** each backend's runtime, opened once for both models (a failed open is forgotten) */
const runtimes = new Map<Backend, Promise<Ort>>()

function runtimeFor(
  backend: Backend,
  folder: OrtFolder,
  onBytes: (count: number) => void,
): Promise<Ort> {
  let opening = runtimes.get(backend)
  if (!opening) {
    opening = openOrt(folder, backend, onBytes)
    runtimes.set(backend, opening)
    opening.catch(() => runtimes.delete(backend))
  }
  return opening
}

/** a model's bytes and how many it downloads at most */
interface ModelSource {
  bytes: number
  load(onBytes: (count: number) => void): Promise<Uint8Array>
}

async function openWith(
  backend: Backend,
  source: ModelSource,
  runtime: OrtFolder,
  progress: (loaded: number, total: number) => void,
): Promise<Runtime & { release(): Promise<void> }> {
  // hosts compress the files on the way; the counts are the files' own bytes
  const total = source.bytes + (runtimes.has(backend) ? 0 : runtimeBytes(runtime, backend))
  let loaded = 0
  const onBytes = (count: number) => progress((loaded += count), Math.max(total, loaded))
  const [file, ort] = await Promise.all([
    source.load(onBytes),
    runtimeFor(backend, runtime, onBytes),
  ])
  const session = await ort.InferenceSession.create(file, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  })
  const once = async (tensor: Ort['Tensor']['prototype'], options?: NativeRunOptions) => {
    const output = await session.run({ [session.inputNames[0]!]: tensor }, options as never)
    return output[session.outputNames[0]!]!.data
  }
  const bytes = backend === 'native' && (await nativeTakesUnorm8())
  return {
    backend,
    run: async (input, height, width = height) =>
      (await once(new ort.Tensor('float32', input, [1, 3, height, width]))) as Float32Array,
    // the app turns pixels to and from float32 itself: a quarter of the bytes cross the IPC
    // (native-compute.md, Commands)
    ...(bytes && {
      runBytes: async (input: Uint8Array, height: number, width: number, block: number) =>
        (await once(new ort.Tensor('uint8', input, [1, 3, height, width]), {
          unorm8: block,
        })) as Uint8Array,
    }),
    release: () => session.release(),
  }
}

/** whether to try the GPU: a real adapter, until the GPU once failed to run a model here */
let gpu: Promise<boolean> | undefined

/**
 * where `model` comes from: the build's folder, or, for a model downloaded on its own, our
 * site's URL of its content, each piece checked against the build's own list and kept
 * (docs/spec/desktop.md, What the app carries)
 */
async function sourceOf(folder: string, site: string, model: string): Promise<ModelSource> {
  if (APP_DOWNLOADS.includes(model) || model.startsWith('larger/')) {
    const pieces = (await readDownloads(folder))[model]
    if (!pieces) throw new Error(`Cannot load ${model}: the build does not list it`)
    const store = await globalThis.caches?.open(MODELS_CACHE).catch(() => undefined)
    return {
      bytes: pieces.reduce((n, p) => n + p.size, 0),
      load: (onBytes) => loadVerified(pieces, site, store, onBytes),
    }
  }
  const sizes = await readList(folder)
  return {
    bytes: downloadBytes(sizes, [model]),
    load: (onBytes) => loadFile(folder, model, sizes, onBytes),
  }
}

async function open(
  { folder, ort, site = folder }: { folder: string; ort: string; site?: string },
  progress: (loaded: number, total: number) => void,
  model: string,
) {
  const [source, runtime] = await Promise.all([sourceOf(folder, site, model), readOrt(ort)])
  const larger = model.startsWith('larger/')
  return withFallback(
    (backend) => openWith(backend, source, runtime, progress),
    await (gpu ??= hasGpu()),
    await hasNative(),
    // a GPU too small for a larger model still runs the others
    larger ? undefined : () => (gpu = Promise.resolve(false)),
    !larger,
  )
}

const handle = cutoutHandler(open, (reply, transfer) => self.postMessage(reply, { transfer }))
self.onmessage = (event: MessageEvent<WorkerRequest | CancelRequest>) => {
  const type = event.data?.type
  // a merge too: Colorize's Apply waits for it
  if (type && ['cut', 'upscale', 'colorize', 'merge', 'cancel'].includes(type))
    void handle(event.data)
}
