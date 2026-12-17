// SPDX-License-Identifier: Apache-2.0
// Messages between the Trace image client and its worker.
import type { NativeTraceMeta } from './native'
import type { TraceSettings } from './settings'
import type { ImageKind, Rgba, TraceResult } from './types'

export type Request =
  | {
      type: 'open'
      blob: Blob
      quality: TraceSettings['quality']
      /** the picture's own size, when the page could read it (`TraceClient.open`) */
      size?: { width: number; height: number } | undefined
    }
  | { type: 'pixels' }
  | { type: 'trace'; settings: TraceSettings; subject?: Uint8ClampedArray }
  | { type: 'tune'; settings: TraceSettings; subject?: Uint8ClampedArray }

export type Response =
  | {
      type: 'opened'
      /** the size it traces at */
      width: number
      height: number
      /** the picture's own size */
      source: { width: number; height: number }
      kind: ImageKind
      /** Automatic's settings for this picture */
      auto: TraceSettings
    }
  | { type: 'pixels'; rgba: Rgba }
  | { type: 'traced'; result: TraceResult; ms: number }
  | { type: 'tuned'; settings: TraceSettings }
  | { type: 'error'; message: string }

/**
 * The desktop app's native tracer (native.ts): the page turns it on before the first request,
 * the worker asks the page for each trace, the page answers with the text's bytes or why not.
 */
export type NativeOn = { type: 'native' }
export type NativeCall = {
  type: 'native-trace'
  call: number
  labels: Uint32Array
  meta: NativeTraceMeta
}
export type NativeReply = { type: 'native-reply'; call: number } & (
  { text: Uint8Array } | { error: string }
)
