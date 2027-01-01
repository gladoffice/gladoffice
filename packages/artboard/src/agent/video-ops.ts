// SPDX-License-Identifier: Apache-2.0
/**
 * The video ops of the design catalog (docs/spec/video.md, 6): scene lengths, element
 * times, retiming a step, the audio lanes, and the timeline `design read` shows of a video
 * document. Each op makes the change the timeline's own edit makes (video/ops.ts) with the
 * same pure helpers (video/model.ts, video/retime.ts, video/clips.ts) on the batch's draft,
 * so a batch is one undo step. Registered on use: by the in-app agent when a video document is open
 * (agent/lazy.ts), by the CLI on start. DOM-free and Node-free.
 */
import { z } from 'zod'
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { SFX_IDS, isSfxId } from '@gladoffice/music-core/sfx-ids'
import { sfxInfo } from '@gladoffice/music-core/sfx-list'
import { effectsOf } from '../animation/effects'
import { soundSummary } from '../sound/sounds'
import { VIDEO_MOTION_GUIDE, VIDEO_RECIPES_GUIDE } from './video-motion-guide'
import { VIDEO_EXPLAINER_GUIDE } from './video-explainer-guide'
import { musicOf } from '../photos/film'
import type { ArtboardDocument, AudioClip, Page } from '../types'
import {
  AUDIO_TRACKS,
  RATE_MAX,
  RATE_MIN,
  SCENE_MAX,
  SCENE_MIN,
  TIME_MIN,
  VIDEO_MAX,
  clampSceneLength,
  clampTime,
  isVideo,
  sceneLength,
  videoLength,
} from '../video/model'
import {
  CLIP_MIN,
  addClip,
  clipFromAudio,
  clipFromPiece,
  clipFromSound,
  fitClip,
  removeClip,
  updateClip,
  type ClipRefusal,
  type ClipResult,
} from '../video/clips'
import { beatGrid } from '../video/beats'
import { DUCK_AMOUNT, DUCK_ATTACK, DUCK_RELEASE, fitDuck } from '../video/duck'
import { autoSteps, retime } from '../video/retime'
import { playable } from '../video/media-clip'
import { audioLanes, sceneBlocks, sceneRows } from '../video/rows'
import { dropDesignOpGroup, registerDesignOpGroup, type DesignOpGroup } from './design-ops'
import {
  CAPTION_NOTES,
  CAPTION_SCHEMAS,
  applyCaptionOp,
  captionsSummary,
  isCaptionOp,
  type CaptionOp,
} from './video-captions'
import { SPEECH_SCHEMAS, applySpeechOp, isSpeechOp, type SpeechOp } from './video-speech'
import {
  TRANSCRIBE_SCHEMAS,
  applyTranscribeOp,
  isTranscribeOp,
  type TranscribeOp,
} from './video-transcribe'
import {
  FILM_NOTES,
  FILM_SCHEMAS,
  applyFilmOp,
  filmSummary,
  isFilmOp,
  type FilmOp,
} from './video-film'
import { element, elementId, pageIndex, pageRef, type OpContext, type OpRecord } from './op-common'
import {
  LIGHTFIELD_NOTES,
  LIGHTFIELD_SCHEMAS,
  applyLightFieldOp,
  isLightFieldOp,
  type LightFieldOp,
} from './video-lightfield'
import {
  CLIP_NOTES,
  CLIP_SCHEMAS,
  applyClipOp,
  clipSummary as mediaClipSummary,
  isClipOp,
  type ClipOp,
} from './video-clips'
import {
  CURSOR_NOTES,
  CURSOR_SCHEMAS,
  applyCursorOp,
  isCursorOp,
  type CursorOp,
} from './video-cursor'
import { ZOOM_NOTES, ZOOM_SCHEMAS, applyZoomOp, isZoomOp, type ZoomOp } from './video-zoom'

