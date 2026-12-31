// SPDX-License-Identifier: Apache-2.0
/**
 * `convert clip.glad --to mp4` (docs/spec/video.md, 6, MP4 from the CLI and MCP) and the other
 * motion targets, webm, gif, apng and webp (docs/spec/conversions.md, Headless exports): the
 * app's own video export (`exportVideo`: frame capture, WebCodecs encoder and MP4 or WebM
 * writer, the animated picture writers, sound mix, caption burn-in) run on the design page by
 * the headless export (headless-export.ts, design-page-video.ts). No encoder of our own and
 * no ffmpeg. The captions can also go beside it as an .srt (the app's SRT writer).
 */
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/types'
import { besideVideo, captionsFile } from '@gladoffice/artboard/video/subtitles'
import {
  EXPORT_OPTIONS,
  exportSettingsFor,
  type VideoQuality,
} from '@gladoffice/platform/export-settings'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { resolveOutput, writeChecked } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { missingFontWarning } from './design-fonts'
import { codeNotRun, openDesign } from './design-render'
import { headlessExport } from './headless-export'

const QUALITIES: readonly VideoQuality[] = ['medium', 'high', 'very-high']

/** the video and animated picture targets */
export const MOTION_FORMATS = ['mp4', 'webm', 'gif', 'apng', 'webp'] as const
export type MotionFormat = (typeof MOTION_FORMATS)[number]
const isVideo = (format: MotionFormat) => format === 'mp4' || format === 'webm'

