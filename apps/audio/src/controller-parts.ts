// SPDX-License-Identifier: Apache-2.0
/** The Audio controller's own shapes and constants (controller.svelte.ts). */
import type { Channels } from '@gladoffice/audio-core'
import type { Spoken } from '@gladoffice/audio-core/ops'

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
