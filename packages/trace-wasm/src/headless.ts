// SPDX-License-Identifier: Apache-2.0
// Trace image without a worker (the command line: docs/spec/svg-editor.md, AI, Outside agents):
// the worker's steps in one call, on pixels the caller decoded and the tracer's WASM bytes.
import { downscale } from './metrics'
import { autoSettings, tracePicture } from './pipeline'
import { QUALITY_EDGE, requestQuality, requestSettings, type TraceRequest } from './settings'
import { nativeCaps } from '@gladoffice/platform/native-compute'
import { nativeFirst, traceNatively } from './native'
import { withTexts, type KeptText } from './texts'
import type { Rgba, TraceResult } from './types'
import { coreOf, loadTraceText } from './wasm'

export { downscale }

/**
 * `picture` traced as svg_trace traces it in the app: capped to the request's Quality's long
 * edge; its curve tracer native where the CLI's addon has one (docs/spec/native-compute.md,
 * The command line), as the desktop app's worker does
 */
export async function traceRgba(
  wasm: BufferSource,
  picture: Rgba,
  request: TraceRequest,
  kept?: KeptText<Rgba>,
): Promise<TraceResult> {
  const rgba = downscale(kept?.ground ?? picture, QUALITY_EDGE[requestQuality(request)])
  const settings = requestSettings(request, () => autoSettings(rgba))
  const text = await loadTraceText(wasm)
  const core = coreOf((await nativeCaps())?.trace ? nativeFirst(text, traceNatively) : text)
  const result = await tracePicture(core, rgba, settings)
  return kept ? withTexts(result, kept, settings) : result
}
