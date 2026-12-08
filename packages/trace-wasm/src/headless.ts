// SPDX-License-Identifier: Apache-2.0
// Trace image without a worker (the command line: docs/spec/svg-editor.md, AI, Outside agents):
// the worker's steps in one call, on pixels the caller decoded and the tracer's WASM bytes.
import { downscale } from './metrics'
import { autoSettings, tracePicture } from './pipeline'
import { QUALITY_EDGE, requestQuality, requestSettings, type TraceRequest } from './settings'
import type { Rgba, TraceResult } from './types'
import { loadCore } from './wasm'

/** `picture` traced as svg_trace traces it in the app: capped to the request's Quality's long edge */
export async function traceRgba(
  wasm: BufferSource,
  picture: Rgba,
  request: TraceRequest,
): Promise<TraceResult> {
  const rgba = downscale(picture, QUALITY_EDGE[requestQuality(request)])
  const settings = requestSettings(request, () => autoSettings(rgba))
  return tracePicture(await loadCore(wasm), rgba, settings)
}
