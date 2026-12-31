// SPDX-License-Identifier: Apache-2.0
// The video document (docs/spec/video.md, 1): scenes and their lengths, element times and
// audio clips. Pure helpers shared by the file reader, the export plan and the engine.
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import { validSynthShape } from '@gladoffice/music-core/sfx-synth-shape'
import { isFontFamilyName, isPlainColor } from '../text/runs'
import type {
  ArtboardDocument,
  AudioClip,
  CanvasElement,
  CaptionCue,
  Captions,
  CaptionStyle,
  ElementTime,
  MediaClip,
  MediaElement,
  Page,
} from '../types'
import type { AudioDuck, CaptionWord } from '../types-video'
import { uid } from '../utils/id'
import { shownAt } from '../animation/timeline'

/** ms a scene without its own length lasts */
export const SCENE_DEFAULT = 5000
/** the shortest and longest scene, ms */
export const SCENE_MIN = 500
export const SCENE_MAX = 600_000
/** the longest video, ms (30 minutes) */
export const VIDEO_MAX = 30 * 60_000
/** the shortest time an element shows, ms */
export const TIME_MIN = 100
/**
 * the most audio clips a file or an imported composition is read with: a guard against
 * corrupt files, not a limit (a video holds any number of clips, docs/spec/video.md, 1)
 */
export const CLIPS_GUARD = 10_000
/** the largest audio a clip carries, bytes */
export const CLIP_MAX_BYTES = 50 * 1024 * 1024
export const AUDIO_TRACKS = ['music', 'sfx', 'voice'] as const

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export const isVideo = (doc: Pick<ArtboardDocument, 'kind'> | null | undefined): boolean =>
  doc?.kind === 'video'

/** a scene length in the allowed range */
export const clampSceneLength = (ms: number): number =>
  finite(ms) ? Math.min(SCENE_MAX, Math.max(SCENE_MIN, Math.round(ms))) : SCENE_DEFAULT

/** how long a scene lasts: a slide's timeline, a video's `advanceAfter`, else five seconds */
export const sceneLength = (page: Pick<Page, 'advanceAfter' | 'timeline'>): number => {
  const own = page.timeline?.length ?? page.advanceAfter
  return own === undefined ? SCENE_DEFAULT : clampSceneLength(own)
}

/** `from` to `to` (ms) as the scenes it fills: each as long as one may be, none too short for one */
export function sceneParts(from: number, to: number): { from: number; to: number }[] {
  const parts = []
  for (let start = from, end; start < to; start = end) {
    end = Math.min(to, start + SCENE_MAX)
    if (to - end < SCENE_MIN && end < to) end = to - SCENE_MIN
    parts.push({ from: start, to: end })
  }
  return parts
}

/** the whole video's length, ms: its shown scenes one after the other, at most 30 minutes */
export function videoLength(doc: Pick<ArtboardDocument, 'pages'>): number {
  let total = 0
  for (const page of doc.pages) if (!page.hidden) total += sceneLength(page)
  return Math.min(VIDEO_MAX, total)
}

/**
 * Music that ended with the video keeps ending with it (docs/spec/video.md, 3, V-N5): when
 * the change from `before` to `after` changed the video's length, each Music clip whose end
 * was at or past the old end is fitted to the new one: a looped clip grows or shrinks to
 * it, one not looped is only cut (its source's length is not known), its fade out kept
 * within it. Everything else keeps its times; `after` itself when nothing moves.
 */