const ms = (what: string) => z.number().describe(`${what}, ms ≥ 0`)
const lane = z.enum(AUDIO_TRACKS).describe('music, sfx (sound effects) or voice')
const clipFields = {
  start: ms('when it starts on the video clock').optional(),
  duration: ms('how long it plays (a loop repeats its source to fill it)').optional(),
  offset: ms('where in the source it starts (trim)').optional(),
  volume: z.number().min(0).max(1).optional().describe('0 to 1 (default 1)'),
  fadeIn: z.number().min(0).optional().describe('ms'),
  fadeOut: z.number().min(0).optional().describe('ms'),
  loop: z.boolean().optional(),
  duck: z
    .union([
      z
        .object({
          amount: z
            .number()
            .min(DUCK_AMOUNT[0])
            .max(DUCK_AMOUNT[1])
            .optional()
            .describe(`dB down (default ${DUCK_AMOUNT[2]})`),
          attack: z
            .number()
            .min(DUCK_ATTACK[0])
            .max(DUCK_ATTACK[1])
            .optional()
            .describe(`ms it goes down before the voice (default ${DUCK_ATTACK[2]})`),
          release: z
            .number()
            .min(DUCK_RELEASE[0])
            .max(DUCK_RELEASE[1])
            .optional()
            .describe(`ms it comes back after (default ${DUCK_RELEASE[2]})`),
        })
        .strict(),
      z.literal(false),
      z.null(),
    ])
    .optional()
    .describe(
      'Music dips under voice by default. An object sets the dip, false turns it off, and null restores the default. On addAudioClip, null is the same as omitting duck.',
    ),
  rate: z
    .number()
    .min(RATE_MIN)
    .max(RATE_MAX)
    .nullable()
    .optional()
    .describe(
      `playback speed multiple, ${RATE_MIN} to ${RATE_MAX}, the pitch following (vary repeated sounds 0.9-1.1; null: 1)`,
    ),
}

const SCHEMAS = {
  setSceneLength: z
    .object({
      op: z.literal('setSceneLength'),
      page: pageRef,
      length: ms('the scene length').optional(),
      clip: elementId
        .optional()
        .describe(
          'instead of length: a video or audio element on this scene; the scene ends where it stops playing ((source − offset) / rate after its start)',
        ),
    })
    .strict()
    .describe(
      `How long a scene plays (${SCENE_MIN}-${SCENE_MAX} ms; the video at most 30 min): length, or clip to end it with a clip`,
    ),
  setElementTime: z
    .object({
      op: z.literal('setElementTime'),
      id: elementId,
      start: ms('shown from (default 0)').optional(),
      end: ms("shown until (default: the scene's end)").optional(),
    })
    .strict()
    .describe(
      "When an element shows on its scene's clock; its effects count from start. No start and end: the whole scene",
    ),
  retimeAnimation: z
    .object({
      op: z.literal('retimeAnimation'),
      id: elementId,
      index: z.number().int().min(0).describe("the effect's index in the element's animations"),
      start: ms("its start on the scene's clock").optional(),
      duration: ms('its length').optional(),
    })
    .strict()
    .describe(
      'Move a With the page step to an absolute start or change its length; every other step keeps its start',
    ),
  addAudioClip: z
    .object({
      op: z.literal('addAudioClip'),
      lane: lane
        .optional()
        .describe('default: sfx for a sound, music for a piece, voice for a file'),
      sound: z.string().optional().describe('a built-in sound, by id (sound_search)'),
      piece: z.string().optional().describe('a music library piece id'),
      file: z
        .string()
        .optional()
        .describe(
          'a local audio file path in the CLI; in the app "attachment:<index>", a sound the user attached',
        ),
      name: z.string().min(1).max(200).optional(),
      id: z.string().min(1).optional(),
      ...clipFields,
    })
    .strict()
    .describe(
      "Put a sound on an audio lane: give one of sound, piece or file. Default start 0, duration the source's (a loop, and a -loop sound, which loops unless loop is false: to the video's end). Returns the clip id",
    ),
  setAudioClip: z
    .object({ op: z.literal('setAudioClip'), id: z.string().describe('a clip id'), ...clipFields })
    .strict()
    .describe(
      'Move, trim, fade or loop an audio clip, set its volume or speed, or change how music ducks under voice',
    ),
  removeAudioClip: z
    .object({ op: z.literal('removeAudioClip'), id: z.string().describe('a clip id') })
    .strict()
    .describe('Remove an audio clip'),
  // captions (docs/spec/video.md, 10)
  ...CAPTION_SCHEMAS,
  // video and audio elements as clips (docs/spec/video.md, 11)
  ...CLIP_SCHEMAS,
  // the film post (docs/spec/motion/film-post.md, 11.5)
  ...FILM_SCHEMAS,
  // light fields (docs/spec/video.md, 14)
  ...LIGHTFIELD_SCHEMAS,
  // speech on the Voice lane (docs/spec/tts.md, 9)
  ...SPEECH_SCHEMAS,
  // captions from the video's speech (docs/spec/stt.md, 5)
  ...TRANSCRIBE_SCHEMAS,
  // a pointer moved like a hand (docs/spec/video.md, 6, Cursor path)
  ...CURSOR_SCHEMAS,
  // the camera over a screen recording (docs/spec/video.md, 15)
  ...ZOOM_SCHEMAS,
}

