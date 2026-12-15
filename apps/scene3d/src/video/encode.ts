// SPDX-License-Identifier: Apache-2.0
/**
 * Writing a scene's animation as a video (docs/spec/scene3d.md, Phase 2: video export): the
 * frames of `renderFrames` (`@gladoffice/scene3d-core/render`), encoded with WebCodecs and
 * written by the muxer the Video viewer uses (`@gladoffice/viewer-video/media`), or as a GIF
 * with its GIF writer (`@gladoffice/viewer-video/gif`). Each part loads on export.
 */
import type {
  CapturedFrame,
  FramePlayer,
  FrameRange,
  RenderSource,
} from '@gladoffice/scene3d-core/render'
import { CONTAINERS, type EncodeEnv } from '@gladoffice/viewer-video/formats'
import { GIF_START, gifSize } from '@gladoffice/viewer-video/gif-settings'
import { unstampMp4 } from '@gladoffice/audio-core/encoders/mp4-times'
import type { ExportFormat } from './plan'

export interface VideoRequest {
  format: ExportFormat
  /** even sides (`evenSize`) */
  width: number
  height: number
  fps: number
  range?: FrameRange
  ground?: boolean
  signal?: AbortSignal
  /** 0 to 1 */
  onProgress?(fraction: number): void
}

export interface Video {
  bytes: Uint8Array
  mimeType: string
  extension: string
}

/** an encoding the browser refused (the dialog says the format cannot be written) */
export class EncodeError extends Error {
  readonly code = 'encode'
}

/** bits a second for a size and rate: about 0.1 bit a pixel, 1 to 40 Mbit/s */
export const videoBitrate = (width: number, height: number, fps: number) =>
  Math.round(Math.min(40e6, Math.max(1e6, width * height * fps * 0.1)))

/** renders and writes the video; rejects with an AbortError when cancelled */
export async function exportVideo(
  source: RenderSource,
  player: FramePlayer,
  request: VideoRequest,
  env: EncodeEnv,
): Promise<Video> {
  const { format } = request
  const [{ frameSchedule, renderFrames }, gif] = await Promise.all([
    import('@gladoffice/scene3d-core/render'),
    format.id === 'gif' ? import('@gladoffice/viewer-video/gif') : null,
  ])
  // the Video viewer's GIF start values: at most 15 a second and 480 px wide
  const fps = gif ? Math.min(request.fps, GIF_START.fps) : request.fps
  const size = gif ? gifSize(request.width, request.height) : request
  // checked before anything is drawn; a GIF's length is its frames at its rate
  const { count } = frameSchedule(player.duration, fps, request.range)
  const frames = renderFrames(source, player, {
    width: size.width,
    height: size.height,
    fps,
    ...(request.range ? { range: request.range } : {}),
    ...(request.ground ? { ground: true } : {}),
    ...(request.signal ? { signal: request.signal } : {}),
    onProgress: (done, total) => request.onProgress?.(done / total),
  })
  const bytes = gif
    ? await writeGifFrames(gif, frames, size, fps, count / fps)
    : await writeVideo(frames, format.id === 'mp4' ? 'mp4' : 'webm', request, env)
  return { bytes, mimeType: format.mimeType, extension: format.extension }
}

type Frames = AsyncGenerator<{ frame: CapturedFrame; index: number }>

/** WebM or MP4: the first codec of the container this browser encodes, through Mediabunny */
async function writeVideo(
  frames: Frames,
  container: 'webm' | 'mp4',
  request: VideoRequest,
  env: EncodeEnv,
): Promise<Uint8Array> {
  const codecs = CONTAINERS.find((c) => c.id === container)!.codecs
  let codec: (typeof codecs)[number] | undefined
  for (const c of codecs)
    if (await env.canEncode(c).catch(() => false)) {
      codec = c
      break
    }
  if (!codec) throw new EncodeError(`This browser cannot encode ${container}`)
  const m = await import('@gladoffice/viewer-video/media')
  const target = new m.BufferTarget()
  const output = new m.Output({
    format:
      container === 'mp4'
        ? new m.Mp4OutputFormat({ fastStart: 'in-memory' })
        : new m.WebMOutputFormat(),
    target,
  })
  const video = new m.VideoSampleSource({
    codec,
    bitrate: videoBitrate(request.width, request.height, request.fps),
  })
  output.addVideoTrack(video, { frameRate: request.fps })
  let started = false
  try {
    await output.start()
    started = true
    for await (const { frame } of frames) {
      if (!(frame instanceof VideoFrame)) {
        frame.close()
        throw new EncodeError('This browser has no VideoFrame')
      }
      const sample = new m.VideoSample(frame)
      try {
        await video.add(sample)
      } finally {
        sample.close()
        frame.close()
      }
    }
    await output.finalize()
    const bytes = new Uint8Array(target.buffer!)
    // no export time in the file (docs/spec/video.md, 4, No export time in the MP4)
    return container === 'mp4' ? unstampMp4(bytes) : bytes
  } catch (error) {
    if (started) await output.cancel().catch(() => {})
    throw error
  } finally {
    await frames.return(undefined)
  }
}

/** GIF: each frame drawn small on a 2D canvas, its pixels to the Video viewer's GIF writer */
async function writeGifFrames(
  gif: typeof import('@gladoffice/viewer-video/gif'),
  frames: Frames,
  size: { width: number; height: number },
  fps: number,
  seconds: number,
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new EncodeError('This browser cannot draw a GIF')
  let last: Uint8ClampedArray | undefined
  try {
    // the writer asks for its frames in order, at the rate they were rendered at
    return await gif.writeGif(
      { start: 0, end: seconds },
      size,
      async () => {
        const next = await frames.next()
        if (next.done) {
          if (!last) throw new EncodeError('No frame was rendered')
          return last
        }
        const { frame } = next.value
        ctx.drawImage(frame, 0, 0, size.width, size.height)
        frame.close()
        last = ctx.getImageData(0, 0, size.width, size.height).data
        return last
      },
      { fps },
    )
  } finally {
    await frames.return(undefined)
  }
}