export function followVideoEnd<D extends ArtboardDocument>(before: ArtboardDocument, after: D): D {
  if (!after.audio?.length) return after
  const from = videoLength(before)
  const to = videoLength(after)
  if (from === to) return after
  const was = new Map(before.audio?.map((c) => [c.id, c]))
  let moved = false
  const audio = after.audio.map((clip) => {
    const old = was.get(clip.id)
    if (clip.track !== 'music' || !old || old.start + old.duration < from) return clip
    const end = clip.start + clip.duration
    // a clip that starts after the new end keeps its place (dimmed on the timeline)
    if (clip.start + TIME_MIN > to || (!clip.loop && end <= to)) return clip
    const duration = to - clip.start
    if (duration === clip.duration) return clip
    moved = true
    const out: AudioClip = { ...clip, duration }
    const fadeIn = Math.min(clip.fadeIn ?? 0, duration)
    if (fadeIn > 0) out.fadeIn = fadeIn
    else delete out.fadeIn
    const fadeOut = Math.min(clip.fadeOut ?? 0, duration - fadeIn)
    if (fadeOut > 0) out.fadeOut = fadeOut
    else delete out.fadeOut
    return out
  })
  return moved ? { ...after, audio } : after
}

/** a video already 30 minutes long: a scene added would never play */
export const videoFull = (doc: Pick<ArtboardDocument, 'kind' | 'pages'>): boolean =>
  isVideo(doc) && videoLength(doc) >= VIDEO_MAX

/** where an element shows on its scene's clock: from `start` until `end` (absent: the scene's end) */
export function elementWindow(
  el: Pick<CanvasElement, 'time'>,
  scene = Infinity,
): { start: number; end: number } {
  return { start: el.time?.start ?? 0, end: el.time?.end ?? scene }
}

/** whether the element is drawn `t` ms into its scene (`shownAt`, the one rule) */
export const elementShown = (
  el: Pick<CanvasElement, 'time'>,
  t: number,
  scene = Infinity,
): boolean => shownAt(el.time, t, scene)

/**
 * A well-formed element time from a file: `0 ≤ start < end`. A window shorter than the
 * editor's 100 ms (`TIME_MIN`) is kept: dropping it would show the element for its whole
 * scene (docs/spec/video.md, 1).
 */
