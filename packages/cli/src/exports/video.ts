// SPDX-License-Identifier: Apache-2.0
// The video area's headless export (exports/types.ts): loaded on first use. A video file
// as a GIF by the Video viewer's own `videoGif` on the CLI's design page in the local
// browser (docs/spec/viewers.md, Video › CLI and MCP; src/design-page-video-gif.ts).
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  GIF_MAX_FPS,
  GIF_MAX_WIDTH,
  GIF_MIN_WIDTH,
  GIF_START,
} from '@gladoffice/viewer-video/gif-settings'
import { flagSeconds, flagString, type ParsedArgs } from '../args'
import { BROWSER_INSTALL_HINT, CliError, EXIT, unavailable } from '../result'
import { findBrowser } from '../formats/diagrams'
import { handFileIn, launchDesignPage, runPageExport } from '../formats/headless-export'
import type { ExportCall, Produced } from './types'

type PageAnswer =
  | {
      bytes: number
      width: number
      height: number
      fps: number
      frames: number
      range: { start: number; end: number }
    }
  | { failure: string; bytes?: undefined }

/** a whole number from `min` to `max`, or the start value when the flag is absent */
function wholeFlag(args: ParsedArgs, name: string, min: number, max: number, start: number) {
  const raw = flagString(args, name)
  if (raw === undefined) return start
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max)
    throw new CliError(
      EXIT.usage,
      `--${name} ${raw} is not a whole number from ${min} to ${max}`,
      undefined,
      { reason: 'invalid_argument', suggestion: `try --${name} ${start}` },
    )
  return n
}

export async function produce(call: ExportCall): Promise<Produced> {
  const { args, ctx, input } = call
  const width = wholeFlag(args, 'width', GIF_MIN_WIDTH, GIF_MAX_WIDTH, GIF_START.width)
  const fps = wholeFlag(args, 'fps', 1, GIF_MAX_FPS, GIF_START.fps)
  const start = flagSeconds(args, 'start')
  const end = flagSeconds(args, 'end')
  if (start !== undefined && end !== undefined && end <= start)
    throw new CliError(EXIT.usage, `--end ${end} is not after --start ${start}`, undefined, {
      reason: 'invalid_argument',
    })
  const name = basename(input)
  const bytes = new Uint8Array(await readFile(input))
  const browser = await launchDesignPage(
    name,
    () => findBrowser(ctx.env),
    () =>
      unavailable(
        `${name}: a GIF of a video needs Chrome, Chromium or Edge (the Video viewer's writer runs there), and none was found`,
        'browser',
        {
          suggestion: 'install Chrome or Chromium (or set CHROME_PATH to one)',
          install_hint: BROWSER_INSTALL_HINT,
        },
      ),
  )
  try {
    await handFileIn(browser, bytes)
    const options = {
      width,
      fps,
      ...(start !== undefined && { start }),
      ...(end !== undefined && { end }),
    }
    const { made, bytes: gif } = await runPageExport<PageAnswer>(
      browser,
      `gladofficeVideoGif(${JSON.stringify(options)})`,
      {
        onProgress: (done, total) =>
          ctx.progress ? ctx.progress('frame', done, total) : ctx.log(`frame ${done}/${total}`),
      },
    )
    if ('failure' in made)
      throw new CliError(
        EXIT.conversion,
        `${name}: this browser cannot make a GIF of this video (${made.failure})`,
        undefined,
        {
          reason: 'conversion_failed',
          suggestion:
            'check that the video plays in this browser, or convert it to MP4 (H.264) first',
        },
      )
    return {
      bytes: gif,
      detail: {
        format: 'gif',
        width: made.width,
        height: made.height,
        fps: made.fps,
        frames: made.frames,
        start: made.range.start,
        end: made.range.end,
      },
    }
  } finally {
    await browser.close()
  }
}
