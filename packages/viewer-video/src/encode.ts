// SPDX-License-Identifier: Apache-2.0
/**
 * Writing a part of the video (docs/spec/viewers.md, Video › Save As). Each way loads only
 * on its own Save As: WebM and MP4 with WebCodecs through Mediabunny's conversion (copying
 * what it can, re-encoding the rest), else MediaRecorder recording the part as it plays;
 * GIF with gifenc from frames taken by seeking.
 */
import { unstampMp4 } from '@gladoffice/audio-core/encoders/mp4-times'
import { linuxMediaHelp, type MediaHelp } from '@gladoffice/platform/desktop-media'
import type { Cut } from './cut'
import type { FormatId, Route } from './formats'
import {
  copyOptions,
  mp4Audio,
  planAudio,
  planVideo,
  recorderNotices,
  saveNotices,
  videoTrackOptions,
  withInstallAdvice,
  type Container,
  type PlanEnv,
} from './plan'

type Progress = ((done: number, total: number) => void) | undefined

/** the written file, and what the conversion changed (string keys with their values) */
interface Written {
  bytes: Uint8Array
  notices: ReturnType<typeof saveNotices>
}

/**
 * the part `range` of `blob` as `format`, written the way `route` says; `stop` (the viewer
 * closing) cancels it: a WebM or MP4 conversion with the AAC encoder's Worker, a recording
 * with its hidden video, a GIF between frames
 */
export async function encodeRange(
  blob: Blob,
  url: string,
  format: FormatId,
  route: Route,
  range: Cut,
  onProgress?: Progress,
  stop?: AbortSignal,
): Promise<Written> {
  if (route.kind === 'gif') return { bytes: await gifOf(url, range, onProgress, stop), notices: [] }
  if (route.kind === 'recorder') {
    const { bytes, sound } = await record(url, route.mime, range, onProgress, stop)
    // Chromium's recorder stamps the clock too (video.md, 4, No export time in the MP4)
    if (route.mime.startsWith('video/mp4')) unstampMp4(bytes)
    return { bytes, notices: await advised(recorderNotices(route.mime, sound)) }
  }
  const written = await convert(blob, format === 'mp4' ? 'mp4' : 'webm', range, onProgress, stop)
  return { ...written, notices: await advised(written.notices) }
}

/**
 * the notices with the Linux desktop app's install advice after Opus sound
 * (docs/spec/desktop.md, Linux media); a help lookup that fails never costs the written file.
 * `ask` is the tests'.
 */
export async function advised(
  notices: Written['notices'],
  ask: () => Promise<MediaHelp | null> = linuxMediaHelp,
): Promise<Written['notices']> {
  if (!notices.some((n) => n.key === 'opusSound')) return notices
  return withInstallAdvice(notices, await ask().catch(() => null))
}

/**
 * WebCodecs through Mediabunny: each track in a codec of the container (plan.ts), copied
 * where it already is and the cut allows, else re-encoded, scaled down when the encoder does
 * not take its size; sound that cannot be encoded is dropped and said
 */