type VideoOp = Exclude<
  { [K in keyof typeof SCHEMAS]: z.infer<(typeof SCHEMAS)[K]> }[keyof typeof SCHEMAS],
  CaptionOp | ClipOp | FilmOp | LightFieldOp | SpeechOp | TranscribeOp | CursorOp | ZoomOp
>

/** a value outside its range: the op is refused naming the range */
function inRange(value: number, min: number, max: number, what: string): void {
  if (value >= min && value <= max) return
  throw new OpError(`${what} ${value} is outside ${min}-${max} ms`, 'out_of_range', {
    valid_range: [min, max],
  })
}

/** a clip on `page` and where it stops playing on the scene's clock (setSceneLength clip) */
function endingClip(doc: ArtboardDocument, page: Page, id: string, context: OpContext) {
  const { el, page: on } = element(doc, id)
  if (on !== page) throw new OpError(`"${id}" is not on this scene`)
  if (el.type !== 'media') throw new OpError(`"${id}" is no video or audio element`)
  // a clip this batch added has no length until the host gives it its file's
  const length = el.duration ? undefined : context.mediaLengths?.get(el.src)
  if (length) el.duration = length
  const plays = playable(el)
  if (!Number.isFinite(plays))
    throw new OpError(`"${id}" ${el.loop ? 'loops' : 'has no known length'}: give length instead`)
  return { el, end: Math.round((el.time?.start ?? 0) + plays) }
}

/** the source of an addAudioClip op as the host must read it, or null for a built-in sound */
const audioKey = (op: { piece?: unknown; file?: unknown }): string | null =>
  typeof op.piece === 'string'
    ? `piece:${op.piece}`
    : typeof op.file === 'string'
      ? `file:${op.file}`
      : null

/** `heard`: its length and beat too, of a file or of the video's own `clip` (photo-film.md) */
type AudioRequest = { index: number; op: string; key: string; heard?: true } & Partial<
  Record<'piece' | 'file', string> & { clip: AudioClip }
>

/** the sounds a batch's addAudioClip and addPhotos ops need, which the host reads before it runs */
export function audioRequests(
  ops: readonly unknown[],
  doc?: Pick<ArtboardDocument, 'audio'>,
): AudioRequest[] {
  return ops.flatMap((raw, index): AudioRequest[] => {
    const op = raw as { op?: unknown; piece?: unknown; file?: unknown } | null
    if (op?.op !== 'addAudioClip' && op?.op !== 'addPhotos') return []
    const key = audioKey(op)
    if (!key) {
      const clip = op.op === 'addPhotos' && doc ? musicOf(doc) : undefined
      return clip && clip.bpm === undefined
        ? [{ index, op: op.op, key: `clip:${clip.id}`, clip, heard: true as const }]
        : []
    }
    return [
      {
        index,
        op: op.op,
        key,
        ...(typeof op.piece === 'string' ? { piece: op.piece } : {}),
        ...(typeof op.file === 'string' && typeof op.piece !== 'string' ? { file: op.file } : {}),
        ...(op.op === 'addPhotos' && key.startsWith('file:') ? { heard: true as const } : {}),
      },
    ]
  })
}

/** why clips.ts refused a clip, as the op says it */
const REFUSED: Record<ClipRefusal, string> = {
  'too-big': 'the audio is over 50 MB',
  'not-audio': 'the source is not audio',
  'past-end': 'the clip would start at the 30-minute end',
}

/** a clip made by clips.ts, or the op refused with its reason */
function made(result: ClipResult): AudioClip {
  if (!result.ok) throw new OpError(REFUSED[result.reason])
  return result.clip
}

/** the lane an addAudioClip op puts its clip on: given, else by its source */
const laneOf = (op: Extract<VideoOp, { op: 'addAudioClip' }>) =>
  op.lane ?? (op.sound !== undefined ? 'sfx' : op.piece !== undefined ? 'music' : 'voice')

