// SPDX-License-Identifier: Apache-2.0
/**
 * Writing a part of the video (docs/spec/viewers.md, Video › Save As). Each way loads only
 * on its own Save As: WebM and MP4 with WebCodecs through Mediabunny's conversion (copying
 * what it can, re-encoding the rest), else MediaRecorder recording the part as it plays;
 * GIF with gifenc from frames taken by seeking.
 */
import type { Cut } from './cut'
import type { FormatId, Route } from './formats'

type Progress = ((done: number, total: number) => void) | undefined

/** the part `range` of `blob` as `format`, written the way `route` says */
export async function encodeRange(
  blob: Blob,
  url: string,
  format: FormatId,
  route: Route,
  range: Cut,
  onProgress?: Progress,
): Promise<Uint8Array> {
  if (route.kind === 'gif') return gifOf(url, range, onProgress)
  if (route.kind === 'recorder') return record(url, route.mime, range, onProgress)
  return convert(blob, format === 'mp4' ? 'mp4' : 'webm', range, onProgress)
}

async function convert(
  blob: Blob,
  container: 'mp4' | 'webm',
  range: Cut,
  onProgress: Progress,
): Promise<Uint8Array> {
  const m = await import('./media')
  const input = new m.Input({
    source: new m.BlobSource(blob),
    formats: [m.MP4, m.QTFF, m.WEBM, m.MATROSKA],
  })
  const target = new m.BufferTarget()
  const format =
    container === 'mp4'
      ? new m.Mp4OutputFormat({ fastStart: 'in-memory' })
      : new m.WebMOutputFormat()
  const output = new m.Output({ format, target })
  try {
    const conversion = await m.Conversion.init({
      input,
      output,
      trim: { start: range.start, end: range.end },
      // copy only what starts exactly at the part's start; re-encode the rest
      copy: { boundaryTolerance: 0 },
      showWarnings: false,
    })
    if (!conversion.isValid) throw new Error('This video cannot be written in this format')
    conversion.onProgress = (p) => onProgress?.(Math.round(p * 100), 100)
    await conversion.execute()
    return new Uint8Array(target.buffer!)
  } finally {
    input.dispose()
  }
}

/** a hidden element on the same video, its first frame loaded */
async function hiddenVideo(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve()
    video.onerror = () => reject(new Error('This video cannot be played in this browser'))
  })
  return video
}

/** `video` at `t`, its frame ready to draw */
export function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-6 && video.readyState >= 2) return resolve()
    video.addEventListener('seeked', () => resolve(), { once: true })
    video.currentTime = t
  })
}

/** MediaRecorder: the part recorded in real time as a hidden copy plays it */
async function record(url: string, mime: string, range: Cut, onProgress: Progress) {
  const video = await hiddenVideo(url)
  try {
    await seek(video, range.start)
    const stream = (video as HTMLVideoElement & { captureStream(): MediaStream }).captureStream()
    const recorder = new MediaRecorder(stream, { mimeType: mime })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
    const total = range.end - range.start
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        onProgress?.(Math.round(Math.min(1, (video.currentTime - range.start) / total) * 100), 100)
        if (video.currentTime >= range.end || video.ended) resolve()
      }
      video.ontimeupdate = tick
      video.onended = tick
      recorder.start()
      video.play().catch(reject)
    })
    video.pause()
    recorder.stop()
    for (const track of stream.getTracks()) track.stop()
    await stopped
    return new Uint8Array(await new Blob(chunks).arrayBuffer())
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/** GIF: a frame every 1/15 s of the part, drawn at most 480 px wide */
async function gifOf(url: string, range: Cut, onProgress: Progress): Promise<Uint8Array> {
  const [{ gifSize, writeGif }, video] = await Promise.all([import('./gif'), hiddenVideo(url)])
  try {
    const size = gifSize(video.videoWidth, video.videoHeight)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    return await writeGif(
      range,
      size,
      async (t) => {
        await seek(video, t)
        ctx.drawImage(video, 0, 0, size.width, size.height)
        return ctx.getImageData(0, 0, size.width, size.height).data
      },
      onProgress,
    )
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/** the frame `video` shows now, as a PNG */
export async function grabFrame(video: HTMLVideoElement): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext('2d')!.drawImage(video, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The frame could not be grabbed')
  return new Uint8Array(await blob.arrayBuffer())
}
