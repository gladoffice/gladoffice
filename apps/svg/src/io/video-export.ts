// SPDX-License-Identifier: Apache-2.0
// Video (MP4 or WebM), animated GIF, APNG and animated WebP export of the SVG editor
// (docs/spec/svg-editor.md, Export): each planned frame sampled with `frameSvg`, painted on
// one canvas and handed to the Design editor's encoder module or animated picture writer
// (docs/spec/editors.md, Encoding), loaded only when one of them is exported.
import type { EncoderChoice, FrameSink } from '@gladoffice/artboard/video-encoder'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import type { Project } from '../model/types'
import type { SvgText } from './svg-serialization'
import { frameSize, frameSvg } from './png-export'
import '../i18n/en-late'

export type VideoFormat = 'mp4' | 'webm' | 'gif' | 'apng' | 'webp'

/** APNG and animated WebP keep the frames' transparency; video and GIF frames have none. */
export const keepsAlpha = (format: VideoFormat): format is 'apng' | 'webp' =>
  format === 'apng' || format === 'webp'

export interface FramePlan {
  fps: number
  /** output px */
  width: number
  height: number
  /** frames in the file, at least one */
  count: number
  /** the moment frame `i` shows, in ms */
  timeMs(i: number): number
}

/**
 * The frames of an export: the project's fps unless one is given, enough frames to cover
 * the duration, at `scale` times the drawing's size; even dimensions (H.264 needs them)
 * unless `even` is false (a frame sequence keeps the exact size).
 */
export function planFrames(
  project: Pick<Project, 'width' | 'height' | 'fps' | 'duration'>,
  options: { fps?: number; scale: number; even?: boolean },
): FramePlan {
  const wanted = options.fps && options.fps > 0 ? options.fps : project.fps
  const fps = wanted > 0 ? wanted : 30
  const duration = Math.max(0, project.duration || 0)
  const count = Math.max(1, Math.round((duration * fps) / 1000))
  const size = frameSize(project, options.scale)
  const even = (px: number) => Math.max(2, px - (px % 2))
  const { width, height } =
    options.even === false ? size : { width: even(size.width), height: even(size.height) }
  return { fps, width, height, count, timeMs: (i) => (i * 1000) / fps }
}

/** Paints one frame's SVG document over the whole canvas (injectable for tests). */
export type FramePainter = (svgText: string, canvas: HTMLCanvasElement) => Promise<void>

/** Translation keys of the export notice: the other container had to be written. */
export type VideoNotice = 'export.video.fallbackWebm' | 'export.video.fallbackMp4'

export interface VideoExportOptions {
  format: VideoFormat
  scale: number
  /** the project's fps when absent */
  fps?: number
  /** the encoder quality; high (the dialog's) when absent */
  quality?: VideoQuality
  /** null: transparent for APNG and WebP, white for video and GIF */
  background: string | null
  signal?: AbortSignal
  /** frames done of total; `realtime` while MediaRecorder records on the wall clock */
  onProgress?: (frame: number, total: number, realtime: boolean) => void
  draw?: FramePainter
  /** the embedded fonts: a frame is an SVG image, which sees no page fonts */
  text?: SvgText
}

export interface VideoExportResult {
  bytes: Uint8Array
  mimeType: string
  /** mp4, webm, gif, png (an APNG) or webp */
  extension: string
  notice?: VideoNotice
}

/** The browser can export no video at all (no WebCodecs, no MediaRecorder). */
export class VideoUnsupportedError extends Error {
  /** the dialog's message */
  readonly key = 'export.video.unsupported'
  constructor() {
    super('This browser cannot export video')
    this.name = 'VideoUnsupportedError'
  }
}

/** An APNG or WebP this large would run the page out of memory, or WebP cannot hold it. */
export class AnimationTooLargeError extends Error {
  /** the dialog's message */
  readonly key = 'export.animated.tooLarge'
  constructor(options?: ErrorOptions) {
    super('The animation is too large for an animated picture', options)
    this.name = 'AnimationTooLargeError'
  }
}

/**
 * Frames whose raw pixels (frames × width × height × 4 bytes) pass this are refused before
 * the first one: they would need more than 32:1 compression to stay in the writer's
 * 512 MB budget (artboard `MAX_FRAME_BYTES`).
 */
const MAX_RAW_FRAME_BYTES = 16 * 1024 ** 3

/** WebP's largest side in px; a canvas past it writes a PNG instead */
const WEBP_MAX_SIDE = 16383

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** ms of work between two breaks for the page */
const YIELD_EVERY = 30

