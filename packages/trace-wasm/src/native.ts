// SPDX-License-Identifier: Apache-2.0
// The desktop app's native tracer (docs/spec/native-compute.md, Trace image): the same text as
// the WebAssembly's, fitted on several cores. A worker cannot reach the app, so the worker asks
// the page (client.ts) and the page runs `native_trace_run`.
import { invokeNative, withNativeFallback } from '@gladoffice/platform/native-compute'
import type { TraceText } from './wasm'

export interface NativeTraceMeta {
  width: number
  height: number
  layers: number
  params: number[]
}

export type AskNative = (labels: Uint32Array, meta: NativeTraceMeta) => Promise<Uint8Array>

/**
 * the native tracer's text, the WebAssembly's on any failure. Stacked only: a cut-out trace
 * shares its edges between layers, runs on one thread and was measured no faster natively.
 */
export function nativeFirst(wasm: TraceText, ask: AskNative): TraceText {
  return (map, params) =>
    params[0] !== 0
      ? wasm(map, params)
      : withNativeFallback(
          async () =>
            new TextDecoder('utf-8', { fatal: true }).decode(
              await ask(map.labels, {
                width: map.width,
                height: map.height,
                layers: map.color.length,
                params,
              }),
            ),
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
