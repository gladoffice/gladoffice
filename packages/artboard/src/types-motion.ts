// SPDX-License-Identifier: Apache-2.0
// The document's motion records (types.ts re-exports them): the motion seed and policy,
// and a video's film post.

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
}
