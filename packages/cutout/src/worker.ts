// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out's worker (docs/spec/editors.md, Remove Background): U²-Net small
 * (fp16 weights) in onnxruntime-web, on WebGPU when the device has a real adapter, else
 * WebAssembly. Model and runtime come from our own origin's versioned folder
 * (docs/spec/architecture.md, Heavy files on use); the model file is data, read only by
 * onnxruntime.
 */
import type * as Ort from 'onnxruntime-web'
import {
  cutoutHandler,
  download,
  LIST_FILE,
  MODEL_FILE,
  pieceUrls,
  RUNTIMES,
  type CutRequest,
  type FileSizes,
  type Runtime,
} from './protocol'

type Backend = keyof typeof RUNTIMES

/** a hardware WebGPU adapter; a software fallback is slower than WebAssembly */
async function hasGpu(): Promise<boolean> {
  const gpu = (
    navigator as Navigator & {
      gpu?: { requestAdapter(): Promise<{ info?: { isFallbackAdapter?: boolean } } | null> }
    }
  ).gpu
  if (!gpu) return false
  try {
    const adapter = await gpu.requestAdapter()
    return Boolean(adapter && !adapter.info?.isFallbackAdapter)
  } catch {
    return false
  }
}

async function openWith(
  backend: Backend,
  folder: string,
  sizes: FileSizes,
  progress: (loaded: number, total: number) => void,
): Promise<Runtime> {
  // hosts compress the files on the way; the counts are the files' own bytes
  const { script, binary } = RUNTIMES[backend]
  const sum = (name: string) => (sizes[name] ?? [0]).reduce((n, s) => n + s, 0)
  const total = sum(MODEL_FILE) + sum(binary)
  let loaded = 0
  const onBytes = (count: number) => progress((loaded += count), Math.max(total, loaded))
  const [model, wasm] = await Promise.all([
    download(pieceUrls(folder, MODEL_FILE, sizes), onBytes),
    download(pieceUrls(folder, binary, sizes), onBytes),
  ])
  const ort = (await import(/* @vite-ignore */ folder + script)) as typeof Ort
  ort.env.wasm.wasmPaths = folder
  ort.env.wasm.wasmBinary = wasm
  ort.env.wasm.proxy = false
  const session = await ort.InferenceSession.create(model, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  })
  return {
    backend,
    async run(input, size) {
      const tensor = new ort.Tensor('float32', input, [1, 3, size, size])
      const output = await session.run({ [session.inputNames[0]!]: tensor })
      return output[session.outputNames[0]!]!.data as Float32Array
    },
  }
}

async function open(folder: string, progress: (loaded: number, total: number) => void) {
  const sizes = JSON.parse(
    new TextDecoder().decode(await download([folder + LIST_FILE], () => {})),
  ) as FileSizes
  if (await hasGpu()) {
    try {
      return await openWith('webgpu', folder, sizes, progress)
    } catch {
      // a GPU the runtime cannot use: WebAssembly instead
    }
  }
  return openWith('wasm', folder, sizes, progress)
}

const handle = cutoutHandler(open, (reply, transfer) => self.postMessage(reply, { transfer }))
self.onmessage = (event: MessageEvent<CutRequest>) => {
  if (event.data?.type === 'cut') void handle(event.data)
}