export function validTime(v: unknown): v is ElementTime {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const o = v as Record<string, unknown>
  if (Object.keys(o).some((k) => k !== 'start' && k !== 'end')) return false
  if (o.start !== undefined && !(finite(o.start) && o.start >= 0)) return false
  if (o.end !== undefined && !(finite(o.end) && o.end > (o.start ?? 0))) return false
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

/** a music score as a document stores it: the `.gladmusic` file as a data URL (video.md, 1, Score snapshot) */
export const MUSIC_SCORE_URL =
  /^data:application\/vnd\.gladoffice\.music\+json;base64,[A-Za-z0-9+/]*={0,2}$/

/** a clip's source: a built-in sound's id, or audio bytes as a data URL of at most 50 MB */
const validClipSrc = (v: unknown): boolean =>
  isSfxId(v) || (typeof v === 'string' && AUDIO_DATA.test(v) && dataBytes(v) <= CLIP_MAX_BYTES)

/**
 * a synthesized clip's sound, as `insertSynth` takes it, on the Sound effects lane with no
 * source of its own (docs/spec/video.md, 1, Synthesized sound effects)
 */
const validSynthClip = (c: Record<string, unknown>): boolean =>
  c.track === 'sfx' && c.src === '' && c.piece === undefined && validSynthShape(c.synth)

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
    (c.synth === undefined ? validClipSrc(c.src) : validSynthClip(c)) &&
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

/**
 * what a clip plays, as one key: its `src`, or for a synthesized clip its sound (recipe,
 * seed, gain, pan and params, in a fixed order), so each distinct sound is rendered once
 */
export function clipSource(clip: Pick<AudioClip, 'src' | 'synth'>): string {
  const s = clip.synth
  if (!s) return clip.src
  const params = s.params ?? {}
  return `synth:${s.recipe}:${s.seed}:${s.gainDb}:${s.pan ?? 0}:${JSON.stringify(params, Object.keys(params).sort())}`
}

/** a music clip's tempo (docs/spec/video.md, 3, Beat grid): beats a minute, beats in a bar */
const BPM_MIN = 20
const BPM_MAX = 300
const BEATS_PER_BAR_MAX = 16

export const validBpm = (v: unknown): v is number => finite(v) && v >= BPM_MIN && v <= BPM_MAX
export const validBeatsPerBar = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= BEATS_PER_BAR_MAX

const validPieceStart = (v: unknown): v is number => finite(v) && v > 0

/**
 * `clip` without a malformed `bpm`, `beatsPerBar` or `pieceStart` (the clip itself when all
 * are fine; a `pieceStart` of 0 is left out)
 */
export function fitTempo<C extends AudioClip>(clip: C): C {
  if (
    (clip.bpm === undefined || validBpm(clip.bpm)) &&
    (clip.beatsPerBar === undefined || validBeatsPerBar(clip.beatsPerBar)) &&
    (clip.pieceStart === undefined || validPieceStart(clip.pieceStart))
  )
    return clip
  const { bpm, beatsPerBar, pieceStart, ...rest } = clip
  return {
    ...rest,
    ...(validBpm(bpm) ? { bpm } : {}),
    ...(validBeatsPerBar(beatsPerBar) ? { beatsPerBar } : {}),
    ...(validPieceStart(pieceStart) ? { pieceStart } : {}),
  } as C
}

/** an audio clip's playback rate: a media clip's range (docs/spec/video.md, 4, Per-clip rate) */
export const validRate = (v: unknown): v is number => finite(v) && v >= RATE_MIN && v <= RATE_MAX

/**
 * A music clip keeps a duck opt-out or fitted numbers. Other lanes drop duck.
 * A rate in range other than 1 is kept (docs/spec/video.md, 4).
 */
export function fitMix<C extends AudioClip>(clip: C): C {
  // A patch with an undefined mix field restores its default.
  if (!('duck' in clip) && !('rate' in clip)) return clip
  const { duck, rate, ...rest } = clip
  const fitted = duck === false ? false : fitDuck(duck)
  return {
    ...rest,
    ...(clip.track === 'music' && fitted !== undefined ? { duck: fitted } : {}),
    ...(validRate(rate) && rate !== 1 ? { rate } : {}),
  } as C
}

/** `clip` without a malformed score snapshot (the clip itself when it has none or a good one) */
function fitScore<C extends AudioClip>(clip: C): C {
  if (
    clip.score === undefined ||
    (typeof clip.score === 'string' && MUSIC_SCORE_URL.test(clip.score))
  )
    return clip
  const { score: _malformed, ...rest } = clip
  return rest as C
}

/**
 * a file's audio clips: the well-formed ones (a malformed tempo, duck, rate or score
 * dropped, the clip kept), the first 10,000 (CLIPS_GUARD); undefined when none is left
 */
export function sanitizeAudio(v: unknown): AudioClip[] | undefined {
  if (!Array.isArray(v)) return undefined
  const clips = v
    .filter(validAudioClip)
    .slice(0, CLIPS_GUARD)
    .map((c) => fitScore(fitMix(fitTempo(c))))
  return clips.length ? clips : undefined
}

// ── captions as the document keeps them (video.md, 10): what every design's file reader
// needs; the producers and the layout are in ./captions, loaded with a video's timeline

/** the shortest cue, ms */
export const CUE_MIN = 200
/** the longest cue text, characters */
export const CUE_TEXT_MAX = 500
/** the most cues a video holds */
export const MAX_CUES = 2000
/** the text size's range and default, as a share of the frame's short side */
export const CAPTION_SIZE_MIN = 0.02
export const CAPTION_SIZE_MAX = 0.12

export const CAPTION_BACKGROUNDS = ['plate', 'outline', 'none'] as const
export const CAPTION_POSITIONS = ['bottom', 'top'] as const

/** a cue without its id: what a subtitle file or the AI gives */
export type CueInput = Omit<CaptionCue, 'id'> & { id?: string }

/** a cue's text as kept: line breaks as \n, at most 500 characters */
export const cueText = (text: string): string =>
  [...text.replace(/\r\n?/g, '\n')].slice(0, CUE_TEXT_MAX).join('')

/**
 * Cues as the model keeps them: whole ms, from 0 to the 30-minute end, at least 200 ms,
 * text at most 500 characters; sorted by start; a cue that would overlap the next one is
 * cut at its start (one left shorter than 200 ms is dropped); at most 2000.
 */
export function fitCues(cues: readonly CueInput[]): CaptionCue[] {
  const fitted: CaptionCue[] = []
  for (const c of cues) {
    if (!finite(c.start) || !finite(c.end)) continue
    const start = Math.round(Math.min(Math.max(0, c.start), VIDEO_MAX - CUE_MIN))
    const end = Math.round(Math.min(VIDEO_MAX, Math.max(start + CUE_MIN, c.end)))
    // a key of a later version is kept and written back (docs/format/glad.md, Unknown keys
    // inside a field); the four fields are always as above
    const { words, ...later } = c
    fitted.push({
      ...later,
      id: c.id || uid(),
      start,
      end,
      text: cueText(String(c.text ?? '')),
      ...(words !== undefined ? { words } : {}),
    })
  }
  fitted.sort((a, b) => a.start - b.start)
  const out: CaptionCue[] = []
  fitted.forEach((c, i) => {
    const next = fitted[i + 1]
    const end = next ? Math.min(c.end, next.start) : c.end
    // word times that no longer fit the cue are dropped (one colour again)
    if (end - c.start >= CUE_MIN) out.push(fitWords(end === c.end ? c : { ...c, end }))
  })
  return out.slice(0, MAX_CUES)
}

/** a well-formed style from a file: the fields above in range, the rest dropped */
export function sanitizeCaptionStyle(v: unknown): CaptionStyle | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const out: CaptionStyle = {}
  if (isFontFamilyName(o.font)) out.font = o.font
  if (finite(o.size) && o.size >= CAPTION_SIZE_MIN && o.size <= CAPTION_SIZE_MAX) out.size = o.size
  if (isPlainColor(o.color)) out.color = o.color
  if ((CAPTION_BACKGROUNDS as readonly unknown[]).includes(o.background))
    out.background = o.background as CaptionStyle['background']
  if ((CAPTION_POSITIONS as readonly unknown[]).includes(o.position))
    out.position = o.position as CaptionStyle['position']
  if (isPlainColor(o.readColor)) out.readColor = o.readColor
  if (isPlainColor(o.unreadColor)) out.unreadColor = o.unreadColor
  return Object.keys(out).length ? out : undefined
}

