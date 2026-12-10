// SPDX-License-Identifier: Apache-2.0
// The desktop app's native tracer (docs/spec/native-compute.md, Trace image): the same shapes
// and labels as the WebAssembly's (outlines may differ by a few nodes), fitted on several
// cores. A worker cannot reach the app, so the worker asks the page (client.ts) and the page
// runs `native_trace_run`.
import { invokeNative, withNativeFallback } from '@gladoffice/platform/native-compute'
import type { TraceText } from './wasm'

export interface NativeTraceMeta {
  width: number
  height: number
  layers: number
  params: number[]
}

type AskNative = (labels: Uint32Array, meta: NativeTraceMeta) => Promise<Uint8Array>

/**
 * the native tracer's text, the WebAssembly's on any failure. Stacked only: a cut-out trace
 * shares its edges between layers, runs on one thread and was measured no faster natively.
 * After one failure the rest of the worker's traces go straight to the WebAssembly: a refused
 * request (settings out of range, a map too large) would be refused again after another copy
 * of the map.
 */
export function nativeFirst(wasm: TraceText, ask: AskNative): TraceText {
  let failed = false
  return (map, params) =>
    params[0] !== 0 || failed
      ? wasm(map, params)
      : withNativeFallback(
          async () => {
            try {
              return new TextDecoder('utf-8', { fatal: true }).decode(
                await ask(map.labels, {
                  width: map.width,
                  height: map.height,
                  layers: map.color.length,
                  params,
                }),
              )
            } catch (error) {
              failed = true
              throw error
            }
          },
          async () => wasm(map, params),
          'trace',
        )
}

/** the page's side: one native trace for the worker */
export function traceNatively(labels: Uint32Array, meta: NativeTraceMeta): Promise<Uint8Array> {
  return invokeNative(
    'native_trace_run',
    new Uint8Array(labels.buffer, labels.byteOffset, labels.byteLength),
    meta,
  )
}