interface MotionOptions {
  format: MotionFormat
  fps: number
  /** the seconds each page shows */
  perPage: number
  resolution?: number | 'page'
  quality?: VideoQuality
  sound: boolean
  captions: boolean
  /** the deck's recorded talk (design-page-video.ts) */
  recording?: boolean
  runCode?: boolean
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

const moves = (el: CanvasElement): boolean =>
  !!el.animation ||
  !!el.animations?.length ||
  el.type === 'media' ||
  (el.type === 'group' && el.children.some(moves))

/**
 * whether a design plays as more than a still picture: a video, a fly-through, a camera move,
 * an animated or playing element, or more than one page (their transitions and order); a
 * still one exports `--to webp` as a still WebP (docs/spec/conversions.md, Headless exports)
 */
export function designMoves(doc: ArtboardDocument): boolean {
  return (
    doc.kind === 'video' ||
    !!doc.flyThrough ||
    doc.pages.length > 1 ||
    doc.pages.some((p) => !!p.camera || p.elements.some(moves))
  )
}

const usage = (message: string, suggestion: string) =>
  new CliError(EXIT.usage, message, undefined, { reason: 'invalid_argument', suggestion })

/**
 * the motion options of `convert` (convert.ts), the Export dialog's start values by default:
 * a video's 30 fps at 1080, an animated picture's 15 fps at the dialog's width
 */
function motionOptions(format: MotionFormat, args: ParsedArgs): MotionOptions {
  const video = isVideo(format)
  const start = exportSettingsFor(video ? 'video' : 'gif').fps!
  const fps = Number(flagString(args, 'fps') ?? start)
  if (!Number.isInteger(fps) || fps < 1 || fps > 60)
    throw usage(
      `--fps ${flagString(args, 'fps')} is not a whole number from 1 to 60`,
      `try --fps ${start}`,
    )
  const res = flagString(args, 'resolution') ?? (video ? '1080' : undefined)
  const resolution = res === undefined || res === 'page' ? res : Number(res)
  if (
    resolution !== undefined &&
    resolution !== 'page' &&
    (!Number.isInteger(resolution) || resolution < 16 || resolution > 4320)
  )
    throw usage(
      `--resolution ${res} is not a short side in px (16-4320) or page`,
      'try --resolution 1080, 720 or page',
    )
  const quality = video ? (flagString(args, 'quality') as VideoQuality | undefined) : undefined
  if (quality !== undefined && !QUALITIES.includes(quality))
    throw usage(`--quality ${quality} is not one of ${QUALITIES.join(', ')}`, 'try --quality high')
  const { min, max, start: seconds } = EXPORT_OPTIONS.video.perPage
  const perPage = Number(flagString(args, 'seconds-per-page') ?? seconds)
  if (!(perPage >= min && perPage <= max))
    throw usage(
      `--seconds-per-page ${flagString(args, 'seconds-per-page')} is not from ${min} to ${max}`,
      `try --seconds-per-page ${seconds}`,
    )
  return {
    format,
    fps,
    perPage,
    ...(resolution !== undefined ? { resolution } : {}),
    ...(quality ? { quality } : {}),
    sound: !flagBool(args, 'no-sound'),
    captions: !flagBool(args, 'no-captions'),
    ...(video && flagBool(args, 'recording') ? { recording: true } : {}),
    ...(flagBool(args, 'run-code') ? { runCode: true } : {}),
  }
}

/** `convert <file.glad|file.pptx> --to mp4|webm|gif|apng|webp`: the file, an .srt beside it on request, and what was written */
export async function convertMotion(
  input: string,
  output: string,
  format: MotionFormat,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; output: string; detail: Record<string, unknown> }> {
  const opts = motionOptions(format, args)
  if (opts.recording && flagString(args, 'pages'))
    throw usage('--recording plays the slides the talk showed, not --pages', 'leave --pages out')
  if (opts.recording && !(await openDesign(input)).recording)
    throw usage('--recording: this presentation has no recorded talk', 'leave --recording out')
  const dir = dirname(output)
  const name = basename(output, extname(output))
  // the .srt passes the output's own freshness check, before the long export
  const srt = flagBool(args, 'srt')
    ? resolveOutput(join(dir, besideVideo(name, opts.captions)), ctx, {
        force: flagBool(args, 'force'),
        fresh: true,
      })
    : undefined
  const { bytes, made, fonts } = await headlessExport<Made>(
    input,
    ctx,
    'gladofficeExportMotion',
    opts,
    {
      onProgress: (done, total) =>
        ctx.progress ? ctx.progress('frame', done, total) : ctx.log(`frame ${done}/${total}`),
      pages: flagString(args, 'pages'),
      motion: true,
    },
  )
  // the export's fallback container (no encoder for this one in this browser) keeps its own
  // extension; an APNG is a .png to the writer, an .apng where asked
  const same = made.ext === format || (format === 'apng' && made.ext === 'png')
  const written = same
    ? output
    : resolveOutput(join(dir, `${name}.${made.ext}`), ctx, {
        force: flagBool(args, 'force'),
        fresh: true,
      })
  if (!same)
    ctx.warn({
      code: 'video_fallback',
      message: `this browser cannot write ${format.toUpperCase()}; the video was written as ${basename(written)}`,
    })
  if (made.audio === 'opus' && format === 'mp4')
    ctx.warn({
      code: 'audio_opus',
      message:
        'this browser has no AAC encoder: the sound is Opus in the MP4 (browsers and VLC play it; some players and platforms want AAC)',
    })
  // left by an earlier export: a player would still show it over the burned captions
  const loaded = join(dir, besideVideo(name, false))
  if (made.captions && isVideo(format) && existsSync(loaded))
    ctx.warn({
      code: 'subtitle_file_beside',
      message: `players load ${basename(loaded)} by itself and show the captions twice: delete or rename it`,
    })
  if (made.notes.includes('sound-skipped'))
    ctx.warn({
      code: 'sound_skipped',
      message: `sounds that could not be read were left out: ${made.skipped.join(', ')}`,
    })
  if (made.notes.includes('code-not-run')) ctx.warn(codeNotRun(!!opts.runCode))
  const fontWarning = missingFontWarning(fonts)
  if (fontWarning) ctx.warn(fontWarning)
  let srtWritten = false
  if (srt) {
    // the cues with text, as the app's Save captions writes them
    const text = captionsFile(await openDesign(input), 'srt')
    if (text) {
      await writeChecked(srt, text)
      srtWritten = true
    } else ctx.warn({ code: 'no_captions', message: 'the video has no captions: no .srt written' })
  }
  return {
    bytes,
    output: written,
    detail: {
      format: same ? format : made.ext,
      width: made.width,
      height: made.height,
      fps: opts.fps,
      seconds_per_page: opts.perPage,
      frames: made.frames,
      duration_ms: made.duration,
      ...(isVideo(format) ? { video_codec: made.video, audio_codec: made.audio } : {}),
      captions: made.captions,
      notes: made.notes,
      ...(made.skipped.length ? { skipped: made.skipped } : {}),
      ...(made.simplified.length ? { simplified: made.simplified } : {}),
      ...(srtWritten ? { srt } : {}),
      fonts,
    },
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_EXPORT_WARNING_CODES = [
  'audio_opus',
  'code_not_run',
  'no_captions',
  'sound_skipped',
  'subtitle_file_beside',
  'video_fallback',
] as const