/** a file's captions: the well-formed cues, fitted; undefined when nothing is left */
export function sanitizeCaptions(v: unknown): Captions | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const raw = Array.isArray(o.cues) ? o.cues : []
  const cues = fitCues(
    raw.filter(
      (c): c is CaptionCue =>
        typeof c === 'object' &&
        c !== null &&
        typeof (c as CaptionCue).id === 'string' &&
        !!(c as CaptionCue).id &&
        finite((c as CaptionCue).start) &&
        finite((c as CaptionCue).end) &&
        (c as CaptionCue).end > (c as CaptionCue).start &&
        typeof (c as CaptionCue).text === 'string',
    ),
  )
  const style = sanitizeCaptionStyle(o.style)
  if (!cues.length && !style) return undefined
  return style ? { cues, style } : { cues }
}

// ── media elements as clips (docs/spec/video.md, 11): what the file reader and the engine
// need in every design's first open; the editing helpers are in media-clip.ts

/** the slowest and fastest playback rate */
export const RATE_MIN = 0.25
export const RATE_MAX = 4

/** a media element's clip settings, each in its range (absent fields at their defaults) */
interface ClipSettings {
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
 * `muted` and `still` only as true; fields at their defaults and malformed ones left out (undefined
 * when nothing is left).
 */
export function sanitizeMediaClip(v: unknown): MediaClip | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const c = v as Record<string, unknown>
  const out: MediaClip = {}
  const ms = (k: 'offset' | 'fadeIn' | 'fadeOut') => {
    const x = c[k]
    if (finite(x) && x > 0) out[k] = k === 'offset' ? x : Math.round(x)
  }
  ms('offset')
  if (finite(c.rate) && c.rate > 0 && c.rate !== 1) out.rate = clampRate(c.rate)
  if (c.muted === true) out.muted = true
  ms('fadeIn')
  ms('fadeOut')
  if (c.still === true) out.still = true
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

// Word-timed captions as a file keeps them (docs/spec/video.md, 10, Word-timed captions)

/** the most words a cue holds (its text is at most 500 characters) */
export const MAX_WORDS = 500

/** what is left of a text without spaces and punctuation: what the words must spell */
export const SKIPPED = /[\s\p{P}]/u
export const letters = (text: string): string =>
  [...text].filter((ch) => !SKIPPED.test(ch)).join('')

/**
 * Why `words` cannot be `cue`'s word table (one sentence naming the word), or null when it
 * can: each word `t0 < t1` within the cue, sorted and never overlapping, at most 500, the
 * words joined spelling the cue's text when spaces and punctuation are left out.
 */
export function wordsProblem(
  cue: Pick<CaptionCue, 'start' | 'end' | 'text'>,
  words: readonly CaptionWord[],
): string | null {
  if (!words.length) return 'give at least one word'
  if (words.length > MAX_WORDS) return `a cue holds at most ${MAX_WORDS} words`
  let last = cue.start
  for (const [i, w] of words.entries()) {
    if (!finite(w.t0) || !finite(w.t1) || typeof w.text !== 'string')
      return `word ${i} needs t0, t1 (ms) and text`
    if (!(w.t1 > w.t0)) return `word ${i} ends before it starts (t0 ${w.t0}, t1 ${w.t1})`
    if (w.t0 < cue.start) return `word ${i} starts before the cue (start ${cue.start} ms)`
    if (w.t1 > cue.end) return `word ${i} ends after the cue (end ${cue.end} ms)`
    if (w.t0 < last)
      return `word ${i} starts before word ${i - 1} ends: words are sorted and never overlap`
    last = w.t1
  }
  if (letters(words.map((w) => w.text).join('')) !== letters(cue.text))
    return "the words do not spell the cue's text (spaces and punctuation aside)"
  return null
}

/** the cue with its words when they keep the rules (whole ms), without them otherwise */
export function fitWords<C extends CaptionCue>(cue: C): C {
  const { words, ...rest } = cue
  if (!Array.isArray(words)) return words === undefined ? cue : (rest as C)
  const kept = words.map((w) => ({
    t0: Math.round(w?.t0),
    t1: Math.round(w?.t1),
    text: String(w?.text ?? ''),
  }))
  return wordsProblem(cue, kept) ? (rest as C) : ({ ...rest, words: kept } as C)
}

// A music clip's duck and the film's loudness range as a file keeps them (video.md, 4)

/** the ranges and defaults (dB down; ms) */
export const DUCK_AMOUNT = [1, 40, 12] as const
export const DUCK_ATTACK = [0, 2000, 150] as const
export const DUCK_RELEASE = [0, 2000, 400] as const

/** the film's loudness target's range, LUFS (`film.loudness`; video.md, 4, Loudness) */
export const LOUDNESS_MIN = -24
export const LOUDNESS_MAX = -10

const clampTo = (v: unknown, [lo, hi, rest]: readonly [number, number, number]): number =>
  finite(v) ? Math.min(hi, Math.max(lo, v)) : rest

/** a duck with every field in range (defaults filled in); undefined when `v` is not an object */
export function fitDuck(v: unknown): AudioDuck | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  return {
    amount: clampTo(o.amount, DUCK_AMOUNT),
    attack: Math.round(clampTo(o.attack, DUCK_ATTACK)),
    release: Math.round(clampTo(o.release, DUCK_RELEASE)),
  }
}

/** The dip a music clip uses during playback and export. */
export function duckOf(v: unknown): AudioDuck | undefined {
  if (v === false) return undefined
  return fitDuck(v) ?? { amount: DUCK_AMOUNT[2], attack: DUCK_ATTACK[2], release: DUCK_RELEASE[2] }
}
