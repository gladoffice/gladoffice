// SPDX-License-Identifier: Apache-2.0
/**
 * Page side of the native ONNX Runtime (docs/spec/native-compute.md, ONNX): Tauri's IPC is not
 * reachable from a worker, so the page that starts a model worker hands it a port and makes
 * its `native_onnx_*` calls; elsewhere (a browser, no native runtime) the worker hears there is
 * none and opens onnxruntime-web as before.
 */
import { invokeNative, nativeCaps } from '@gladoffice/platform/native-compute'
import { NATIVE_HELLO } from './native-onnx'

type Call = { id: number; cmd: string; bytes: Uint8Array; meta: unknown }

export function serveNativeOnnx(worker: Worker): void {
  const none = () => worker.postMessage({ type: NATIVE_HELLO, port: null })
  nativeCaps().then((caps) => {
    if (!caps?.onnx) return none()
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = async ({ data: { id, cmd, bytes, meta } }: MessageEvent<Call>) => {
      try {
        if (!cmd.startsWith('native_onnx_')) throw new Error(`${cmd} is not an ONNX command`)
        const reply = await invokeNative(cmd, bytes, meta)
        port1.postMessage({ id, bytes: reply }, [reply.buffer as ArrayBuffer])
      } catch (error) {
        port1.postMessage({ id, error: String(error) })
      }
    }
    worker.postMessage({ type: NATIVE_HELLO, port: port2 }, [port2])
  }, none)
}
