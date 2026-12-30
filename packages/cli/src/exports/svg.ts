// SPDX-License-Identifier: Apache-2.0
// The svg area's headless exports (exports/types.ts): loaded on first use. Each route is
// `svg export` with the same options (docs/spec/svg-editor.md, Samples, (f)).
import { join } from 'node:path'
import { flagBool, flagString } from '../args'
import type { SvgExportFormat } from '../formats/svg-export'
import { WRITES } from '../formats/image-file'
import { withTempDir } from '../formats/gladsheet'
import { CliError, EXIT } from '../result'
import type { ExportCall, Produced } from './types'

/** the `svg export --format` of a target extension that is not a format's own name */
const FORMAT: Record<string, SvgExportFormat> = {
  svg: 'optimized',
  zip: 'frames',
  json: 'lottie',
  lottie: 'dotlottie',
}

export async function produce(call: ExportCall): Promise<Produced> {
  // a picture format the drawing has no export of its own for: its PNG, saved by the image editor
  if (WRITES[call.to] && !['png', 'webp', 'gif'].includes(call.to))
    return withTempDir(async (dir) => {
      const input = join(dir, 'frame.png')
      await produce({ ...call, to: 'png', output: input })
      const image = await import('./image')
      const made = await image.produce({ ...call, from: 'png', input })
      return { ...made, detail: { ...made.detail, from: call.from } }
    })
  const { exportFile } = await import('../commands/svg-run')
  // --resolution, as for a design's MP4: the output height in pixels, or the page's
  const resolution = flagString(call.args, 'resolution')
  // --animated: the animation as an animated WebP, not a frame of it
  const { animated: _animated, ...rest } = call.args.flags
  const animated = flagBool(call.args, 'animated')
  if (animated && call.to !== 'webp')
    throw new CliError(EXIT.usage, `--animated is for svg→webp, not .${call.to}`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'leave out --animated',
    })
  const flags = {
    ...rest,
    format: animated ? 'animated-webp' : (FORMAT[call.to] ?? call.to),
    out: call.output,
    ...(resolution && resolution !== 'page' ? { height: resolution } : {}),
  }
  const result = await exportFile(call.input, { ...call.args, flags }, call.ctx)
  return { detail: result.detail ?? {}, output: result.outputPath }
}