/** Exports the animation as a video or an animated picture. Rejects with an AbortError when cancelled. */
export async function exportVideo(
  project: Project,
  options: VideoExportOptions,
): Promise<VideoExportResult> {
  const { signal, format } = options
  const plan = planFrames(project, {
    scale: options.scale,
    ...(options.fps ? { fps: options.fps } : {}),
    // no codec asks for even sizes
    even: !keepsAlpha(format),
  })
  // a GIF, an APNG and a WebP repeat as the document's Loop says; a video has no loop of its own
  const loop = project.loop !== false
  if (keepsAlpha(format)) {
    // what is surely too much is refused before the first frame; the writer stops at its
    // budget of distinct frames (docs/spec/svg-editor.md, APNG and animated WebP)
    const raw = plan.count * plan.width * plan.height * 4
    const webpTooWide = format === 'webp' && Math.max(plan.width, plan.height) > WEBP_MAX_SIDE
    if (raw > MAX_RAW_FRAME_BYTES || webpTooWide) throw new AnimationTooLargeError()
    const picture = await import('@gladoffice/artboard/export/video/animated-image')
    if (signal?.aborted) throw abortError()
    const { mimeType, ext } = picture.animatedImageFile(format)
    try {
      return await framesOf(project, options, plan, (canvas) => {
        const frames = picture.animatedImageFrames(canvas, format, plan.fps, loop)
        return {
          add: frames.add,
          finish: async () => ({ bytes: frames.finish(), mimeType, extension: ext }),
          cancel: async () => undefined,
        }
      })
    } catch (error) {
      if (error instanceof picture.AnimatedImageTooLargeError)
        throw new AnimationTooLargeError({ cause: error })
      throw error
    }
  }
  const encoder = await import('@gladoffice/artboard/video-encoder')
  const env = await encoder.browserEncoders(plan.width, plan.height, plan.fps)
  const choice = await encoder.chooseEncoder(format, env)
  if (!choice) throw new VideoUnsupportedError()
  if (signal?.aborted) throw abortError()
  const result = await framesOf(
    project,
    options,
    plan,
    async (canvas) =>
      fromBlobs(await openSink(encoder, canvas, choice, plan.fps, loop, options.quality)),
    choice.kind === 'recorder',
  )
  if (choice.kind !== 'gif' && choice.fallback)
    result.notice =
      choice.container === 'webm' ? 'export.video.fallbackWebm' : 'export.video.fallbackMp4'
  return result
}

/** what the frame loop feeds: an encoder's sink, or the animated picture writer */
interface Frames {
  add(frame: number): Promise<void>
  finish(): Promise<Omit<VideoExportResult, 'notice'>>
  cancel(): Promise<void>
}

/** an encoder's sink, its Blob read back as bytes */
const fromBlobs = (sink: FrameSink): Frames => ({
  add: (frame) => sink.add(frame),
  finish: async () => {
    const out = await sink.finish()
    return {
      bytes: new Uint8Array(await out.blob.arrayBuffer()),
      mimeType: out.blob.type,
      extension: out.ext,
    }
  },
  cancel: () => sink.cancel(),
})

async function framesOf(
  project: Project,
  options: VideoExportOptions,
  plan: FramePlan,
  open: (canvas: HTMLCanvasElement) => Promise<Frames> | Frames,
  realtime = false,
): Promise<VideoExportResult> {
  const { signal } = options

  // one canvas for every frame; MediaRecorder records a page canvas
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  const sink = await open(canvas)
  const draw = options.draw ?? paintSvg
  const background = options.background ?? (keepsAlpha(options.format) ? null : '#ffffff')
  try {
    let since = performance.now()
    for (let n = 0; n < plan.count; n++) {
      if (signal?.aborted) throw abortError()
      await draw(frameSvg(project, plan.timeMs(n), background, false, options.text), canvas)
      if (signal?.aborted) throw abortError()
      await sink.add(n)
      options.onProgress?.(n + 1, plan.count, realtime)
      if (performance.now() - since > YIELD_EVERY) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        since = performance.now()
      }
    }
    if (signal?.aborted) throw abortError()
    return await sink.finish()
  } catch (err) {
    await sink.cancel().catch(() => undefined)
    throw err
  }
}

function openSink(
  encoder: typeof import('@gladoffice/artboard/video-encoder'),
  canvas: HTMLCanvasElement,
  choice: EncoderChoice,
  fps: number,
  loop: boolean,
  quality?: VideoQuality,
): Promise<FrameSink> | FrameSink {
  if (choice.kind === 'gif') return encoder.gifSink(canvas, fps, loop)
  if (choice.kind === 'recorder') return encoder.recorderSink(canvas, choice, fps)
  return encoder.webCodecsSink(canvas, choice, fps, undefined, quality)
}

/**
 * The default painter: the SVG decoded by the browser through a Blob URL (WebKit refuses
 * very long data URLs) and drawn over the whole canvas.
 */
export async function paintSvg(svgText: string, canvas: HTMLCanvasElement): Promise<void> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    // the GIF sink has already made the context it reads back from
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser has no 2D canvas context.')
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    URL.revokeObjectURL(url)
  }
}
