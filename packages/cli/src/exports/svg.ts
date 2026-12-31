// SPDX-License-Identifier: Apache-2.0
// The svg area's headless exports (exports/types.ts): loaded on first use. Each route is
// `svg export` with the same options (docs/spec/svg-editor.md, Samples, (f)); a PDF its
// vectors would not show right holds a picture.
import { writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { flagBool, flagString } from '../args'
import type { SvgExportFormat } from '../formats/svg-export'
import { pictureBrowser } from '../formats/image-browser'
import { pngBytes, WRITES } from '../formats/image-file'
import { withTempDir } from '../formats/gladsheet'
import { readInput } from '../fs'
import { CliError, EXIT, type Warning } from '../result'
import type { ExportCall, Produced } from './types'

/** the `svg export --format` of a target extension that is not a format's own name */
const FORMAT: Record<string, SvgExportFormat> = {
  svg: 'optimized',
  zip: 'frames',
  json: 'lottie',
  lottie: 'dotlottie',
}

/**
 * The drawing as vectors, or as its picture where they would not look the same (Batch convert's
 * rule; docs/spec/conversions.md 10.3). Without a browser to draw the picture the vectors stay,
 * with a warning for each thing they leave out.
 */
async function pdf(call: ExportCall): Promise<Produced> {
  const [{ exportFile }, pictures, { findBrowser }] = await Promise.all([
    import('../commands/svg-run'),
    import('./pdf'),
    import('../formats/diagrams'),
  ])
  pictures.pageSizeOf(call.args)
  const { args, ctx } = call
  return withTempDir(async (dir) => {
    const vectors = join(dir, 'drawing.pdf')
    const said: Warning[] = []
    const made = await exportFile(
      call.input,
      { ...args, flags: { ...args.flags, format: 'pdf', out: vectors } },
      { ...ctx, warn: (warning) => said.push(warning) },
    )
    const { exact, whole, ...detail } = made.detail as {
      exact: boolean
      whole: boolean
      time: number
      pagePt: { width: number }
    }
    if (exact || !findBrowser(ctx.env)) {
      said.forEach(ctx.warn)
      return { bytes: readInput(vectors), detail }
    }
    const input = join(dir, 'drawing.png')
    // the picture at 96 pixels an inch of the drawing's own page
    const { width: _w, height: _h, scale: _s, resolution: _r, ...flags } = args.flags
    const width = String(Math.max(1, Math.round((detail.pagePt.width * 96) / 72)))
    let page: ExportCall = { ...call, args: { ...args, flags: { ...flags, width, dpi: '96' } } }
    // the file's own picture would show more than the asked layers
    if (whole || detail.time || args.flags.ids) await produce({ ...page, to: 'png', output: input })
    else {
      // the file's own picture: what the import changed is wrong in the editor's too
      const pixels = await ownPicture(call)
      writeFileSync(input, pngBytes(pixels))
      const dpi = String((pixels.width * 72) / detail.pagePt.width)
      page = { ...call, args: { ...args, flags: { ...flags, dpi } } }
    }
    const why = said.filter(({ code }) => code === 'pdf_export').map(({ message }) => message)
    ctx.warn({
      code: 'pdf_export',
      message: [
        'the PDF holds the drawing as a picture, because vectors would not look the same',
        ...why,
      ].join('; '),
    })
    return pictures.produce({ ...page, from: 'png', input })
  })
}

/** the SVG file as the local browser draws it */
async function ownPicture({ input, ctx }: ExportCall) {
  const { MAX_SIDE } = await import('@gladoffice/image-editor/doc')
  const browser = pictureBrowser(ctx.env)
  try {
    return await browser.decode(readInput(input), basename(input), {
      maxSide: MAX_SIDE,
      svg: true,
    })
  } finally {
    await browser.close()
  }
}

export async function produce(call: ExportCall): Promise<Produced> {
  // `--to` is each file's format; together they are a ZIP, named as the one file would be
  const boards = flagBool(call.args, 'artboards')
  // a picture format the drawing has no export of its own for: its PNG, saved by the image editor
  if (!boards && WRITES[call.to] && !['png', 'webp', 'gif'].includes(call.to))
    return withTempDir(async (dir) => {
      const input = join(dir, 'frame.png')
      await produce({ ...call, to: 'png', output: input })
      const image = await import('./image')
      const made = await image.produce({ ...call, from: 'png', input })
      return { ...made, detail: { ...made.detail, from: call.from } }
    })
  if (call.to === 'pdf' && !boards) return pdf(call)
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
    out: boards ? call.output.replace(/\.[^./\\]*$/, '.zip') : call.output,
    ...(resolution && resolution !== 'page' ? { height: resolution } : {}),
  }
  const result = await exportFile(call.input, { ...call.args, flags }, call.ctx)
  return { detail: result.detail ?? {}, output: result.outputPath }
}