async function convert(
  blob: Blob,
  container: Container,
  range: Cut,
  onProgress: Progress,
  stop?: AbortSignal,
): Promise<Written> {
  stop?.throwIfAborted()
  const m = await import('./media')
  // the browser's encoders, asked at the conversion's high quality (192 kbit/s for AAC)
  const audio: PlanEnv['audio'] = (codec, sampleRate, numberOfChannels) =>
    m.canEncodeAudio(codec, { sampleRate, numberOfChannels, quality: m.QUALITY_HIGH })
  const env: PlanEnv = {
    video: (codec, width, height) => m.canEncodeVideo(codec, { width, height }),
    // MP4 sound is AAC: the bundled encoder where the browser has none, loaded and registered
    // with Mediabunny only when a sound track is to be encoded as AAC (docs/spec/video.md, 4)
    audio:
      container === 'mp4'
        ? mp4Audio(audio, () => import('@gladoffice/audio-core/encoders/aac-fallback'))
        : audio,
  }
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
  let scaled: { width: number; height: number } | null = null
  let opus = false
  const fromStart = range.start <= 0
  try {
    const sound = await input.getPrimaryAudioTrack()
    const soundDecodable = sound ? await sound.canDecode().catch(() => false) : true
    const conversion = await m.Conversion.init({
      input,
      output,
      tracks: 'primary',
      trim: { start: range.start, end: range.end },
      // sound copies from its decoder's warm-up packet; the picture of a cut is re-encoded
      copy: copyOptions(container, fromStart, soundDecodable),
      video: async (track) => {
        const source = {
          codec: track.codec,
          width: await track.getDisplayWidth(),
          height: await track.getDisplayHeight(),
        }
        const plan = await planVideo(container, source, fromStart, env)
        if (!plan) return { discard: true }
        if (plan.width !== undefined && plan.height !== undefined)
          scaled = { width: plan.width, height: plan.height }
        return videoTrackOptions(plan, fromStart)
      },
      audio: async (track) => {
        const source = {
          codec: track.codec,
          decodable: await track.canDecode().catch(() => false),
          sampleRate: await track.getSampleRate(),
          channels: await track.getNumberOfChannels(),
        }
        const plan = await planAudio(container, source, env)
        if (plan?.codec === 'opus') opus = true
        return plan ?? { discard: true }
      },
      showWarnings: false,
    })
    const lost = conversion.discardedTracks.map((d) => d.track)
    if (!conversion.isValid || lost.some((t) => t.isVideoTrack()))
      throw new Error('This video cannot be written in this format')
    conversion.onProgress = (p) => onProgress?.(Math.round(p * 100), 100)
    const cancel = () => void conversion.cancel()
    stop?.throwIfAborted()
    stop?.addEventListener('abort', cancel, { once: true })
    try {
      await conversion.execute()
    } finally {
      stop?.removeEventListener('abort', cancel)
    }
    const soundDropped = lost.some((t) => t.isAudioTrack())
    const bytes = new Uint8Array(target.buffer!)
    return {
      // no export time in the file (docs/spec/video.md, 4, No export time in the MP4)
      bytes: container === 'mp4' ? unstampMp4(bytes) : bytes,
      notices: saveNotices(container, { scaled, soundDropped, opus }),
    }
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
function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-6 && video.readyState >= 2) return resolve()
    video.addEventListener('seeked', () => resolve(), { once: true })
    video.currentTime = t
  })
}

/** MediaRecorder: the part recorded in real time as a hidden copy plays it; `stop` ends it */
async function record(
  url: string,
  mime: string,
  range: Cut,
  onProgress: Progress,
  stop?: AbortSignal,
) {
  stop?.throwIfAborted()
  const video = await hiddenVideo(url)
  let recorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  try {
    // closed while the hidden video loaded or sought: nothing starts
    stop?.throwIfAborted()
    await seek(video, range.start)
    stop?.throwIfAborted()
    stream = (video as HTMLVideoElement & { captureStream(): MediaStream }).captureStream()
    // asked now: when the video ends, Chromium takes the captured tracks away
    const sound = stream.getAudioTracks().length > 0
    const rec = new MediaRecorder(stream, { mimeType: mime })
    recorder = rec
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    const stopped = new Promise<void>((resolve) => (rec.onstop = () => resolve()))
    const total = range.end - range.start
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        onProgress?.(Math.round(Math.min(1, (video.currentTime - range.start) / total) * 100), 100)
        if (video.currentTime >= range.end || video.ended) resolve()
      }
      video.ontimeupdate = tick
      video.onended = tick
      stop?.addEventListener('abort', () => reject(stop.reason), { once: true })
      rec.start()
      video.play().catch(reject)
    })
    video.pause()
    rec.stop()
    for (const track of stream.getTracks()) track.stop()
    await stopped
    return { bytes: new Uint8Array(await new Blob(chunks).arrayBuffer()), sound }
  } catch (error) {
    // stopped (the viewer closed) or failed: nothing keeps playing or recording
    video.pause()
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    for (const track of stream?.getTracks() ?? []) track.stop()
    throw error
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/** GIF: a frame every 1/15 s of the part, drawn at most 480 px wide; `stop` ends it */
async function gifOf(
  url: string,
  range: Cut,
  onProgress: Progress,
  stop?: AbortSignal,
): Promise<Uint8Array> {
  stop?.throwIfAborted()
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
        stop?.throwIfAborted()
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
