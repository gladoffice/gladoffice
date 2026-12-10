// SPDX-License-Identifier: Apache-2.0
/**
 * The one onnxruntime-web runtime of the build (docs/spec/architecture.md, Heavy files on use):
 * its folder (`ort/<hash>/`) holds each backend's script, WebAssembly glue and binary, shared by
 * Remove Background and speech. A worker opens the runtime from there: WebGPU when the device
 * has a real adapter, else WebAssembly. In the desktop app the native ONNX Runtime comes first
 * (`native`, docs/spec/native-compute.md, ONNX), and any failure there falls back to these.
 */
import type * as Ort from 'onnxruntime-web'
import { downloadBytes, loadFile, readList, type Fetching, type FileSizes } from './download'
import { withNativeFallback } from '@gladoffice/platform/native-compute'
import { hasNative, invokeViaPage, nativeOrt } from './native-onnx'

export { hasNative } from './native-onnx'

/** each backend's runtime: its script and the WebAssembly binary it loads */
export const RUNTIMES = {
  webgpu: { script: 'ort.webgpu.min.mjs', binary: 'ort-wasm-simd-threaded.asyncify.wasm' },
  wasm: { script: 'ort.wasm.min.mjs', binary: 'ort-wasm-simd-threaded.wasm' },
} as const
/** `native` downloads nothing: the desktop app carries its runtime */
export type Backend = keyof typeof RUNTIMES | 'native'

/** the script's WebAssembly glue, beside it in the folder */
export const glueOf = (binary: string) => binary.replace(/\.wasm$/, '.mjs')

/** a hardware WebGPU adapter; a software fallback is slower than WebAssembly */
export async function hasGpu(): Promise<boolean> {
  const gpu = (
    globalThis.navigator as Navigator & {
      gpu?: { requestAdapter(): Promise<{ info?: { isFallbackAdapter?: boolean } } | null> }
    }
  )?.gpu
  if (!gpu) return false
  try {
    const adapter = await gpu.requestAdapter()
    return Boolean(adapter && !adapter.info?.isFallbackAdapter)
  } catch {
    return false
  }
}

/** `native` (`useNative`) first, logging its failure once, else `web` */
export const nativeFirst = <T>(
  useNative: boolean,
  native: () => Promise<T>,
  web: () => Promise<T>,
): Promise<T> => (useNative ? withNativeFallback(native, web, 'ONNX Runtime') : web())

/**
 * `run` on the native runtime in the desktop app, else on WebGPU when the device has a real
 * adapter (`gpu`), else on WebAssembly; on WebAssembly too when the GPU cannot open or run the
 * model
 */
export async function withBackend<T>(
  run: (backend: Backend) => Promise<T>,
  gpu: () => Promise<boolean> = hasGpu,
  native: () => Promise<boolean> = hasNative,
): Promise<T> {
  return nativeFirst(
    await native(),
    () => run('native'),
    async () => {
      if (await gpu()) {
        try {
          return await run('webgpu')
        } catch {
          // a GPU the runtime cannot use for this model: WebAssembly instead
        }
      }
      return run('wasm')
    },
  )
}

/** the runtime's folder (absolute URL, ending in `/`) and its list */
export interface OrtFolder {
  folder: string
  sizes: FileSizes
}

export const readOrt = async (folder: string, fetching?: Fetching): Promise<OrtFolder> => ({
  folder,
  sizes: await readList(folder, fetching),
})

/** the bytes a backend's runtime downloads */
export const runtimeBytes = ({ sizes }: OrtFolder, backend: Backend): number =>
  backend === 'native' ? 0 : downloadBytes(sizes, [RUNTIMES[backend].binary])

/**
 * onnxruntime-web for `backend`, its binary handed to it (the script and glue load as modules);
 * for `native`, the subset of it the models use (./native-onnx.ts)
 */
export async function openOrt(
  { folder, sizes }: OrtFolder,
  backend: Backend,
  onBytes: (count: number) => void,
  fetching?: Fetching,
): Promise<typeof Ort> {
  if (backend === 'native') return nativeOrt(invokeViaPage) as unknown as typeof Ort
  const { script, binary } = RUNTIMES[backend]
  const wasm = await loadFile(folder, binary, sizes, onBytes, fetching)
  const ort = (await import(/* @vite-ignore */ folder + script)) as typeof Ort
  ort.env.wasm.wasmPaths = folder
  ort.env.wasm.wasmBinary = wasm
  ort.env.wasm.proxy = false
  return ort
}
