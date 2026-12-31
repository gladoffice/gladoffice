// SPDX-License-Identifier: Apache-2.0
/**
 * Page side of the native ONNX Runtime (docs/spec/native-compute.md, ONNX): Tauri's IPC is not
 * reachable from a worker, so the page that starts a model worker hands it a port and makes
 * its `native_onnx_*` calls; elsewhere (a browser, no native runtime) the worker hears there is
 * none and opens onnxruntime-web as before.
 */
import { invokeNative, nativeCaps } from '@gladoffice/platform/native-compute'
import { NATIVE_HELLO } from './native-onnx'

const GPU_PROVIDERS = new Set(['cuda', 'directml', 'coreml'])

/** whether the app's own runtime has a GPU provider that may work */
export const nativeGpu = async (): Promise<boolean> =>
  Boolean((await nativeCaps())?.onnx?.providers.some((provider) => GPU_PROVIDERS.has(provider)))

/** the app's runtime is there and keeps values with its sessions, on the processor too */
export const nativeKeeps = async (): Promise<boolean> => (await nativeCaps())?.onnx?.keep === true

type Call = { id: number; cmd: string; bytes: Uint8Array; meta: unknown }

const release = (session: number) =>
  invokeNative('native_onnx_release', new Uint8Array(0), { session }).catch(() => {})

/**
 * `cpu`: the worker's models run natively on the processor too, and keep values with their
 * sessions (`NativeRunOptions.keep`), which an older app's runtime cannot
 */
export function serveNativeOnnx(worker: Worker, { cpu = false } = {}): void {
  const none = () => worker.postMessage({ type: NATIVE_HELLO, port: null })
  nativeCaps().then((caps) => {
    // native on the CPU measured about WebAssembly's speed on the other models: a GPU or nothing
    if (!caps?.onnx) return none()
    const { providers, keep } = caps.onnx
    if (cpu ? !keep : !providers.some((provider) => GPU_PROVIDERS.has(provider))) return none()
    // the worker's open sessions: a terminated worker or a page that goes cannot release its
    // own, and each holds its model on the GPU (native-compute.md, The page's side)
    const open = new Set<number>()
    const releaseAll = () => {
      for (const session of open) void release(session)
      open.clear()
    }
    const terminate = worker.terminate.bind(worker)
    worker.terminate = () => {
      globalThis.removeEventListener?.('pagehide', releaseAll)
      releaseAll()
      terminate()
    }
    globalThis.addEventListener?.('pagehide', releaseAll)
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = async ({ data: { id, cmd, bytes, meta } }: MessageEvent<Call>) => {
      try {
        if (!cmd.startsWith('native_onnx_')) throw new Error(`${cmd} is not an ONNX command`)
        const reply = await invokeNative(cmd, bytes, meta)
        if (cmd === 'native_onnx_load')
          open.add((JSON.parse(new TextDecoder().decode(reply)) as { session: number }).session)
        if (cmd === 'native_onnx_release') open.delete((meta as { session: number }).session)
        port1.postMessage({ id, bytes: reply }, [reply.buffer as ArrayBuffer])
      } catch (error) {
        port1.postMessage({ id, error: String(error) })
      }
    }
    worker.postMessage({ type: NATIVE_HELLO, port: port2, unorm8: caps.onnx.unorm8 === true }, [
      port2,
    ])
  }, none)
}
