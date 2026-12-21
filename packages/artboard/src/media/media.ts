// SPDX-License-Identifier: Apache-2.0
// Video and audio elements (docs/spec/editors.md, Video and audio).
import type { MediaElement } from '../types'
import { uid } from '../utils/id'
import { dataUrlBytes, parseDataUrl } from '@gladoffice/platform/base64'

/** the files Insert › Video and Insert › Audio accept, with their media types */
export const MEDIA_TYPES: Record<string, { kind: MediaElement['kind']; mime: string }> = {
  mp4: { kind: 'video', mime: 'video/mp4' },
  m4v: { kind: 'video', mime: 'video/mp4' },
  webm: { kind: 'video', mime: 'video/webm' },
  mov: { kind: 'video', mime: 'video/quicktime' },
  mp3: { kind: 'audio', mime: 'audio/mpeg' },
  m4a: { kind: 'audio', mime: 'audio/mp4' },
  wav: { kind: 'audio', mime: 'audio/wav' },
  ogg: { kind: 'audio', mime: 'audio/ogg' },
}

export const mediaAccept = (kind?: MediaElement['kind']) =>
  Object.entries(MEDIA_TYPES)
    .filter(([, t]) => !kind || t.kind === kind)
    .map(([ext, t]) => `.${ext},${t.mime}`)
    .join(',')

/** the extension for a media type (what PowerPoint stores the part as) */
export function mediaExtension(mime: string): string | null {
  const found = Object.entries(MEDIA_TYPES).find(([, t]) => t.mime === mime.toLowerCase())
  return found ? found[0] : null
}

const drawable = new Map<string, string>()

/**
 * The URL a `<video>` that may be drawn to a canvas loads `src` from. Safari's player gives a
 * `data:` URL an origin of its own, so a frame drawn from one taints the canvas and
 * `toDataURL` throws; a `blob:` URL of the same bytes is the page's. One per clip for the visit.
 */
export function drawableMediaSrc(src: string): string {
  if (!src.startsWith('data:')) return src
  let url = drawable.get(src)
  if (!url) {
    const type = parseDataUrl(src)?.type ?? ''
    drawable.set(src, (url = URL.createObjectURL(new Blob([dataUrlBytes(src)], { type }))))
  }
  return url
}

export function createMedia(opts: {
  kind: MediaElement['kind']
  src: string
  mimeType: string
  x?: number
  y?: number
  width?: number
  height?: number
  poster?: string
  name?: string
}): MediaElement {
  const audio = opts.kind === 'audio'
  return {
    id: uid(),
    type: 'media',
    kind: opts.kind,
    src: opts.src,
    mimeType: opts.mimeType,
    x: opts.x ?? 100,
    y: opts.y ?? 100,
    width: opts.width ?? (audio ? 128 : 960),
    height: opts.height ?? (audio ? 128 : 540),
    rotation: 0,
    opacity: 1,
    ...(opts.poster ? { poster: opts.poster } : {}),
    ...(opts.name ? { name: opts.name } : {}),
  }
}
