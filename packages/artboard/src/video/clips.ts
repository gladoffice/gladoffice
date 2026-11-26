// SPDX-License-Identifier: Apache-2.0
// Audio clips on a video's lanes (docs/spec/video.md, 3. Audio rows): a clip made from an
// upload, a recording, a built-in sound or a music library piece, and the producers the
// store calls inside one history step to add, change and remove clips. Pure: no DOM.
import { toBase64 } from '@gladoffice/platform/base64'
import { isSfxId, sfxInfo, type SfxId } from '@gladoffice/music-core/sfx-ids'
import type { ArtboardDocument, AudioClip } from '../types'
import { uid } from '../utils/id'
import { forEachElement } from '../utils/pages'
import { CLIP_MAX_BYTES, MAX_CLIPS, VIDEO_MAX, fitMix, fitTempo } from './model'

export type AudioLane = AudioClip['track']

/** why a clip cannot be added: too large, one too many, not audio, no room before 30 minutes */
export type ClipRefusal = 'too-big' | 'too-many' | 'not-audio' | 'past-end'

/** what a refusal says (English; the caller translates it) */
export const CLIP_REFUSALS: Record<ClipRefusal, string> = {
  'too-big': 'An audio clip can be at most 50 MB.',
  'too-many': 'A video holds at most 64 audio clips.',
  'not-audio': 'This file is not audio that can be played.',
  'past-end': 'There is no room after the playhead: a video is at most 30 minutes long.',
}

export type ClipResult = { ok: true; clip: AudioClip } | { ok: false; reason: ClipRefusal }

/** the shortest clip, ms */
export const CLIP_MIN = 100

const AUDIO_DATA = /^data:audio\/[a-z0-9.+-]+(;[a-z0-9=-]+)*;base64,/i

/** bytes a base64 data URL carries */
const dataBytes = (src: string): number => Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4)

const clamp = (v: number | undefined, lo: number, hi: number, fallback = lo): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback

/**
 * Audio bytes as a clip's source: a base64 data URL whose type is audio. A recorder's or a
 * file's type may say video (WebM, MP4 with sound only) or nothing at all: the subtype is
 * kept under `audio/`, and nothing becomes WAV.
 */
export function audioDataUrl(bytes: Uint8Array, mime: string): string {
  const [type = '', ...params] = mime.split(';').map((s) => s.trim())
  const sub = type.includes('/') ? type.split('/')[1]! : ''
  const head = [`audio/${sub || 'wav'}`, ...params.filter(Boolean)].join(';')
  return `data:${head};base64,${toBase64(bytes)}`
}

/**
 * A clip within the model's limits: start from 0 to 100 ms before the 30-minute end, at
 * least 100 ms long and never past that end, offset not negative, volume 0 to 1, fades
 * within the clip, a tempo in its range (else dropped); defaults (offset 0, volume 1, no
 * fade, no loop) are left out.
 */
export function fitClip(clip: AudioClip): AudioClip {
  const { offset: _o, volume: _v, fadeIn: _i, fadeOut: _f, loop: _l, ...rest } = fitMix(
    fitTempo(clip),
  )
  const start = Math.round(clamp(clip.start, 0, VIDEO_MAX - CLIP_MIN))
  const duration = Math.round(clamp(clip.duration, CLIP_MIN, VIDEO_MAX - start, CLIP_MIN))
  const out: AudioClip = { ...rest, start, duration }
  const offset = Math.round(clamp(clip.offset, 0, Infinity))
  if (offset > 0) out.offset = offset
  const volume = clamp(clip.volume, 0, 1, 1)
  if (volume < 1) out.volume = volume
  const fadeIn = Math.round(clamp(clip.fadeIn, 0, duration))
  if (fadeIn > 0) out.fadeIn = fadeIn
  const fadeOut = Math.round(clamp(clip.fadeOut, 0, duration - fadeIn))
  if (fadeOut > 0) out.fadeOut = fadeOut
  if (clip.loop) out.loop = true
  return out
}