function addAudioClip(
  doc: ArtboardDocument,
  op: Extract<VideoOp, { op: 'addAudioClip' }>,
  context: OpContext,
): OpRecord {
  const given = [op.sound, op.piece, op.file].filter((v) => v !== undefined).length
  if (given !== 1) throw new OpError('give exactly one of sound, piece or file')
  if (op.sound !== undefined && !isSfxId(op.sound)) {
    const guess = didYouMean(op.sound, SFX_IDS)
    throw new OpError(`unknown sound "${op.sound}"`, 'target_not_found', {
      ...(guess ? { did_you_mean: guess } : {}),
    })
  }
  const read = op.sound === undefined ? context.audio?.get(audioKey(op)!) : undefined
  if (op.sound === undefined && !read)
    throw new OpError(
      op.piece !== undefined
        ? `music piece "${op.piece}" could not be read here`
        : `the audio file "${op.file}" could not be read here (local files: the CLI only; in the app, an attached sound)`,
      'target_not_found',
    )
  if (op.id !== undefined && doc.audio?.some((c) => c.id === op.id))
    throw new OpError(`clip id "${op.id}" is already used`)
  const length = videoLength(doc)
  const start = op.start ?? 0
  inRange(start, 0, Math.max(0, length - 1), 'start')
  const offset = op.offset ?? 0
  const known = op.sound !== undefined ? sfxInfo(op.sound).seconds * 1000 : read!.duration
  if (known !== undefined) inRange(offset, 0, Math.max(0, known - 1), 'offset')
  const rate = op.rate ?? 1
  // a loop sound loops unless the op says otherwise (docs/spec/sound-effects.md, SFX1)
  const loop = op.loop ?? (op.sound !== undefined && sfxInfo(op.sound).loop === true)
  const track = laneOf(op)
  if (op.duck != null && track !== 'music')
    throw new OpError('only a music clip ducks under the voice')
  // ms on the video's clock the source lasts at its rate
  const playable = known === undefined ? undefined : (known - offset) / rate
  if (op.duration !== undefined)
    inRange(
      op.duration,
      CLIP_MIN,
      loop || playable === undefined ? VIDEO_MAX : Math.max(CLIP_MIN, playable),
      'duration',
    )
  else if (playable === undefined && !loop)
    throw new OpError(
      'give duration (ms): the length of this audio is not known here (WAV files are measured)',
    )
  const rest = Math.max(CLIP_MIN, length - start)
  const duration = op.duration ?? (loop || playable === undefined ? rest : Math.min(playable, rest))
  // the clip as the timeline's pickers make it (video/clips.ts), then the op's own fields
  const seconds = (known ?? duration) / 1000
  const base = made(
    op.sound !== undefined
      ? clipFromSound(doc, sfxInfo(op.sound), start, track)
      : op.piece !== undefined
        ? clipFromPiece(doc, {
            src: read!.src,
            name: read!.name,
            piece: op.piece,
            seconds,
            volume: 1,
            loop: false,
            at: start,
            ...(read!.bpm !== undefined ? { bpm: read!.bpm } : {}),
            ...(read!.beatsPerBar !== undefined ? { beatsPerBar: read!.beatsPerBar } : {}),
            ...(read!.score ? { score: read!.score } : {}),
          })
        : clipFromAudio(doc, { lane: track, name: read!.name, src: read!.src, seconds, at: start }),
  )
  const clip = fitClip({
    ...base,
    track,
    ...(op.id !== undefined ? { id: op.id } : {}),
    ...(op.name !== undefined ? { name: op.name } : {}),
    duration,
    offset: op.offset,
    volume: op.volume,
    fadeIn: op.fadeIn,
    fadeOut: op.fadeOut,
    loop: loop || undefined,
    duck: op.duck === false ? false : fitDuck(op.duck),
    ...(op.rate != null ? { rate: op.rate } : {}),
  })
  doc.audio = addClip(doc, clip).audio
  return { op: op.op, created: clip.id, duration: clip.duration }
}

