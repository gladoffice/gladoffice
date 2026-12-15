// SPDX-License-Identifier: Apache-2.0
/**
 * A video file's GIF in a browser (docs/spec/viewers.md, Video › Save As GIF options; CLI and
 * MCP): a hidden `<video>` sought to each moment, drawn to a canvas, its pixels to `writeGif`.
 * The viewer's Save As and the CLI's page (packages/cli/src/design-page-video-gif.ts) run
 * this one function.
 */
import type { Cut } from './cut'
import { gifTimes, writeGif } from './gif'
import { gifSettings, gifSize, type GifSettings } from './gif-settings'
import { finiteDuration, hiddenVideo, release, seek } from './hidden-video'

export interface VideoGif {
  bytes: Uint8Array
  width: number
  height: number
  fps: number
  /** the moments taken, before identical neighbours merge */
  frames: number
  /** the part written, in seconds */
  range: Cut
}

/**
 * The GIF of `part` of the video at `url` (a missing start is 0, a missing end the video's
 * end; clamped to the video), with `settings` clamped to the limits; `stop` ends it between
 * frames
 */
export async function videoGif(
  url: string,
  part: Partial<Cut>,
  settings: Partial<GifSettings>,
  onProgress?: (done: number, total: number) => void,
  stop?: AbortSignal,
): Promise<VideoGif> {
  stop?.throwIfAborted()
  const { width: maxWidth, fps } = gifSettings(settings)
  const video = await hiddenVideo(url)
  try {
    stop?.throwIfAborted()
    if (!video.videoWidth) throw new Error("This browser cannot show this video's picture")
    const duration = await finiteDuration(video)
    // clamped to the video only: a part asked for is never widened to the viewer's shortest cut
    const start = Math.min(duration, Math.max(0, part.start ?? 0))
    const range = { start, end: Math.min(duration, Math.max(start, part.end ?? duration)) }
    if (range.end <= range.start) throw new Error("The part starts at or after the video's end")
    const size = gifSize(video.videoWidth, video.videoHeight, maxWidth)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const bytes = await writeGif(
      range,
      size,
      async (t) => {
        stop?.throwIfAborted()
        await seek(video, t)
        ctx.drawImage(video, 0, 0, size.width, size.height)
        return ctx.getImageData(0, 0, size.width, size.height).data
      },
      { fps, onProgress },
    )
    return { bytes, ...size, fps, frames: gifTimes(range, fps).length, range }
  } finally {
    release(video)
  }
}
