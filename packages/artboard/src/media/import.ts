// SPDX-License-Identifier: Apache-2.0
// A video or audio file as a media element (docs/spec/editors.md, Video and audio), with its
// length (docs/spec/video.md, 11).
import { blobToDataUrl, parseDataUrl } from '@gladoffice/platform/base64'
import type { MediaElement } from '../types'
import { createMedia, drawableMediaSrc, MEDIA_TYPES } from './media'

/** a media file's length, ms, from its metadata (undefined when it says none) */
const lengthOf = (media: HTMLMediaElement) =>
  Number.isFinite(media.duration) && media.duration > 0
    ? Math.round(media.duration * 1000)
    : undefined

/** an audio file's length, ms (docs/spec/video.md, 11: a clip's source length) */
function audioLength(src: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    let settled = false
    const done = (v: number | undefined) => {
      if (settled) return
      settled = true
      audio.removeAttribute('src')
      audio.load()
      resolve(v)
    }
    audio.onloadedmetadata = () => done(lengthOf(audio))
    audio.onerror = () => done(undefined)
    // a file whose metadata never comes (or a recording without a length) is added anyway
    setTimeout(() => done(undefined), 3000)
    audio.src = src
  })
}

type Frame = { poster: string; aspect: number; duration?: number }

/**
 * A frame of a video (at `at` seconds) as a JPEG, with the video's aspect ratio and length;
 * null when it has no picture, `'broken'` when the browser cannot read the file.
 */
export function videoFrame(src: string, at = 0.1): Promise<Frame | 'broken' | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    const done = (v: Frame | 'broken' | null) => {
      video.removeAttribute('src')
      video.load()
      resolve(v)
    }
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(at, (video.duration || 1) / 2)
    }
    video.onseeked = () => {
      const w = video.videoWidth
      const h = video.videoHeight
      if (!w || !h) return done(null)
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1280 / w)
      canvas.width = Math.round(w * scale)
      canvas.height = Math.round(h * scale)
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
      const duration = lengthOf(video)
      done({
        poster: canvas.toDataURL('image/jpeg', 0.85),
        aspect: w / h,
        ...(duration ? { duration } : {}),
      })
    }
    video.onerror = () => done('broken')
    video.src = drawableMediaSrc(src)
  })
}

/** the video or audio type of a file, by its extension or else its media type; null if neither */
export function mediaTypeOf(file: Pick<File, 'name' | 'type'>) {
  const ext = file.name.includes('.') ? (file.name.split('.').pop()?.toLowerCase() ?? '') : ''
  return (
    MEDIA_TYPES[ext] ??
    Object.values(MEDIA_TYPES).find((t) => t.mime === file.type.toLowerCase()) ??
    null
  )
}

/** a video file this browser cannot play, met where a throw carries it to `refuseMedia` (overlays) */
export class UnplayableVideoError extends Error {
  constructor(name: string) {
    super(`${name} is not a video this browser can read`)
    this.name = 'UnplayableVideoError'
  }
}

/** The media element for a file, sized for a page `pageWidth` wide; null if not media, or a
 *  video the browser cannot read. A video file with sound and no picture is an audio clip. */
export async function mediaFromFile(file: File, pageWidth: number): Promise<MediaElement | null> {
  const type = mediaTypeOf(file)
  if (!type) return null
  const src = await blobToDataUrl(file)
  const name = file.name.replace(/\.[^.]+$/, '')
  const asAudio = async (src: string, mimeType: string) => {
    const audio = createMedia({ kind: 'audio', src, mimeType, name, width: 128, height: 128 })
    // a recording whose metadata gives no length (MediaRecorder's WebM: Infinity) gets its
    // container's, so the video's Music lane takes it
    const duration =
      (await audioLength(src)) ?? (await (await import('./probe')).probeMedia(src))?.duration
    return duration ? { ...audio, duration } : audio
  }
  if (type.kind === 'audio') return asAudio(src, type.mime)
  const probe = await videoFrame(src)
  // a file the browser cannot read is no video (it would be a grey box until the export)
  if (probe === 'broken') return null
  if (!probe) {
    const codecs = await (await import('./probe')).probeCodecs(file)
    // a picture track (named or not) the browser shows nothing of: a video it cannot play
    if (codecs?.video) return null
    // sound and no video track (an `.mp4` interview): an audio clip of the container the probe
    // read, never of the file's name, its data URL audio too (the video's Music lane takes
    // only audio), not a blank video
    const data = parseDataUrl(src)
    if (codecs?.audio && data?.base64) {
      const mime = codecs.container.replace(/^video\//, 'audio/')
      return asAudio(`data:${mime};base64,${data.data}`, mime)
    }
  }
  const frame = probe
  const width = Math.round(pageWidth * 0.5)
  const height = Math.round(width / (frame?.aspect || 16 / 9))
  const media = createMedia({
    kind: 'video',
    src,
    mimeType: type.mime,
    name,
    width,
    height,
    ...(frame ? { poster: frame.poster } : {}),
  })
  return frame?.duration ? { ...media, duration: frame.duration } : media
}