function clipOf(doc: ArtboardDocument, id: string): AudioClip {
  const clip = doc.audio?.find((c) => c.id === id)
  if (clip) return clip
  const ids = (doc.audio ?? []).map((c) => c.id)
  const guess = didYouMean(id, ids)
  throw new OpError(`no audio clip "${id}"`, 'target_not_found', {
    available: ids,
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

function applyVideoOp(
  doc: ArtboardDocument,
  op:
    | VideoOp
    | CaptionOp
    | ClipOp
    | FilmOp
    | LightFieldOp
    | SpeechOp
    | TranscribeOp
    | CursorOp
    | ZoomOp,
  context: OpContext,
): OpRecord {
  if (isSpeechOp(op)) return applySpeechOp(doc, op, context)
  if (isTranscribeOp(op)) return applyTranscribeOp(doc, op, context)
  if (isCursorOp(op)) return applyCursorOp(doc, op)
  if (isZoomOp(op)) return applyZoomOp(doc, op, context)
  if (isCaptionOp(op)) return applyCaptionOp(doc, op)
  if (isFilmOp(op)) return applyFilmOp(doc, op)
  if (isLightFieldOp(op)) return applyLightFieldOp(doc, op)
  if (isClipOp(op)) return applyClipOp(doc, op)
  switch (op.op) {
    case 'setSceneLength': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if ((op.length === undefined) === (op.clip === undefined))
        throw new OpError('setSceneLength takes length or clip, one of them')
      const clip = op.clip === undefined ? undefined : endingClip(doc, page, op.clip, context)
      const length = clip ? clip.end : op.length!
      // the whole video stays within 30 minutes
      const others = videoLength({ pages: doc.pages.filter((p) => p !== page) })
      inRange(
        length,
        SCENE_MIN,
        page.hidden ? SCENE_MAX : Math.min(SCENE_MAX, VIDEO_MAX - others),
        'length',
      )
      page.advanceAfter = clampSceneLength(length)
      // the clip shows to the new end
      if (clip?.el.time) clip.el.time = { ...clip.el.time, end: page.advanceAfter }
      return { op: op.op, page: page.id }
    }
    case 'setElementTime': {
      const { el, page } = element(doc, op.id)
      const scene = sceneLength(page)
      const start = op.start ?? 0
      inRange(start, 0, scene - TIME_MIN, 'start')
      const end = op.end ?? scene
      inRange(end, start + TIME_MIN, scene, 'end')
      const fitted = clampTime({ start, end }, scene)
      if (fitted) el.time = fitted
      else delete el.time
      return { op: op.op, id: el.id }
    }
    case 'retimeAnimation': {
      if (op.start === undefined && op.duration === undefined)
        throw new OpError('give start and/or duration')
      const { el, page } = element(doc, op.id)
      const effects = effectsOf(el)
      if (op.index >= effects.length)
        throw new OpError(
          effects.length
            ? `element "${op.id}" has effects 0-${effects.length - 1}`
            : `element "${op.id}" has no effects`,
          'out_of_range',
          { valid_range: [0, Math.max(0, effects.length - 1)] },
        )
      const step = autoSteps(page).find((s) => s.id === el.id && s.index === op.index)
      if (!step)
        throw new OpError(
          `effect ${op.index} of "${op.id}" is a ${effects[op.index]!.trigger} step: only steps With the page are retimed`,
        )
      const scene = sceneLength(page)
      if (op.start !== undefined) inRange(op.start, step.shift, scene, 'start')
      if (op.duration !== undefined) inRange(op.duration, 0, scene, 'duration')
      retime(
        page,
        { id: el.id, index: op.index },
        {
          ...(op.start !== undefined ? { start: op.start } : {}),
          ...(op.duration !== undefined ? { duration: op.duration } : {}),
        },
      )
      return { op: op.op, id: el.id, index: op.index, page: page.id }
    }
    case 'addAudioClip':
      return addAudioClip(doc, op, context)
    case 'setAudioClip': {
      const clip = clipOf(doc, op.id)
      const { op: _op, id: _id, ...patch } = op
      if (!Object.keys(patch).length) throw new OpError('give a field to change')
      if (patch.start !== undefined)
        inRange(patch.start, 0, Math.max(0, videoLength(doc) - 1), 'start')
      if (patch.duration !== undefined) inRange(patch.duration, CLIP_MIN, VIDEO_MAX, 'duration')
      if (patch.duck != null && clip.track !== 'music')
        throw new OpError(`clip "${clip.id}" is on the ${clip.track} lane: only a music clip ducks`)
      const { duck, rate, ...rest } = patch
      doc.audio = updateClip(doc, clip.id, {
        ...rest,
        ...(duck !== undefined ? { duck: duck === false ? false : fitDuck(duck) } : {}),
        ...(rate !== undefined ? { rate: rate ?? undefined } : {}),
      }).audio
      return { op: op.op, id: clip.id }
    }
    case 'removeAudioClip': {
      clipOf(doc, op.id)
      const left = removeClip(doc, op.id).audio
      if (left) doc.audio = left
      else delete doc.audio
      return { op: op.op, id: op.id }
    }
  }
}

// ── reading ────────────────────────────────────────────────────────────

/** a clip as `design read` shows it: its source by name or id, never its bytes */
function clipSummary(c: AudioClip) {
  return {
    id: c.id,
    lane: c.track,
    name: c.name,
    start: c.start,
    duration: c.duration,
    ...(c.offset ? { offset: c.offset } : {}),
    ...(c.volume !== undefined ? { volume: c.volume } : {}),
    ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}),
    ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}),
    ...(c.loop ? { loop: true } : {}),
    ...(c.duck !== undefined ? { duck: c.duck } : {}),
    ...(c.rate !== undefined ? { rate: c.rate } : {}),
    ...(c.piece ? { piece: c.piece } : {}),
    ...(c.bpm !== undefined ? { bpm: c.bpm } : {}),
    ...(c.beatsPerBar !== undefined ? { beatsPerBar: c.beatsPerBar } : {}),
    ...(isSfxId(c.src) ? { sound: c.src } : {}),
    ...(c.synth ? { synth: c.synth } : {}),
  }
}

