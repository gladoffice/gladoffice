// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out's worker (docs/spec/editors.md, Remove Background): U²-Net small
 * (fp16 weights) in onnxruntime-web, on WebGPU when the device has a real adapter, else
 * WebAssembly. The model comes from our own origin's versioned folder and the runtime from the
 * build's one runtime folder (docs/spec/architecture.md, Heavy files on use); the model file is
 * data, read only by onnxruntime.
 */
import { downloadBytes, loadFile, readList, type FileSizes } from '@gladoffice/heavy-files'
import {
  hasGpu,
  openOrt,
  readOrt,
  runtimeBytes,
  type Backend,
  type OrtFolder,
} from '@gladoffice/heavy-files/ort'
import { cutoutHandler, MODEL_FILE, type CutRequest, type Runtime } from './protocol'

async function openWith(
  backend: Backend,
  folder: string,
  sizes: FileSizes,
  runtime: OrtFolder,
  progress: (loaded: number, total: number) => void,
): Promise<Runtime> {
  // hosts compress the files on the way; the counts are the files' own bytes
  const total = downloadBytes(sizes, [MODEL_FILE]) + runtimeBytes(runtime, backend)
  let loaded = 0
  const onBytes = (count: number) => progress((loaded += count), Math.max(total, loaded))
  const [model, ort] = await Promise.all([
    loadFile(folder, MODEL_FILE, sizes, onBytes),
    openOrt(runtime, backend, onBytes),
  ])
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

async function open(
  { folder, ort }: { folder: string; ort: string },
  progress: (loaded: number, total: number) => void,
) {
  const [sizes, runtime] = await Promise.all([readList(folder), readOrt(ort)])
  if (await hasGpu()) {
    try {
      return await openWith('webgpu', folder, sizes, runtime, progress)
    } catch {
      // a GPU the runtime cannot use: WebAssembly instead
    }
  }
  return openWith('wasm', folder, sizes, runtime, progress)
}

const handle = cutoutHandler(open, (reply, transfer) => self.postMessage(reply, { transfer }))
self.onmessage = (event: MessageEvent<CutRequest>) => {
  if (event.data?.type === 'cut') void handle(event.data)
}
