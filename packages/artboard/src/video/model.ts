// SPDX-License-Identifier: Apache-2.0
// The video document (docs/spec/video.md, 1): scenes and their lengths, element times and
// audio clips. Pure helpers shared by the file reader, the export plan and the engine.
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import type {
  ArtboardDocument,
  AudioClip,
  CanvasElement,
  ElementTime,
  MediaClip,
  MediaElement,
  Page,
} from '../types'

/** ms a scene without its own length lasts */
export const SCENE_DEFAULT = 5000
/** the shortest and longest scene, ms */
export const SCENE_MIN = 500
export const SCENE_MAX = 600_000
/** the longest video, ms (30 minutes) */
export const VIDEO_MAX = 30 * 60_000
/** the shortest time an element shows, ms */
export const TIME_MIN = 100
/** the most audio clips a video holds */
export const MAX_CLIPS = 64
/** the largest audio a clip carries, bytes */
export const CLIP_MAX_BYTES = 50 * 1024 * 1024
export const AUDIO_TRACKS = ['music', 'sfx', 'voice'] as const

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** whether the document is a video */
export const isVideo = (doc: Pick<ArtboardDocument, 'kind'> | null | undefined): boolean =>
  doc?.kind === 'video'

/** a scene length in the allowed range */
export const clampSceneLength = (ms: number): number =>
  finite(ms) ? Math.min(SCENE_MAX, Math.max(SCENE_MIN, Math.round(ms))) : SCENE_DEFAULT

/** how long a scene lasts in a video: its `advanceAfter`, else five seconds */
export const sceneLength = (page: Pick<Page, 'advanceAfter'>): number =>
  page.advanceAfter === undefined ? SCENE_DEFAULT : clampSceneLength(page.advanceAfter)

/** the whole video's length, ms: its shown scenes one after the other, at most 30 minutes */
export function videoLength(doc: Pick<ArtboardDocument, 'pages'>): number {
  let total = 0
  for (const page of doc.pages) if (!page.hidden) total += sceneLength(page)
  return Math.min(VIDEO_MAX, total)
}

/** where an element shows on its scene's clock: from `start` until `end` (absent: the scene's end) */
export function elementWindow(
  el: Pick<CanvasElement, 'time'>,
  scene = Infinity,
): { start: number; end: number } {
  return { start: el.time?.start ?? 0, end: el.time?.end ?? scene }
}

/** whether the element is drawn `t` ms into its scene */
export function elementShown(
  el: Pick<CanvasElement, 'time'>,
  t: number,
  scene = Infinity,
): boolean {
  const { start, end } = elementWindow(el, scene)
  return t >= start && t < end
}

/** a well-formed element time from a file: `0 ≤ start < end`, at least 100 ms apart */
export function validTime(v: unknown): v is ElementTime {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const o = v as Record<string, unknown>
  if (Object.keys(o).some((k) => k !== 'start' && k !== 'end')) return false
  if (o.start !== undefined && !(finite(o.start) && o.start >= 0)) return false
  if (o.end !== undefined && !(finite(o.end) && o.end >= (o.start ?? 0) + TIME_MIN)) return false
  return true
}

/**
 * An element time fitted to a scene of `scene` ms: `start` in the scene, `end` at least
 * 100 ms after it; a start of 0 and an end at the scene's end are left out (absent:
 * the whole scene), so a time that covers the scene is `undefined`.
 */
export function clampTime(time: ElementTime | undefined, scene: number): ElementTime | undefined {
  if (!time) return undefined
  const start = Math.min(Math.max(0, time.start ?? 0), Math.max(0, scene - TIME_MIN))
  const end = time.end === undefined ? scene : Math.min(scene, Math.max(start + TIME_MIN, time.end))
  const out: ElementTime = {}
  if (start > 0) out.start = Math.round(start)
  if (end < scene) out.end = Math.round(end)
  return out.start === undefined && out.end === undefined ? undefined : out
}

/** bytes of audio a data URL carries (its base64 payload decoded) */
const dataBytes = (src: string): number => {
  const comma = src.indexOf(',')
  return Math.floor(((src.length - comma - 1) * 3) / 4)
}

/** audio bytes a clip may carry: a data URL of audio, base64 */
const AUDIO_DATA = /^data:audio\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,/i

