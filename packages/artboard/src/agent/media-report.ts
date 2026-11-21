// SPDX-License-Identifier: Apache-2.0
/**
 * The clips of a document as `design check` reports them (docs/spec/video.md, 11, Clips from
 * outside): each video or audio element's length, picture size, whether its file carries
 * sound and its size, read from its container (media/probe.ts). The check does not look
 * inside a clip: its frames and its sound are not checked, and the report says so.
 */
import { probeMedia } from '../media/probe'
import { CLIP_MAX_BYTES } from '../video/model'
import type { ArtboardDocument, MediaElement } from '../types'
import { forEachElement } from '../utils/pages'

export interface MediaClipReport {
  id: string
  /** the page it is on, 0-based */
  page: number
  kind: 'video' | 'audio'
  name?: string
  /** the file's bytes, and what it takes in the .glad (its data URL) */
  bytes: number
  stored: number
  duration?: number
  width?: number
  height?: number
  /** its file carries sound; null when the file cannot be read */
  audio: boolean | null
}

/** the bytes a base64 data URL holds */
const dataBytes = (src: string): number => {
  const comma = src.indexOf(',')
  if (!src.startsWith('data:') || comma < 0) return 0
  const body = src.length - comma - 1
  const pad = src.endsWith('==') ? 2 : src.endsWith('=') ? 1 : 0
  return /;base64,/.test(src.slice(0, comma + 1)) ? Math.floor((body * 3) / 4) - pad : body
}

/** Every video and audio clip of `doc` (library music left out), read from its file. */
export async function mediaClips(doc: ArtboardDocument): Promise<MediaClipReport[]> {
  const out: MediaClipReport[] = []
  for (const [page, p] of doc.pages.entries()) {
    const clips: MediaElement[] = []
    forEachElement(p, (el) => {
      if (el.type === 'media' && !el.music) clips.push(el)
    })
    for (const el of clips) {
      const probe = await probeMedia(el.src)
      const duration = probe?.duration ?? el.duration
      out.push({
        id: el.id,
        page,
        kind: el.kind,
        ...(el.name ? { name: el.name } : {}),
        bytes: dataBytes(el.src),
        stored: el.src.length,
        ...(duration ? { duration } : {}),
        ...(probe?.width ? { width: probe.width, height: probe.height } : {}),
        audio: probe ? probe.audio : null,
      })
    }
  }
  return out
}

/** bytes in KB below 1 MB, else MB */
const mb = (n: number) =>
  n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`

/** a clip's line of the report, in words */
export function mediaClipMessage(c: MediaClipReport): string {
  const facts = [
    c.duration ? `${(c.duration / 1000).toFixed(1)} s` : 'length unknown',
    ...(c.width ? [`${c.width}x${c.height}`] : []),
    c.audio === null ? 'its file could not be read' : c.audio ? 'with sound' : 'no sound',
    `${mb(c.bytes)} (${mb(c.stored)} in the .glad)`,
  ]
  const what = c.kind === 'video' ? 'its frames and its sound are' : 'its sound is'
  return `${c.kind} ${c.id}${c.name ? ` (${c.name})` : ''}: ${facts.join(', ')}; design check does not look inside a clip: ${what} not checked, and the motion findings see a video as one still picture`
}

/** a clip over the media budget (the 50 MB an audio clip may have, CLIP_MAX_BYTES) */
export const overMediaBudget = (c: MediaClipReport) => c.bytes > CLIP_MAX_BYTES
export const MEDIA_BUDGET = mb(CLIP_MAX_BYTES)
