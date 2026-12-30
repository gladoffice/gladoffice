// SPDX-License-Identifier: Apache-2.0
/** The Audio controller's own shapes, constants and helpers (controller.svelte.ts). */
import {
  isSilent,
  mixSteps,
  remap,
  type AudioDoc,
  type Channels,
  type Track,
} from '@gladoffice/audio-core'
import { isScore } from '@gladoffice/audio-core/score-source'
import type { Spoken } from '@gladoffice/audio-core/ops'

/** The track plays as recorded: from 0, whole or cut into clips that adjoin, nothing set on it. */
export function asRecorded(track: Track): boolean {
  if (track.mute || track.volume !== 1 || track.pan || track.ducking || track.curves) return false
  let end = 0
  return [...track.clips]
    .sort((a, b) => a.at - b.at)
    .every((clip) => {
      const adjoins = clip.at === end
      end += clip.length
      return adjoins && (clip.volume ?? 1) === 1 && !clip.fadeIn && !clip.fadeOut
    })
}

/**
 * A single mono or stereo track at volume 1 with one clip from 0: its own samples play as
 * the mix (no copy of a long file); undefined when the sound must be mixed.
 */
function ownSamples(doc: AudioDoc): Channels | undefined {
  const [track] = doc.tracks
  const clip = track?.clips[0]
  if (
    doc.channelCount > 2 ||
    doc.tracks.length !== 1 ||
    !track ||
    !clip ||
    track.clips.length !== 1 ||
    !asRecorded(track) ||
    // a silence holds no samples: mixed, as zeros
    isSilent(clip.source) ||
    clip.source.length !== doc.channelCount
  )
    return undefined
  return clip.source.map((c) => c.subarray(clip.offset, clip.offset + clip.length))
}

/** what Play plays, kept until an edit: the player knows a sound it holds by its channels */
export class HeardMix {
  #made: { tracks: unknown; channels: Channels } | undefined

  /** the sound when it needs no work: the mix made since the last edit, or `ownSamples` */
  ready(doc: AudioDoc): Channels | undefined {
    const { tracks } = doc
    if (this.#made?.tracks !== tracks) {
      const channels = ownSamples(doc)
      if (!channels) return undefined
      this.#made = { tracks, channels }
    }
    return this.#made.channels
  }

  *make(doc: AudioDoc): Generator<void, Channels> {
    const ready = this.ready(doc)
    if (ready) return ready
    const { tracks } = doc
    const mix = yield* mixSteps(doc)
    // surround is heard mixed down to stereo, as MP3 and Opus save it
    const channels = mix.length > 2 ? remap(mix, 2) : mix
    this.#made = { tracks, channels }
    return channels
  }
}

/** what the speech dialog hands back (`@gladoffice/tts-ui`'s SpeechDialogResult) */
export interface SpeechMade {
  speech: Spoken
  text: string
  voice: string
  speed: number
  speechLang: 'zh' | 'en'
}

/** the `tts` op of what the dialog handed back */
export const speechOp = ({ text, voice, speed, speechLang }: SpeechMade) => ({
  op: 'tts',
  text,
  voice,
  speed,
  lang: speechLang,
})

export interface Selection {
  track: string
  /** frames; start === end is the cursor */
  start: number
  end: number
}

/** the score whose clip is at the cursor, the upper one where clips overlap */
export const scoreAt = (doc: AudioDoc, { track, start }: Selection): Channels | undefined =>
  [...(doc.tracks.find((t) => t.id === track)?.clips ?? [])]
    .reverse()
    .find((c) => c.at <= start && start < c.at + c.length && isScore(c.source))?.source

/** seconds of a preview */
export const PREVIEW = 10

/** a long action under way (docs/spec/audio.md, Long actions) */
export interface Task {
  /** its step, in the UI language */
  label: () => string
  /** the share done, where the work counts it */
  progress?: number
  /** stops it; none for work that must not be lost (a recording's decoding) */
  cancel?: () => void
}

/** the task's step and its share done, as the toolbar and a dialog show it */
export function taskText(task: Task, lang: string): string {
  if (task.progress === undefined) return task.label()
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 })
  return `${task.label()} ${percent.format(task.progress)}`
}

/** the ops that add a take at `at` seconds, under the first free name `nameOf` gives */
export function takeOps(doc: AudioDoc, nameOf: (n: number) => string, at: number) {
  const names = new Set(doc.tracks.map((t) => t.name))
  let n = 1
  while (names.has(nameOf(n))) n++
  const name = nameOf(n)
  const [only] = doc.tracks
  const empty = doc.tracks.length === 1 && only && !only.clips.length
  const ops = [
    ...(empty ? [{ op: 'removeTrack', track: only.id }] : []),
    { op: 'addTrack', name, file: name, at },
  ]
  return { name, ops }
}

/** the sound last played, for a seek or a resume that goes on with it */
export interface Heard {
  channels: Channels
  tracks: unknown
  loop?: [number, number]
  /** the range being played, taken when it started: a seek stays inside it */
  start: number
  until?: number
}

/** the user's own Cancel */
export const cancelled = (error: unknown) =>
  (error as { name?: unknown } | null)?.name === 'AbortError'