/** a clip's source: a built-in sound's id, or audio bytes as a data URL of at most 50 MB */
export const validClipSrc = (v: unknown): boolean =>
  isSfxId(v) || (typeof v === 'string' && AUDIO_DATA.test(v) && dataBytes(v) <= CLIP_MAX_BYTES)

/** a well-formed audio clip from a file (docs/spec/video.md, Audio tracks) */
export function validAudioClip(v: unknown): v is AudioClip {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const c = v as Record<string, unknown>
  const optional = (k: string, ok: (x: unknown) => boolean) => c[k] === undefined || ok(c[k])
  const nonNegative = (x: unknown) => finite(x) && x >= 0
  return (
    typeof c.id === 'string' &&
    !!c.id &&
    (AUDIO_TRACKS as readonly unknown[]).includes(c.track) &&
    validClipSrc(c.src) &&
    typeof c.name === 'string' &&
    nonNegative(c.start) &&
    finite(c.duration) &&
    c.duration > 0 &&
    optional('offset', nonNegative) &&
    optional('volume', (x) => finite(x) && x >= 0 && x <= 1) &&
    optional('fadeIn', nonNegative) &&
    optional('fadeOut', nonNegative) &&
    optional('loop', (x) => typeof x === 'boolean') &&
    optional('piece', (x) => typeof x === 'string' && !!x)
  )
}

/** a file's audio clips: the well-formed ones, at most 64; undefined when none is left */
export function sanitizeAudio(v: unknown): AudioClip[] | undefined {
  if (!Array.isArray(v)) return undefined
  const clips = v.filter(validAudioClip).slice(0, MAX_CLIPS)
  return clips.length ? clips : undefined
}

// ── media elements as clips (docs/spec/video.md, 11): what the file reader and the engine
// need in every design's first open; the editing helpers are in media-clip.ts

/** the slowest and fastest playback rate */
export const RATE_MIN = 0.25
export const RATE_MAX = 4

/** a media element's clip settings, each in its range (absent fields at their defaults) */
export interface ClipSettings {
  offset: number
  rate: number
  muted: boolean
  fadeIn: number
  fadeOut: number
}

/** a playback rate in the allowed range (absent or malformed: 1) */
export const clampRate = (rate: unknown): number =>
  finite(rate) && rate > 0 ? Math.min(RATE_MAX, Math.max(RATE_MIN, rate)) : 1

/** how a video document plays a media element: its clip with the defaults filled in */
export function clipSettings(el: Pick<MediaElement, 'clip'>): ClipSettings {
  const c = el.clip
  const ms = (v: unknown) => (finite(v) && v > 0 ? v : 0)
  return {
    offset: ms(c?.offset),
    rate: clampRate(c?.rate),
    muted: c?.muted === true,
    fadeIn: ms(c?.fadeIn),
    fadeOut: ms(c?.fadeOut),
  }
}

/**
 * A file's media clip, cleaned: offset and fades non-negative ms, the rate 0.25 to 4,
 * `muted` only as true; fields at their defaults and malformed ones left out (undefined
 * when nothing is left).
 */
export function sanitizeMediaClip(v: unknown): MediaClip | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const c = v as Record<string, unknown>
  const out: MediaClip = {}
  const ms = (k: 'offset' | 'fadeIn' | 'fadeOut') => {
    const x = c[k]
    if (finite(x) && x > 0) out[k] = Math.round(x)
  }
  ms('offset')
  if (finite(c.rate) && c.rate > 0 && c.rate !== 1) out.rate = clampRate(c.rate)
  if (c.muted === true) out.muted = true
  ms('fadeIn')
  ms('fadeOut')
  return Object.keys(out).length ? out : undefined
}

const MEDIA_COMMANDS = new Set(['play', 'pause', 'stop'])

/**
 * Whether a media element plays by itself in a video (docs/spec/video.md, 11, Autoplay):
 * one without media commands (Play, Pause, Stop) in the Animate panel; hidden ones never
 * play.
 */
export function autoplays(el: CanvasElement): el is MediaElement {
  if (el.type !== 'media' || el.hidden) return false
  const effects = [...(el.animation ? [el.animation] : []), ...(el.animations ?? [])]
  return !effects.some((a) => MEDIA_COMMANDS.has(a.effect))
}
