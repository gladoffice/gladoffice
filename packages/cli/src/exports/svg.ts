// SPDX-License-Identifier: Apache-2.0
// The svg area's headless exports (exports/types.ts): loaded on first use. Each route is
// `svg export` with the same options (docs/spec/svg-editor.md, Samples, (f)).
import { flagString } from '../args'
import type { SvgExportFormat } from '../formats/svg-export'
import type { ExportCall, Produced } from './types'

/** the `svg export --format` of a target extension that is not a format's own name */
const FORMAT: Record<string, SvgExportFormat> = {
  svg: 'optimized',
  zip: 'frames',
  json: 'lottie',
  lottie: 'dotlottie',
}

export async function produce(call: ExportCall): Promise<Produced> {
  const { exportFile } = await import('../commands/svg-run')
  // --resolution, as for a design's MP4: the output height in pixels, or the page's
  const resolution = flagString(call.args, 'resolution')
  const flags = {
    ...call.args.flags,
    format: FORMAT[call.to] ?? call.to,
    out: call.output,
    ...(resolution && resolution !== 'page' ? { height: resolution } : {}),
  }
  const result = await exportFile(call.input, { ...call.args, flags }, call.ctx)
  return { detail: result.detail ?? {}, output: result.outputPath }
}
