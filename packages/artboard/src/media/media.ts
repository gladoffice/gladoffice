// SPDX-License-Identifier: Apache-2.0
// Video and audio elements (docs/spec/editors.md, Video and audio).
import type { MediaElement } from '../types'
import { uid } from '../utils/id'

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
