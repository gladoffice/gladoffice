// SPDX-License-Identifier: Apache-2.0
// The video document (docs/spec/video.md, 1): scenes and their lengths, element times and
// audio clips. Pure helpers shared by the file reader, the export plan and the engine.
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import type { ArtboardDocument, AudioClip, CanvasElement, ElementTime, Page } from '../types'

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

/** the fields a clip's handles, popover and the AI's setAudioClip change */
export type ClipPatch = Partial<
  Pick<AudioClip, 'start' | 'duration' | 'offset' | 'volume' | 'fadeIn' | 'fadeOut' | 'loop'>
>

/**
 * A clip changed in place (a draft): times stay whole ms and in range, a field set to
 * undefined is removed, defaults are left out and fades fit in the clip.
 */
export function patchClip(clip: AudioClip, patch: ClipPatch): void {
  const whole = (v: number, min = 0) => Math.max(min, Math.round(v))
  for (const [key, value] of Object.entries(patch) as [keyof ClipPatch, unknown][]) {
    if (value === undefined) {
      if (key !== 'start' && key !== 'duration') delete clip[key]
      continue
    }
    if (key === 'loop') clip.loop = !!value
    else if (key === 'volume') clip.volume = Math.min(1, Math.max(0, Number(value)))
    else if (key === 'duration') clip.duration = whole(Number(value), 1)
    else clip[key] = whole(Number(value))
  }
  if (clip.loop === false) delete clip.loop
  if (clip.volume === 1) delete clip.volume
  for (const key of ['offset', 'fadeIn', 'fadeOut'] as const) if (clip[key] === 0) delete clip[key]
  for (const key of ['fadeIn', 'fadeOut'] as const)
    if (clip[key] !== undefined) clip[key] = Math.min(clip[key]!, clip.duration)
}
