// SPDX-License-Identifier: Apache-2.0
/** The Audio controller's own shapes, constants and helpers (controller.svelte.ts). */
import { isSilent, type AudioDoc, type Channels } from '@gladoffice/audio-core'
import type { Spoken } from '@gladoffice/audio-core/ops'

/**
 * A single mono or stereo track at volume 1 with one clip from 0: its own samples play as
 * the mix (no copy of a long file); undefined when the sound must be mixed.
 */
export function ownSamples(doc: AudioDoc): Channels | undefined {
  const [track] = doc.tracks
  const clip = track?.clips[0]
  if (
    doc.channelCount > 2 ||
    doc.tracks.length !== 1 ||
    !track ||
    !clip ||
    track.clips.length !== 1 ||
    track.mute ||
    track.volume !== 1 ||
    track.pan ||
    track.ducking ||
    (clip.volume ?? 1) !== 1 ||
    clip.fadeIn ||
    clip.fadeOut ||
    clip.at !== 0 ||
    // a silence holds no samples: mixed, as zeros
    isSilent(clip.source) ||
    clip.source.length !== doc.channelCount
  )
    return undefined
  return clip.source.map((c) => c.subarray(clip.offset, clip.offset + clip.length))
}

/** what the speech dialog hands back (`@gladoffice/tts-ui`'s SpeechDialogResult) */
export interface SpeechMade {
  speech: Spoken
  text: string
  voice: string
  speed: number
  speechLang: 'zh' | 'en'
}

export interface Selection {
  track: string
  /** frames; start === end is the cursor */
  start: number
  end: number
}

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
