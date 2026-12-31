// SPDX-License-Identifier: Apache-2.0
/**
 * The file a decoded sound came from (docs/format/gladaudio.md, Media): a clip's source is
 * decoded samples, and a project keeps the bytes the user imported or recorded, never
 * encoded again. Whoever decodes a file for a clip (the editor's import, join and recording,
 * the project reader, the CLI) notes its bytes here by the decoded channels; a source with no
 * note (an effect's result, a built-in sound) is written as a render source on save.
 */
import type { Channels } from './model'
import { noteSpeakers, speakersOf } from './speakers'

export interface SourceMedia {
  /** the file's bytes, as they were given; never a saved project's, which would hold it whole */
  readonly bytes: Uint8Array
  /** the rate, channel count and frames its decoder gave, before conversion to the project */
  readonly rate: number
  readonly channels: number
  readonly frames: number
  /** the name of the file it came from, for people */
  readonly name?: string
  /** `import` (absent), `recording`, `render` or a later name */
  readonly origin?: string
  /** data of the project's own kept verbatim (a source's `extensions`) */
  readonly extensions?: Record<string, unknown>
  /** its entry, `media/<16 hex>.<ext>`, once known */
  file?: string
}

const notes = new WeakMap<Channels, SourceMedia>()

/** the file behind these channels, if one was noted */
export const sourceMediaOf = (channels: Channels): SourceMedia | undefined => notes.get(channels)

/** the sound each source is a version of, once one was put in another's place */
const sounds = new WeakMap<Channels, object>()

/** `next` takes the place of `old`: from now on they are two versions of one sound */
export function keepVersion(old: Channels, next: Channels): void {
  const sound = sounds.get(old) ?? {}
  sounds.set(old, sound).set(next, sound)
}

/**
 * The source a pasted clip plays (docs/spec/audio.md, Score tracks): its own, but where the
 * project plays another version of that sound, a new source of the same samples and file.
 */
export function pastedSource(source: Channels, played: readonly Channels[]): Channels {
  const sound = sounds.get(source)
  if (!sound || played.includes(source) || !played.some((s) => sounds.get(s) === sound))
    return source
  const own = noteSpeakers([...source], speakersOf(source))
  const media = notes.get(source)
  return media ? keepSourceMedia(own, media) : own
}

/** note the file behind these channels (the channels the clips will hold); returns them */
export function keepSourceMedia(channels: Channels, media: SourceMedia): Channels {
  notes.set(channels, media)
  return channels
}