/**
 * A video's timeline (docs/spec/video.md, 6, Read): its length; each scene with its start,
 * length, transition, and each element's time and motions at their absolute starts on the
 * scene's clock; the audio lanes. `only` narrows the scenes to one page.
 */
function describeVideo(doc: ArtboardDocument, only?: number) {
  const blocks = new Map(sceneBlocks(doc).map((b) => [b.index, b]))
  const scenes = doc.pages.flatMap((page, index) => {
    if (only !== undefined && index !== only) return []
    const block = blocks.get(index)
    const length = sceneLength(page)
    const elements = sceneRows(page, length).map((row) => ({
      id: row.id,
      ...(row.el.name ? { name: row.el.name } : {}),
      type: row.el.type,
      start: row.start,
      end: row.end,
      ...mediaClipSummary(row.el),
      ...(row.segments.length
        ? {
            motions: row.segments.map((s) => {
              const owner = s.ref.id === row.id ? row.el : findIn(page, s.ref.id)
              const a = owner ? effectsOf(owner)[s.ref.index] : undefined
              return {
                ...(s.ref.id !== row.id ? { id: s.ref.id } : {}),
                index: s.ref.index,
                effect: s.effect,
                trigger: a?.trigger ?? 'auto',
                start: s.start,
                ...(s.kind === 'loop' ? { until: s.end } : { duration: s.end - s.start }),
                ...(a?.sound ? { sound: soundSummary(a.sound) } : {}),
              }
            }),
          }
        : {}),
    }))
    return [
      {
        page: index,
        id: page.id,
        ...(block ? { start: block.start } : { hidden: true }),
        length,
        ...(page.transition ? { transition: page.transition } : {}),
        ...(page.transitionSound ? { transitionSound: soundSummary(page.transitionSound) } : {}),
        elements,
      },
    ]
  })
  const grid = beatGrid(doc)
  return {
    video: {
      length: videoLength(doc),
      // the music's beats (docs/spec/video.md, 3, Beat grid): beat n at firstBeat + n × 60000 / bpm
      ...(grid
        ? {
            beats: {
              bpm: grid.bpm,
              beatsPerBar: grid.beatsPerBar,
              firstBeat: Math.round(grid.origin * 1000) / 1000,
            },
          }
        : {}),
      scenes,
      audio: Object.fromEntries(audioLanes(doc).map((l) => [l.track, l.clips.map(clipSummary)])),
      ...captionsSummary(doc),
      ...filmSummary(doc),
    },
  }
}

function findIn(page: Page, id: string) {
  const walk = (els: Page['elements']): Page['elements'][number] | undefined => {
    for (const el of els) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = walk(el.children)
        if (hit) return hit
      }
    }
  }
  return walk(page.elements)
}

