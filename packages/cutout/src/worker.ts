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
import { downloadBytes, loadFile, readList, type FileSizes } from '@gladoffice/heavy-files'
import {
  openOrt,
  readOrt,
  hasGpu,
  hasNative,
  runtimeBytes,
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

async function openWith(
  backend: Backend,
  folder: string,
  sizes: FileSizes,
  runtime: OrtFolder,
  model: string,
  progress: (loaded: number, total: number) => void,
): Promise<Runtime & { release(): Promise<void> }> {
  // hosts compress the files on the way; the counts are the files' own bytes
  const total =
    downloadBytes(sizes, [model]) + (runtimes.has(backend) ? 0 : runtimeBytes(runtime, backend))
  let loaded = 0
  const onBytes = (count: number) => progress((loaded += count), Math.max(total, loaded))
  const [file, ort] = await Promise.all([
    loadFile(folder, model, sizes, onBytes),
    runtimeFor(backend, runtime, onBytes),
  ])
  const session = await ort.InferenceSession.create(file, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  })
  return {
    backend,
    async run(input, height, width = height) {
      const tensor = new ort.Tensor('float32', input, [1, 3, height, width])
      const output = await session.run({ [session.inputNames[0]!]: tensor })
      return output[session.outputNames[0]!]!.data as Float32Array
    },
    release: () => session.release(),
  }
}

/** whether to try the GPU: a real adapter, until the GPU once failed to run a model here */
let gpu: Promise<boolean> | undefined

async function open(
  { folder, ort }: { folder: string; ort: string },
  progress: (loaded: number, total: number) => void,
  model: string,
) {
  const [sizes, runtime] = await Promise.all([readList(folder), readOrt(ort)])
  return withFallback(
    (backend) => {
      if (backend === 'wasm') gpu = Promise.resolve(false)
      return openWith(backend, folder, sizes, runtime, model, progress)
    },
    await (gpu ??= hasGpu()),
    await hasNative(),
  )
}

const handle = cutoutHandler(open, (reply, transfer) => self.postMessage(reply, { transfer }))
self.onmessage = (event: MessageEvent<WorkerRequest | CancelRequest>) => {
  const type = event.data?.type
  if (type === 'cut' || type === 'upscale' || type === 'cancel') void handle(event.data)
}