/** why `doc` cannot take one more clip starting at `at`, or null when it can */
export function refusal(doc: Pick<ArtboardDocument, 'audio'>, at: number): ClipRefusal | null {
  if ((doc.audio?.length ?? 0) >= MAX_CLIPS) return 'too-many'
  if (!(at < VIDEO_MAX - CLIP_MIN)) return 'past-end'
  return null
}

/** ms a music clip cut at the video's end fades out over (at most half the clip) */
const MUSIC_END_FADE = 1000

/**
 * A music clip's length and fade out when it ends with the video (docs/spec/video.md, 3,
 * V-N5): from `at` to `end` when the source (`ms` long) is longer or looped, else the
 * source once; a clip cut at the end fades out over its last second. No room before the
 * end (or no end known): the source whole.
 */
function toVideoEnd(
  ms: number,
  o: { at: number; end?: number; loop?: boolean; fadeOut?: number },
): { ms: number; fadeOut?: number } {
  const room = (o.end ?? 0) - o.at
  if (!(room > 0) || (!o.loop && ms <= room))
    return { ms, ...(o.fadeOut ? { fadeOut: o.fadeOut } : {}) }
  return { ms: room, fadeOut: Math.max(o.fadeOut ?? 0, Math.min(MUSIC_END_FADE, room / 2)) }
}

/** a new clip on `lane` at `at` (ms, the playhead), as long as `ms`, fitted to the limits */
function made(
  doc: Pick<ArtboardDocument, 'audio'>,
  c: Omit<AudioClip, 'id' | 'start' | 'duration'> & { at: number; ms: number },
): ClipResult {
  const { at, ms, ...rest } = c
  const reason = refusal(doc, Math.max(0, at))
  if (reason) return { ok: false, reason }
  return { ok: true, clip: fitClip({ id: uid(), ...rest, start: at, duration: ms }) }
}

/**
 * A clip from decoded audio, an upload or a recording: `src` its bytes as an audio data URL,
 * `seconds` its length; it starts at the playhead `at` (ms) at full volume.
 */
export function clipFromAudio(
  doc: Pick<ArtboardDocument, 'audio'>,
  a: {
    lane: AudioLane
    name: string
    src: string
    seconds: number
    at: number
    /** the video's length: a Music clip ends with it */
    end?: number
  },
): ClipResult {
  if (!AUDIO_DATA.test(a.src) || !(a.seconds > 0)) return { ok: false, reason: 'not-audio' }
  if (dataBytes(a.src) > CLIP_MAX_BYTES) return { ok: false, reason: 'too-big' }
  const fit = a.lane === 'music' ? toVideoEnd(a.seconds * 1000, a) : { ms: a.seconds * 1000 }
  return made(doc, {
    track: a.lane,
    src: a.src,
    name: a.name,
    at: a.at,
    ...fit,
  })
}

/**
 * a built-in sound's clip at the playhead `at` (ms): its id, English name and length; a loop
 * sound's clip loops, so lengthening it repeats it (docs/spec/sound-effects.md, SFX1)
 */
export function clipFromSound(
  doc: Pick<ArtboardDocument, 'audio'>,
  id: SfxId,
  at: number,
  lane: AudioLane = 'sfx',
): ClipResult {
  if (!isSfxId(id)) return { ok: false, reason: 'not-audio' }
  const info = sfxInfo(id)
  return made(doc, {
    track: lane,
    src: id,
    name: info.label,
    at,
    ms: info.seconds * 1000,
    ...(info.loop ? { loop: true } : {}),
  })
}

/**
 * The score `doc` already stores for library piece `piece` (docs/spec/video.md, 1, Score
 * snapshot): a music clip's, else a page's background music's unless it was edited; music
 * added again of a piece the document has plays the same score, whatever the library holds now.
 */
