// SPDX-License-Identifier: Apache-2.0
/**
 * `convert clip.glad --to mp4` (docs/spec/video.md, 6, MP4 from the CLI and MCP): the app's
 * own video export (`exportVideo`: frame capture, WebCodecs encoder and MP4 writer, sound
 * mix, caption burn-in) run in a local Chrome on a page with a secure context
 * (design-page-video.ts); the file comes back in base64 chunks. No encoder of our own and no
 * ffmpeg. The captions can also go beside it as an .srt (the app's SRT writer).
 */
import { basename, dirname, extname, join } from 'node:path'
import { captionsFile } from '@gladoffice/artboard/video/subtitles'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { assertAllowed, writeChecked, type PathContext } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { missingFontWarning, type FontReport } from './design-fonts'
import { openBrowser, openDesign } from './design-render'
import { findBrowser, type DiagramBrowser } from './diagrams'

/** bytes per chunk read back from the page (base64 makes a DevTools message of about 5.6 MB) */
const CHUNK_BYTES = 4 * 1024 * 1024
/** an export that draws no new frame for this long is stopped */
const STALL_MS = 120_000
const QUALITIES: readonly VideoQuality[] = ['medium', 'high', 'very-high']

interface Mp4Options {
  fps: number
  resolution: number | 'page'
  quality?: VideoQuality
  sound: boolean
  captions: boolean
}

/** what the page's export wrote (design-page-video.ts) */
interface Made {
  bytes: number
  ext: string
  notes: string[]
  simplified: string[]
  skipped: string[]
  width: number
  height: number
  frames: number
  duration: number
  video: string | null
  audio: string | null
  captions: boolean
}

const usage = (message: string, suggestion: string) =>
  new CliError(EXIT.usage, message, undefined, { reason: 'invalid_argument', suggestion })

/** the MP4 options of `convert` (convert.ts), the Export dialog's start values by default */
function mp4Options(args: ParsedArgs): Mp4Options {
  const fps = Number(flagString(args, 'fps') ?? 30)
  if (!Number.isInteger(fps) || fps < 1 || fps > 60)
    throw usage(`--fps ${flagString(args, 'fps')} is not a whole number from 1 to 60`, 'try --fps 30')
  const res = flagString(args, 'resolution') ?? '1080'
  const resolution = res === 'page' ? ('page' as const) : Number(res)
  if (resolution !== 'page' && (!Number.isInteger(resolution) || resolution < 16 || resolution > 4320))
    throw usage(
      `--resolution ${res} is not a short side in px (16-4320) or page`,
      'try --resolution 1080, 720 or page',
    )
  const quality = flagString(args, 'quality') as VideoQuality | undefined
  if (quality !== undefined && !QUALITIES.includes(quality))
    throw usage(`--quality ${quality} is not one of ${QUALITIES.join(', ')}`, 'try --quality high')
  return {
    fps,
    resolution,
    ...(quality ? { quality } : {}),
    sound: !flagBool(args, 'no-sound'),
    captions: !flagBool(args, 'no-captions'),
  }
}

/** Waits for the page's export, reporting its frames; refuses one that stops drawing. */
async function watch(
  browser: DiagramBrowser,
  running: Promise<Made>,
  onProgress: (done: number, total: number) => void,
): Promise<Made> {
  let last = -1
  let since = Date.now()
  for (;;) {
    const done = await Promise.race([
      running.then((made) => ({ made })),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ])
    if (done) return done.made
    const p = (await browser.limit(browser.evaluate('gladofficeExportProgress()'), 10_000)) as {
      done: number
      total: number
    }
    if (p.done !== last) {
      last = p.done
      since = Date.now()
      if (p.total) onProgress(p.done, p.total)
    } else if (Date.now() - since > STALL_MS)
      throw new CliError(
        EXIT.conversion,
        `the video export drew no frame for ${STALL_MS / 1000} s (at frame ${p.done} of ${p.total})`,
        undefined,
        { reason: 'conversion_failed' },
      )
  }
}

