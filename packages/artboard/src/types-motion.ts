// SPDX-License-Identifier: Apache-2.0
// The document's motion records (types.ts re-exports them): the motion seed and policy,
// a video's film post and the page camera.
import type { SfxId } from '@gladoffice/music-core/sfx-ids'

/** what auto-animate chose for the document, and its motion seed (docs/spec/motion.md, 1.9) */
export interface DocMotion {
  /** seeds every effect's randomness; absent: the template id, else the document id */
  seed?: string
  /** the motion family (docs/spec/motion.md, 3) */
  family?: string
  /** the effects the document draws from (docs/spec/motion.md, 7.5) */
  palette?: string[]
  version?: number
  /**
   * how a published website or app treats motion (docs/spec/motion.md, 9.27); absent:
   * `system`. Decks and designs ignore it
   */
  policy?: MotionPolicy
}

/**
 * A website's or app's motion for its visitors: none, none but the hover effects, the
 * visitor's system setting (`prefers-reduced-motion`), or full motion whatever the system
 * asks (docs/spec/motion.md, 9.27)
 */
export type MotionPolicy = 'never' | 'hover-only' | 'system' | 'always'

/**
 * A video's film post (docs/spec/motion/film-post.md, 11.1): motion blur in the export and
 * one grade and grain over every frame; an absent field is its default (video/film.ts)
 */
export interface FilmSettings {
  /** absent: on */
  motionBlur?: boolean
  /** degrees, 1–360; absent 180 */
  shutter?: number
  /** the most sub-frame samples of a moving layer, 2–16; absent 8 */
  samples?: number
  /** the grade: 0.5–1.5, 0.5–1.5 and 0–2; absent 1 */
  brightness?: number
  contrast?: number
  saturation?: number
  /** −1 (cool) … 1 (warm); absent 0 */
  temperature?: number
  /** 0–1; absent 0 */
  grain?: number
  vignette?: number
  /**
   * the export's mix normalised to this integrated loudness, LUFS (−24 to −10), true peak at
   * most −1 dBTP (docs/spec/video.md, 4, Loudness); absent: off
   */
  loudness?: number
  /** light that glows over the whole frame (motion/film-post.md, 11.8); absent: off */
  bloom?: FilmBloom
}

/** a film's bloom (docs/spec/motion/film-post.md, 11.8); an absent field is its default */
export interface FilmBloom {
  /** 0–0.95; absent 0.6: a channel above it blooms */
  threshold?: number
  /** 2–48, the near level's blur in output px of a 1080-line frame; absent 12 */
  radius?: number
  /** 0–2; absent 0.2 */
  gain?: number
  /** the gain keyframed on the film's clock (ms), at most 64; with keys `gain` is not used */
  keys?: { at: number; value: number; ease?: string }[]
}

/** a page camera move (docs/spec/motion.md, 5.1): the elements move by their depth */
export interface PageCamera {
  /** `push-in`, `pull-out` and `depth-parallax`: docs/spec/motion.md, 9.7 */
  move: 'drift' | 'push-in' | 'pull-out' | 'depth-parallax'
  /** the move of a layer at depth ±1, as a share of the page width (0.01); push-in and
   * pull-out: the page plane's scale change (0.05, 0.06) */
  amount?: number
  /** ms; default: the automatic sequence plus 4 s, or the page's own time */
  duration?: number
  /** which way the camera travels; default: chosen from the document's seed */
  direction?: 'right' | 'left' | 'up' | 'down'
}

/**
 * One interaction state of a web export's buttons, cards and pictures (`DocDesign.states`;
 * docs/spec/stylepick.md 5.8.8, Interaction states).
 */
export interface StateLook {
  /** the share of white or black a button's fill takes, 0–0.4 */
  tint: number
  /** px a card or picture rises (negative: sinks; a negative press lift sinks buttons too) */
  lift: number
  /** px blur of the soft shadow a lifted card or picture casts; 0 none */
  shadow: number
  /** ms */
  duration: number
  /** a CSS timing function: a keyword, `cubic-bezier()` or `steps()` */
  easing: string
}
/** hover and press; absent from a document: the export's defaults */
export interface InteractionStates {
  hover: StateLook
  press: StateLook
}

/**
 * A sound an effect or a page's transition plays (docs/spec/sound-effects.md): a built-in
 * sound's id (`@gladoffice/music-core/sfx`), or one an opened file brought, kept as it came
 */
export type EffectSound = SfxId | ImportedSound

/** a sound from an opened file: its file name and its bytes as a `data:audio/…;base64,` URL */
export interface ImportedSound {
  name: string
  src: string
}