export function storedScore(
  doc: Pick<ArtboardDocument, 'audio' | 'pages'>,
  piece: string,
): string | undefined {
  const clip = doc.audio?.find((c) => c.piece === piece && c.score)
  if (clip) return clip.score
  let found: string | undefined
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      const m = el.type === 'media' ? el.music : undefined
      if (!found && m?.piece === piece && m.score && !m.edited) found = m.score
    })
  return found
}

/**
 * A music clip as the background music picker makes it: the piece rendered, trimmed and
 * faded into `src` (`seconds` long), its volume and loop, the library piece's id and tempo
 * and score when it came from the library, and where `src` begins in the piece (`pieceStart`). It ends with the video (`end`, ms, the video's length): a
 * looped clip fills the video from `at` to `end`, a longer piece is cut there with a short
 * fade.
 */
export function clipFromPiece(
  doc: Pick<ArtboardDocument, 'audio'>,
  m: {
    src: string
    name: string
    piece?: string
    /** the piece's score as the library had it (a `.gladmusic` data URL; video.md, 1, Score snapshot) */
    score?: string
    seconds: number
    volume: number
    loop: boolean
    at: number
    end?: number
    /** the piece's tempo from the library's catalogue (beats.ts `tempoOf`) */
    bpm?: number
    beatsPerBar?: number
    /** ms into the piece where `src` begins (the picker's start trim) */
    pieceStart?: number
  },
): ClipResult {
  if (!AUDIO_DATA.test(m.src) || !(m.seconds > 0)) return { ok: false, reason: 'not-audio' }
  if (dataBytes(m.src) > CLIP_MAX_BYTES) return { ok: false, reason: 'too-big' }
  return made(doc, {
    track: 'music',
    src: m.src,
    name: m.name,
    at: m.at,
    ...toVideoEnd(m.seconds * 1000, m),
    volume: m.volume,
    loop: m.loop,
    ...(m.piece ? { piece: m.piece } : {}),
    ...(m.piece && m.score ? { score: m.score } : {}),
    ...(m.bpm !== undefined ? { bpm: m.bpm } : {}),
    ...(m.beatsPerBar !== undefined ? { beatsPerBar: m.beatsPerBar } : {}),
    ...(m.pieceStart ? { pieceStart: Math.round(m.pieceStart) } : {}),
  })
}

/** `doc` with `clip` added (fitted to the limits); `doc` itself past the 64th clip */
export function addClip<D extends ArtboardDocument>(doc: D, clip: AudioClip): D {
  if (refusal(doc, clip.start)) return doc
  return { ...doc, audio: [...(doc.audio ?? []), fitClip(clip)] }
}

/** `doc` without the clip `id` (no `audio` when none is left); `doc` itself when absent */
export function removeClip<D extends ArtboardDocument>(doc: D, id: string): D {
  const audio = doc.audio ?? []
  if (!audio.some((c) => c.id === id)) return doc
  const left = audio.filter((c) => c.id !== id)
  const { audio: _a, ...rest } = doc
  return (left.length ? { ...rest, audio: left } : rest) as D
}

/**
 * `doc` with the clip `id` changed by `patch` (move, trim, volume, fades, loop), fitted to
 * the limits; its id stays. A field set to undefined goes back to its default (start and
 * duration stay). `doc` itself when there is no such clip.
 */
export function updateClip<D extends ArtboardDocument>(
  doc: D,
  id: string,
  patch: Partial<Omit<AudioClip, 'id'>>,
): D {
  const audio = doc.audio ?? []
  const i = audio.findIndex((c) => c.id === id)
  if (i < 0) return doc
  const next = audio.slice()
  const { start = audio[i]!.start, duration = audio[i]!.duration, ...rest } = patch
  next[i] = fitClip({ ...audio[i]!, ...rest, start, duration, id })
  return { ...doc, audio: next }
}
