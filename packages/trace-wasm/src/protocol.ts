// SPDX-License-Identifier: Apache-2.0
// Messages between the Trace image client and its worker.
import type { TraceSettings } from './settings'
import type { ImageKind, Rgba, TraceResult } from './types'

export type Request =
  | { type: 'open'; blob: Blob; quality: TraceSettings['quality'] }
  | { type: 'pixels' }
  | { type: 'trace'; settings: TraceSettings; subject?: Uint8ClampedArray }
  | { type: 'tune'; settings: TraceSettings }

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