/** A .glad exported as a video by the app's export in a local browser: its bytes and what it wrote. */
async function designToMp4(
  path: string,
  ctx: PathContext,
  opts: Mp4Options,
  onProgress: (done: number, total: number) => void = () => {},
  find: () => string | null = () => findBrowser(ctx.env),
): Promise<{ bytes: Uint8Array; made: Made; fonts: FontReport }> {
  const doc = await openDesign(path)
  const { browser, fonts } = await openBrowser(doc, path, ctx, find, true)
  try {
    const running = browser.evaluate(
      `gladofficeExportMp4(globalThis.gladofficeDoc, ${JSON.stringify(opts)})`,
    ) as Promise<Made>
    // a stopped export leaves the call to fail when the browser quits
    running.catch(() => undefined)
    const made = await watch(browser, running, onProgress).catch((err: unknown) => {
      if (err instanceof CliError) throw err
      throw new CliError(
        EXIT.conversion,
        `the video export failed: ${err instanceof Error ? err.message : String(err)}`,
        undefined,
        { reason: 'conversion_failed' },
      )
    })
    const parts: Buffer[] = []
    for (let at = 0; at < made.bytes; at += CHUNK_BYTES)
      parts.push(
        Buffer.from(
          (await browser.limit(
            browser.evaluate(`gladofficeExportChunk(${at}, ${CHUNK_BYTES})`),
          )) as string,
          'base64',
        ),
      )
    return { bytes: new Uint8Array(Buffer.concat(parts)), made, fonts: fonts.report }
  } finally {
    await browser.close()
  }
}

/** `convert <file.glad> --to mp4`: the video, an .srt beside it on request, and what was written */
export async function convertGladToMp4(
  input: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; output: string; detail: Record<string, unknown> }> {
  const opts = mp4Options(args)
  const { bytes, made, fonts } = await designToMp4(input, ctx, opts, (done, total) =>
    ctx.log(`frame ${done}/${total}`),
  )
  const stem = join(dirname(output), basename(output, extname(output)))
  // the export's fallback container (no MP4 encoder in this browser) keeps its own extension
  const written = made.ext === 'mp4' ? output : assertAllowed(`${stem}.${made.ext}`, ctx.env, 'write')
  if (made.ext !== 'mp4')
    ctx.warn({
      code: 'video_fallback',
      message: `this browser cannot write MP4; the video was written as ${basename(written)}`,
    })
  if (made.audio === 'opus')
    ctx.warn({
      code: 'audio_opus',
      message:
        'this browser has no AAC encoder: the sound is Opus in the MP4 (browsers and VLC play it; some players and platforms want AAC)',
    })
  if (made.notes.includes('sound-skipped'))
    ctx.warn({
      code: 'sound_skipped',
      message: `sounds that could not be read were left out: ${made.skipped.join(', ')}`,
    })
  const fontWarning = missingFontWarning(fonts)
  if (fontWarning) ctx.warn(fontWarning)
  let srt: string | undefined
  if (flagBool(args, 'srt')) {
    // the cues with text, as the app's Save captions writes them
    const text = captionsFile(await openDesign(input), 'srt')
    if (text) {
      srt = assertAllowed(`${stem}.srt`, ctx.env, 'write')
      await writeChecked(srt, text)
    } else ctx.warn({ code: 'no_captions', message: 'the video has no captions: no .srt written' })
  }
  return {
    bytes,
    output: written,
    detail: {
      format: made.ext,
      width: made.width,
      height: made.height,
      fps: opts.fps,
      frames: made.frames,
      duration_ms: made.duration,
      video_codec: made.video,
      audio_codec: made.audio,
      captions: made.captions,
      notes: made.notes,
      ...(made.skipped.length ? { skipped: made.skipped } : {}),
      ...(made.simplified.length ? { simplified: made.simplified } : {}),
      ...(srt ? { srt } : {}),
      fonts,
    },
  }
}
