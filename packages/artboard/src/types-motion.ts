// SPDX-License-Identifier: Apache-2.0
// The document's motion records (types.ts re-exports them): the effects' ids, the motion
// seed and policy, a video's film post and the page camera.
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
  move: 'drift' | 'push-in' | 'pull-out' | 'depth-parallax' | 'rack-focus'
  /** the move of a layer at depth ±1, as a share of the page width (0.01); push-in and
   * pull-out: the page plane's scale change (0.05, 0.06); rack-focus: the blur of a layer one
   * depth out of focus (0.005) */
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

export type AnimationEffect =
  | 'fade'
  | 'fly-left'
  | 'fly-right'
  | 'fly-up'
  | 'fly-down'
  | 'zoom'
  | 'wipe'
  | 'typewriter'
  /** a figure's number rolls up from 0 while it fades in (animation/countup.ts) */
  | 'count-up'
  /** media only: PowerPoint's Play, Pause and Stop media animations */
  | 'play'
  | 'pause'
  | 'stop'
  /** emphasis: plays and returns to the element as it is */
  | 'pulse'
  | 'spin'
  | 'grow'
  | 'teeter'
  /** exit: plays and leaves the element hidden */
  | 'disappear'
  | 'fade-out'
  | 'fly-out-down'
  | 'fly-out-up'
  | 'fly-out-left'
  | 'fly-out-right'
  | 'wipe-out'
  | 'zoom-out'
  | 'shrink-turn'
  /** a motion path: the element travels along `ElementAnimation.path` */
  | 'path'
  /** websites: moves by the element's depth as its section scrolls past (trigger `scroll`) */
  | 'scroll-parallax'
  /** batch 1, part 1 (docs/spec/motion.md, 9.7): springs and handmade entrances */
  | 'rise'
  | 'scale-in'
  | 'drop'
  | 'squash-pop'
  | 'stop-motion'
  | 'stamp'
  | 'tape'
  | 'cutout-drop'
  /** drawing lines: strokes, text marks and routes */
  | 'draw-on'
  | 'line-boil'
  | 'underline-draw'
  | 'highlighter'
  | 'route-draw'
  /** loops (trigger `loop`; `sheen` also plays once) */
  | 'float'
  | 'rotate-loop'
  | 'heartbeat'
  | 'sheen'
  /** websites and apps: trigger `hover` */
  | 'hover-lift'
  | 'hover-zoom'
  | 'hover-fill'
  | 'hover-underline'
  /** the humour families (docs/spec/motion.md, 3.12 and 9.8) */
  | 'window-drag'
  | 'popup-slam'
  | 'wordart-bounce'
  | 'caption-slam'
  | 'crash-zoom'
  | 'annotate'
  | 'tier-drop'
  | 'chat-pop'
  | 'danmaku'
  | 'deep-fry'
  | 'blink'
  | 'rainbow-cycle'
  | 'glitter'
  | 'stuck-progress'
  | 'hourglass'
  | 'fireworks'
  | 'cursor-trail'
  /** masks and pictures, text and numbers, material reveals and assembly signatures (docs/spec/motion.md, 9.9) */
  | 'iris'
  | 'diagonal-wipe'
  | 'barn-door'
  | 'wheel'
  | 'blinds'
  | 'torn-reveal'
  | 'focus-in'
  | 'colour-in'
  | 'ken-burns'
  | 'polaroid'
  | 'film-develop'
  | 'spotlight'
  | 'light-sweep'
  | 'text-rise'
  | 'text-blur'
  | 'text-pop'
  /** one text showing several words in turn (docs/spec/motion.md, 9.35) */
  | 'word-swap'
  /** an AI answer streaming in: uneven bursts, a blur-in each, a head dot (motion.md, 9.37) */
  | 'text-stream'
  | 'track-in'
  | 'odometer'
  | 'flip-board'
  | 'decode'
  | 'chalk-write'
  | 'neon-on'
  | 'ink-roll'
  | 'brush-reveal'
  | 'hatch-in'
  | 'scribble-in'
  | 'ink-bleed'
  | 'plate-register'
  | 'layer-stack'
  | 'fold-up'
  | 'grid-slide'
  | 'grid-push'
  | 'parts-reveal'
  | 'fan-reveal'
  | 'blueprint-build'
  | 'glass-focus'
  | 'block-slam'
  /** batch 2 (docs/spec/motion.md, 9.10): charts, orders, particles and ambient, morph */
  | 'chart-grow'
  | 'progress-fill'
  | 'bar-race'
  /** a pointer tour on a chart's parts (docs/spec/motion/build-batches.md, Chart focus) */
  | 'chart-focus'
  | 'card-flip'
  | 'confetti'
  | 'fall-loop'
  | 'twinkle'
  | 'breeze'
  | 'shape-morph'
  /**
   * batch 3, the app and material half (docs/spec/motion.md, 9.12): the press (trigger
   * `hover`), a nested zoom loop and the material signatures
   */
  | 'tap-press'
  | 'infinite-zoom'
  | 'carve'
  | 'drip'
  | 'build-up'
  | 'mesh-drift'
  | 'film-burn'
  /** batch 3, the scroll half (docs/spec/motion.md, 9.11): websites, trigger `scroll` */
  | 'scroll-scrub'
  | 'pin-scrub'
  | 'sticky-stack'
  | 'h-scroll'
  | 'fixed-backdrop'
  | 'scroll-theme'
  | 'scroll-fade'
  | 'scroll-value'
  /** batch 3: a ticker (trigger `loop`) and a tilting card (trigger `hover`) */
  | 'marquee'
  | 'hover-tilt'
  /** the gallery effects (docs/spec/motion.md, 9.13); the group ones play on its children */
  | 'radial-stagger'
  | 'ripple-ring'
  | 'quake'
  | 'needle-sweep'
  | 'neon-strike'
  | 'skew-settle'
  | 'deal'
  | 'explode'
  | 'callout-draw'
  | 'inscribe'
  | 'pendulum'
  | 'fire-flicker'
  | 'lamp-flicker'
  | 'letters-converge'
  | 'slider-reveal'
  | 'row-build'
  /** batch 4 (docs/spec/motion.md, 9.14): shader backgrounds, the turntable, variable axes */
  | 'shader-bg'
  | 'turntable-3d'
  | 'axis-morph'
  | 'axis-lens'
  | 'axis-wave'
  /** Living Photo's clock on a picture (docs/spec/living-photo.md, 2) */
  | 'living-photo'
  /** the signature effects (docs/spec/motion.md, 9.17) */
  | 'stitch'
  | 'weave'
  | 'pull-print'
  | 'cut-unfold'
  | 'fold-unfold'
  | 'tile-flip'
  | 'lead-light'
  | 'pattern-grow'
  | 'backlight'
  | 'halftone-develop'
  | 'dab-in'
  | 'spray-in'
  | 'pixel-resolve'
  | 'paint-fill'
  | 'key-block'
  | 'iso-build'
  | 'glitch-in'
  | 'crt-on'
  | 'smear-in'
  | 'stomp'
  | 'scroll-unroll'
  /** gaps the flagship designers found (docs/spec/motion.md, 9.20) */
  | 'blur-in'
  | 'wiggle'
  | 'shake'
  | 'glow-up'
  /** the families' last effects (docs/spec/motion.md, 9.38) */
  | 'scan'
  | 'brush-write'
  | 'contour-rise'
  | 'gate-weave'
  | 'neon-hum'
  /** a video's custom motion: keyframes in `params.kf` (docs/spec/video.md, 5) */
  | 'keyframes'
