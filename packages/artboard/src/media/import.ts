// SPDX-License-Identifier: Apache-2.0
// A video or audio file as a media element (docs/spec/editors.md, Video and audio).
import type { MediaElement } from '../types'
import { createMedia, MEDIA_TYPES } from './media'

const dataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

/** A frame of a video (at `at` seconds) as a JPEG, with the video's aspect ratio. */
function videoFrame(src: string, at = 0.1): Promise<{ poster: string; aspect: number } | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    const done = (v: { poster: string; aspect: number } | null) => {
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
      done({ poster: canvas.toDataURL('image/jpeg', 0.85), aspect: w / h })
    }
    video.onerror = () => done(null)
    video.src = src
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

/** The media element for a file, sized for a page `pageWidth` wide; null if not media. */
export async function mediaFromFile(file: File, pageWidth: number): Promise<MediaElement | null> {
  const type = mediaTypeOf(file)
  if (!type) return null
  const src = await dataUrl(file)
  const name = file.name.replace(/\.[^.]+$/, '')
  if (type.kind === 'audio')
    return createMedia({ kind: 'audio', src, mimeType: type.mime, name, width: 128, height: 128 })
  const frame = await videoFrame(src)
  const width = Math.round(pageWidth * 0.5)
  const height = Math.round(width / (frame?.aspect || 16 / 9))
  return createMedia({
    kind: 'video',
    src,
    mimeType: type.mime,
    name,
    width,
    height,
    ...(frame ? { poster: frame.poster } : {}),
  })
}