const NOTES = [
  'A video: pages are scenes played in order; each lasts its length (default 5000 ms; the video at most 30 minutes). Add, copy, remove and move scenes with addPage, removePage and moveSlide.',
  "Times are ms. An element shows from start to end on its scene's clock (setElementTime); its effects without at count from its start; an effect's at is on the scene's clock, not the element's (guide keyframes).",
  "Triggers: With the page (auto) and loop only; a click step plays as an automatic one. retimeAnimation sets one step's absolute start; addAnimation, setAnimation, setTransition and setCamera: guide animation; every effect, transition and camera move a video takes: guide effects.",
  'Audio lanes music, sfx and voice on the video clock: addAudioClip with sound (built-in), piece (music library) or file (a local audio file, the CLI); setAudioClip; removeAudioClip. Audio bytes never come from you. Music dips under voice by default (12 dB, 150 ms attack, 400 ms release). A duck object sets the dip, false turns it off, and setAudioClip with duck null restores the default. A sound repeated several times: a rate per repeat (0.94, 1.06) so it never sounds like a machine gun. setFilm loudness -14 normalises the export to -14 LUFS with the true peak at most -1 dBTP.',
  'Narration: tts speaks text offline (Chinese and English) onto the Voice lane at `at` ms with word-timed captions, replacing the captions under it.',
  "transcribeCaptions turns the video's speech (the Voice lane and the clips' own sound) into word-timed captions on the device, replacing all captions; then fix names and terms with setCaption.",
  'A Music clip of a library piece has the tempo: design read shows video.beats { bpm, beatsPerBar, firstBeat } when one has; beat n is at firstBeat + n × 60000 / bpm ms on the video clock, so place cuts and hits on beats.',
  'design read shows video: { length, scenes: [{ page, start, length, transition, elements: [{ id, start, end, motions: [{ index, effect, trigger, start, duration }] }] }], audio: { music, sfx, voice }, captions? }.',
  ...CAPTION_NOTES,
  ...CLIP_NOTES,
  ...FILM_NOTES,
  ...LIGHTFIELD_NOTES,
  ...CURSOR_NOTES,
  ...ZOOM_NOTES,
]

const PROMPT =
  'This document is a video: pages are scenes played one after another, each for its length. design_read shows its timeline under video (scene lengths, element times, motions with their absolute starts, audio clips). Use the triggers With the page and loop only, never on click. Change timing, sound and captions with the video ops (guide video). Before you make or rework its motion, read guide video-motion. Asked for a new video, first reply with the treatment and the shot table in the format of that guide (with its observe column), then wait for the user to confirm or change it, and only then call the ops. Export only when the user asks: export_video opens the Export dialog set as asked, and the user presses Export.'

/** the video op group (design-ops.ts, DesignOpGroup) */
const VIDEO_OPS: DesignOpGroup = {
  name: 'video',
  summary:
    'a video: scene lengths, element times, retiming, audio clips, captions, media clips, the film look, light fields',
  schemas: SCHEMAS,
  accepts: isVideo,
  refusal: 'this op works on a video document only (kind video)',
  apply: (doc, op, context) =>
    applyVideoOp(
      doc,
      op as
        | VideoOp
        | CaptionOp
        | ClipOp
        | FilmOp
        | LightFieldOp
        | SpeechOp
        | TranscribeOp
        | CursorOp
        | ZoomOp,
      context,
    ),
  describe: describeVideo,
  notes: NOTES,
  topics: [
    {
      name: 'video-motion',
      summary:
        'motion craft for a video: shots, beats, easing, cuts, photos, footage, a software demo',
      text: () => VIDEO_MOTION_GUIDE,
    },
    {
      name: 'video-recipes',
      summary:
        'video recipes with numbers: caused cuts, a software demo, a subject that acts, a score of its own, light fields',
      text: () => VIDEO_RECIPES_GUIDE,
    },
    {
      name: 'video-explainer',
      summary:
        'explainer and diagram videos: one point, positions from formulas, labels on the word',
      text: () => VIDEO_EXPLAINER_GUIDE,
    },
  ],
  prompt: PROMPT,
}

/** adds the video ops to the design catalog (once) */
export function registerVideoOps(): void {
  registerDesignOpGroup(VIDEO_OPS)
}

/** takes them out again: the in-app agent's catalog of a document of another kind */
export function dropVideoOps(): void {
  dropDesignOpGroup(VIDEO_OPS.name)
}
