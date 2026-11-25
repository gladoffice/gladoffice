// SPDX-License-Identifier: Apache-2.0
// The svg area's headless exports (exports/types.ts): loaded on first use. Each route is
// `svg export` with its defaults (docs/spec/svg-editor.md, Samples, (f)).
import { basename } from 'node:path'
import { flagString } from '../args'
import { findBrowser } from '../formats/diagrams'
import { openDrawing } from '../formats/svg'
import { readInput } from '../fs'
import { CliError, EXIT, unavailable, BROWSER_INSTALL_HINT } from '../result'
import type { ExportCall, Produced } from './types'

/** a whole number flag in [min, max], or undefined */
function intFlag(call: ExportCall, name: string, min: number, max: number): number | undefined {
  const raw = flagString(call.args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max)
    throw new CliError(
      EXIT.usage,
      `--${name} must be a whole number from ${min} to ${max}`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  return n
}

export async function produce(call: ExportCall): Promise<Produced> {
  const { project, warnings: imported } = await openDrawing(readInput(call.input), call.input)
  for (const message of imported.slice(0, 10)) call.ctx.warn({ code: 'svg_import', message })
  const time = intFlag(call, 'time', 0, Number.MAX_SAFE_INTEGER) ?? 0
  if (call.to === 'pdf') {
    const { pdfFile } = await import('../formats/svg-media')
    const { bytes, warnings } = await pdfFile(project, time, call.ctx.env)
    for (const warning of warnings) call.ctx.warn(warning)
    return { bytes, detail: { time } }
  }
  if (call.to === 'svg') {
    // the Optimized SVG, as `svg export --format optimized` (svg-editor.md, Optimized SVG)
    const { optimizedFile } = await import('../formats/svg-export')
    const bytes = await optimizedFile(project, flagString(call.args, 'svgo'), call.ctx.cwd)
    return { bytes, detail: { optimized: true } }
  }
  if (call.to === 'lottie') {
    // the app's headless export, as `svg export --format dotlottie` (svg-editor.md, (f))
    const { exportSvgAs } = await import('@gladoffice/svg/io/headless-export')
    const { bytes, warnings = [] } = await exportSvgAs(project, 'dotlottie', {
      name: basename(call.input).replace(/\.svg$/i, ''),
      t: (key) => key,
    })
    for (const message of warnings) call.ctx.warn({ code: 'lottie_export', message })
    return { bytes, detail: {} }
  }
  if (call.to === 'png') {
    const { browserFrameRasterizer, frameMarkup, WEBP_QUALITY } =
      await import('../formats/svg-export')
    const draw = browserFrameRasterizer(() => findBrowser(call.ctx.env))
    if (!draw)
      throw unavailable(
        `exporting ${call.to} needs Chrome, Chromium or Edge, and none was found`,
        'browser',
        {
          suggestion: 'install Chrome or Chromium, or convert to pdf',
          install_hint: BROWSER_INSTALL_HINT,
        },
      )
    const [bytes] = await draw(
      await frameMarkup(project, time, undefined),
      project.width,
      project.height,
      'image/png',
      [WEBP_QUALITY],
    )
    return { bytes: bytes!, detail: { time, width: project.width, height: project.height } }
  }
  // gif, mp4, webm, zip (the frame sequence)
  const { mediaFile } = await import('../formats/svg-media')
  const format = call.to === 'zip' ? 'frames' : (call.to as 'gif' | 'mp4' | 'webm')
  const fps = intFlag(call, 'fps', 1, 120) ?? project.fps
  const resolution = flagString(call.args, 'resolution')
  const height =
    resolution === undefined || resolution === 'page'
      ? project.height
      : intFlag(call, 'resolution', 2, 8640)!
  const made = await mediaFile(
    project,
    { format, scale: height / project.height, fps, background: undefined },
    call.ctx.env,
    () => findBrowser(call.ctx.env),
  )
  for (const warning of made.warnings) call.ctx.warn(warning)
  const detail = { fps, height: Math.round(height), duration: project.duration }
  return made.extension === call.to || call.to === 'zip'
    ? { bytes: made.bytes, detail }
    : {
        bytes: made.bytes,
        detail,
        output: `${call.output.replace(/\.[^.\\/]+$/, '')}.${made.extension}`,
      }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SVG_EXPORTS_WARNING_CODES = ['lottie_export', 'svg_import'] as const
