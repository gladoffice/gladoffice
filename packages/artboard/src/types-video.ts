// SPDX-License-Identifier: Apache-2.0
// A video's sound and caption records (types.ts re-exports them): audio clips, captions and
// a media element's clip settings.

import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { AudioSynth } from '@gladoffice/music-core/sfx-synth-shape'

export type { AudioSynth, SynthRecipe } from '@gladoffice/music-core/sfx-synth-shape'

/** how a video document plays a media element (docs/spec/video.md, 11) */
export interface MediaClip {
  /** ms into the source where playing starts (absent: 0) */
  offset?: number
  /** the playback rate, 0.25 to 4 (absent: 1) */
  rate?: number
  /** no sound */
  muted?: true
  /** sound fades, ms */
  fadeIn?: number
  fadeOut?: number
  /**
   * it stands still over the transition into its scene when the scene before has such a clip too
   * (a recorded talk's camera picture)
   */
  still?: true
  /** a recorded voice (docs/spec/video.md, 15): as on the Voice lane, music ducks under it */
  voice?: true
}

/** a sound on a video's audio lanes, on the video's clock (docs/spec/video.md, Audio tracks) */
export interface AudioClip {
  id: string
  /** the lane it sits on */ track: 'music' | 'sfx' | 'voice'
  /** a built-in sound's id (`@gladoffice/music-core/sfx`), or audio bytes as a data URL; "" with `synth` or `piece` */
  src: SfxId | string
  name: string
  /** ms on the video's clock when it starts */
  start: number
  /** ms played (after `offset`); a looped clip repeats its source after `offset` to fill it */
  duration: number
  /** ms into the source where playing starts (trim) */
  offset?: number
  /** 0 to 1, absent 1 */
  volume?: number
  /** ms */ fadeIn?: number
  fadeOut?: number
  loop?: boolean
  /** background music from the library: the piece's id (as `MediaElement.music`) */
  piece?: string
  /**
   * the piece's score as it was when the music was added, the library's `.gladmusic` file
   * as a data URL (a `media/<hash>.gladmusic` file in the package, shared by every clip of
   * the piece): what renders it again, never the library's current piece (video.md, 1,
   * Score snapshot); a template never carries it
   */
  score?: string
  /** the music's tempo, beats a minute (20–300): the timeline's beat grid (docs/spec/video.md, 3) */
  bpm?: number
  /** beats in a bar (1–16, absent 4): the meter's numerator */
  beatsPerBar?: number
  /** ms into the piece where `src` begins (the music picker's start trim, absent 0): the beat grid's origin */
  pieceStart?: number
  /** Music dips under voice by default. Use false to disable it or an object to set the dip. */
  duck?: false | AudioDuck
  /** played this many times as fast, the pitch following: 0.25 to 4, absent 1 */
  rate?: number
  /**
   * a synthesized sound effect (docs/spec/video.md, 1, Synthesized sound effects): Sound
   * effects lane only; `src` is "" and `piece` absent
   */
  synth?: AudioSynth
}

/** how a music clip ducks under the voice: dB down, ms to go down and to come back */
export interface AudioDuck {
  amount: number
  attack: number
  release: number
}

/** a caption on a video's clock, ms (docs/spec/video.md, 10) */
export interface CaptionCue {
  id: string
  start: number
  /** after `start`, at least 200 ms */
  end: number
  /** at most 500 characters; \n breaks a line */
  text: string
  /**
   * the words' times, ms on the video's clock: inside the cue, sorted, never overlapping,
   * spelling `text` (spaces and punctuation aside); karaoke colours (docs/spec/video.md, 10);
   * narration writes them from the speech's durations (docs/spec/tts.md 5)
   */
  words?: CaptionWord[]
}

/** one spoken word of a cue (docs/spec/video.md, 10, Word-timed captions) */
export interface CaptionWord {
  /** ms on the video's clock: spoken from */
  t0: number
  /** spoken until, after `t0` */
  t1: number
  text: string
}

/** how a video's captions look (docs/spec/video.md, 10); document content, never chrome */
export interface CaptionStyle {
  /** the font family; absent: the document's body font */
  font?: string
  /** a share of the frame's short side, 0.02 to 0.12; absent 0.05 */
  size?: number
  /** the text colour; absent #FFFFFF */
  color?: string
  /** behind the text: a dark translucent plate (absent), a dark outline, or nothing */
  background?: 'plate' | 'outline' | 'none'
  /** where the captions sit; absent bottom */
  position?: 'bottom' | 'top'
  /** a word-timed cue's words already spoken; absent `color` */
  readColor?: string
  /** a word-timed cue's words still to come; absent `color` */
  unreadColor?: string
}

/** a video's one caption track, sorted by start and never overlapping (docs/spec/video.md, 10) */
export interface Captions {
  cues: CaptionCue[]
  style?: CaptionStyle
}

/** background music's trim and fades over the piece's whole `length`, in seconds */
export interface MusicTrim {
  start: number
  end: number
  fadeIn: number
  fadeOut: number
  length: number
}
