// SPDX-License-Identifier: Apache-2.0
// Video (MP4 or WebM) and animated GIF export of the SVG editor (docs/spec/svg-editor.md,
// Export): each planned frame sampled with `frameSvg`, painted on one canvas and handed to
// the Design editor's encoder module (docs/spec/editors.md, Encoding), which is loaded only
// when a video or GIF is exported.
import type { EncoderChoice, FrameSink } from '@gladoffice/artboard/video-encoder'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import type { Project } from '../model/types'
import type { SvgText } from './svg-serialization'
import { frameSize, frameSvg } from './png-export'

export type VideoFormat = 'mp4' | 'webm' | 'gif'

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
/** (`export.video.openh264`: Cisco's credit, its `{credit}` filled with OPENH264_CREDIT) */
export type VideoNotice =
  'export.video.fallbackWebm' | 'export.video.fallbackMp4' | 'export.video.openh264'

export interface VideoExportOptions {
  format: VideoFormat
  scale: number
  /** the project's fps when absent */
  fps?: number
  /** the encoder quality; high (the dialog's) when absent */
  quality?: VideoQuality
  /** null: white (video and GIF frames have no transparency here) */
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
  /** mp4, webm or gif */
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

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** ms of work between two breaks for the page */
const YIELD_EVERY = 30

/** Exports the animation as a video or an animated GIF. Rejects with an AbortError when cancelled. */
export async function exportVideo(
  project: Project,
  options: VideoExportOptions,
): Promise<VideoExportResult> {
  const { signal } = options
  const plan = planFrames(project, {
    scale: options.scale,
    ...(options.fps ? { fps: options.fps } : {}),
  })
  const [encoder, openh264] = await Promise.all([
    import('@gladoffice/artboard/video-encoder'),
    import('@gladoffice/artboard/video-openh264'),
  ])
  // an MP4 the browser cannot write in H.264 takes the Linux desktop app's OpenH264, as the
  // slides' export does (docs/spec/desktop.md, OpenH264 from Cisco)
  const native =
    options.format === 'mp4' ? openh264.nativeH264(plan.width, plan.height, signal) : undefined
  const env = await encoder.browserEncoders(plan.width, plan.height, plan.fps)
  const choice = await encoder.chooseEncoder(
    options.format,
    native ? { ...env, openh264: native } : env,
  )
  if (!choice) throw new VideoUnsupportedError()
  if (signal?.aborted) throw abortError()
  // it encodes on this page, for this export only
  const release =
    choice.kind === 'webcodecs' && choice.openh264 ? await openh264.useOpenH264() : null
  try {
    return await framesOf(project, options, encoder, plan, choice)
  } finally {
    release?.()
  }
}

async function framesOf(
  project: Project,
  options: VideoExportOptions,
  encoder: typeof import('@gladoffice/artboard/video-encoder'),
  plan: FramePlan,
  choice: EncoderChoice,
): Promise<VideoExportResult> {
  const { signal } = options

  // one canvas for every frame; MediaRecorder records a page canvas
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  // a GIF repeats as the document's Loop says; a video has no loop of its own
  const sink = await openSink(
    encoder,
    canvas,
    choice,
    plan.fps,
    project.loop !== false,
    options.quality,
  )
  const draw = options.draw ?? paintSvg
  const background = options.background ?? '#ffffff'
  const realtime = choice.kind === 'recorder'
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
    const out = await sink.finish()
    const result: VideoExportResult = {
      bytes: new Uint8Array(await out.blob.arrayBuffer()),
      mimeType: out.blob.type,
      extension: out.ext,
    }
    if (choice.kind !== 'gif' && choice.fallback)
      result.notice =
        choice.container === 'webm' ? 'export.video.fallbackWebm' : 'export.video.fallbackMp4'
    // OpenH264 from Cisco wrote it: its credit, as the slides' export says (desktop.md)
    if (choice.kind === 'webcodecs' && choice.openh264) result.notice = 'export.video.openh264'
    return result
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
