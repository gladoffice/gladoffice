// SPDX-License-Identifier: Apache-2.0
/**
 * `convert clip.glad --to mp4` (docs/spec/video.md, 6, MP4 from the CLI and MCP): the app's
 * own video export (`exportVideo`: frame capture, WebCodecs encoder and MP4 writer, sound
 * mix, caption burn-in) run on the design page by the headless export (headless-export.ts,
 * design-page-video.ts). No encoder of our own and no ffmpeg. The captions can also go beside it as an .srt (the app's SRT writer).
 */
import { basename, dirname, extname, join } from 'node:path'
import { captionsFile } from '@gladoffice/artboard/video/subtitles'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { assertAllowed, writeChecked, type PathContext } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { missingFontWarning } from './design-fonts'
import { openDesign } from './design-render'
import { headlessExport } from './headless-export'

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
    throw usage(
      `--fps ${flagString(args, 'fps')} is not a whole number from 1 to 60`,
      'try --fps 30',
    )
  const res = flagString(args, 'resolution') ?? '1080'
  const resolution = res === 'page' ? ('page' as const) : Number(res)
  if (
    resolution !== 'page' &&
    (!Number.isInteger(resolution) || resolution < 16 || resolution > 4320)
  )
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

/** `convert <file.glad> --to mp4`: the video, an .srt beside it on request, and what was written */
export async function convertGladToMp4(
  input: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; output: string; detail: Record<string, unknown> }> {
  const opts = mp4Options(args)
  const { bytes, made, fonts } = await headlessExport<Made>(
    input,
    ctx,
    'gladofficeExportMp4',
    opts,
    {
      onProgress: (done, total) => ctx.log(`frame ${done}/${total}`),
    },
  )
  const stem = join(dirname(output), basename(output, extname(output)))
  // the export's fallback container (no MP4 encoder in this browser) keeps its own extension
  const written =
    made.ext === 'mp4' ? output : assertAllowed(`${stem}.${made.ext}`, ctx.env, 'write')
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

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_EXPORT_WARNING_CODES = [
  'audio_opus',
  'no_captions',
  'sound_skipped',
  'video_fallback',
] as const
