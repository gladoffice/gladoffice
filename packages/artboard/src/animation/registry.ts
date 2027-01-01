// SPDX-License-Identifier: Apache-2.0
// What a motion effect is (docs/spec/motion.md, 2 and "Adding an effect"): one module per
// effect under ./effects, each a pure description the sampler, the live player, the HTML
// export and the PowerPoint export read.
import type { MotionFrame, MotionKeyframe } from './frame'
import type { LensPlan } from './lens'
import type { MaskPlan, OverlayPlan, SegmentPlan, StylePlan } from './pieces'
import type { ShaderPlan } from './shader'
import type { LivingPlan } from '@gladoffice/living-photo'
import type { LivingContext } from './living'

export type MotionKind =
  | 'entrance'
  | 'emphasis'
  | 'exit'
  | 'path'
  | 'media'
  | 'loop'
  | 'hover'
  | 'scroll'
  | 'camera'
  | 'transition'

export type ParamValue = number | string | boolean

export interface EffectContext {
  /** the element's box in page px and its own rotation */
  box: { x: number; y: number; width: number; height: number; rotation: number }
  page: { width: number; height: number }
  /** the turn of the groups it is in, degrees (PowerPoint's presets: preset-player.ts) */
  turned?: number
  /** the deck's theme colours by slot, and the own colours the element can paint (the same) */
  scheme?: Record<string, string>
  paint?: { fill?: string; stroke?: string; text?: true }
  /** the effect's parameters: its defaults with the element's own on top */
  params: Record<string, ParamValue>
  /** the element's seed (random.ts seedOf) */
  seed: number
  /** the element's depth (docs/spec/motion.md, 5.2): −1 far … 1 near, null fixed */
  depth: number | null
  /** ms */
  duration: number
  /** what the element is: an image, a text box … */
  type: string
  /** the element's text (text effects) */
  text?: string
  /** its font size, page px, and whether the effect is on one paragraph of it (PowerPoint's presets) */
  em?: number
  para?: true
  /** a motion path's path data, and where earlier paths left the element (page px) */
  path?: string
  at?: { x: number; y: number }
  // batch 1, part 1 (docs/spec/motion.md, 9.7)
  /** the element's own stroke as path data in its box (px): a line, a connector, a shape's outline */
  route?: string
  /** its strokes are drawn line kinds: filled outlines, not SVG strokes */
  drawn?: true
  /** the effect plays with the `loop` trigger (docs/spec/motion.md, 9.8) */
  loop?: boolean
  /** an effect played on each paragraph (`paragraphs`): which one, of how many */
  part?: { index: number; count: number }
  // batch 1, part 2 (docs/spec/motion.md, 9.9)
  /** a text effect's segments (ElementAnimation.split) and the element's own easing */
  split?: 'line' | 'word' | 'grapheme'
  easing?: string
  /** a shape's library id (`ShapeElement.shapeId`): what it is meant to be (a ring, a bar) */
  shape?: string
  /**
   * the CSS easing runtime pieces (overlays, styles) play with so they keep the element's
   * timing, steps and springs included (easing.ts `runtimeEasing`; set when compiled)
   */
  ease?: string
  /** a shape without an outline (ShapeBody draws a stroke only with a width) */
  bare?: true
  /** WordArt's warped text: a picture, with no words or letters to move */
  warped?: true
  // batch 2 (docs/spec/motion.md, 9.10)
  /**
   * a chart's type, number of categories and first series (its parts are `part`); every
   * series' values and the series drawn as lines (chart-focus)
   */
  chart?: {
    type: string
    categories: number
    values: (number | null)[]
    series?: (number | null)[][]
    lines?: number[]
  }
  // batch 4 (docs/spec/motion.md, 9.14)
  /** the element's id (a shader's noise offset: every renderer draws it without the document) */
  id?: string
  // the gallery effects (docs/spec/motion.md, 9.13)
  /** a group's children, their boxes relative to the group's (an effect on a group) */
  kids?: Kid[]
  /** it is shown again after it has left: an effect played on its children would leave them hidden */
  returns?: true
  /**
   * the element's outline as a CSS `clip-path` (a shape's outline, a picture's mask or
   * corner radius), for effects with `outline` (docs/spec/motion.md, 9.22)
   */
  clip?: string
  /**
   * a scroll effect's band (docs/spec/motion.md, 6.3): its height and the element's room
   * above and below in it (page px)
   */
  band?: { height: number; up: number; down: number }
  /** a picture's photo, crop and Living Photo (the `living-photo` effect; living-photo.md, 3.2) */
  image?: LivingContext
}

/** a child of a group as an effect on the group sees it (docs/spec/motion.md, 9.13) */
export interface Kid {
  id: string
  /** its box relative to the group's top-left corner, and its own rotation */
  x: number
  y: number
  width: number
  height: number
  rotation: number
  type: string
  /** the length of its own stroke (a line, a connector, a shape's outline), px */
  length?: number
  /** a shape without an outline */
  bare?: true
  /** its stroke colour */
  ink?: string
  /** a text box's number of characters (spaces left out) */
  chars?: number
}

/**
 * One child's part of an effect on a group (MotionEffect.members): the effect it plays (the
 * group's own, else `effect`), with `params`, starting `at` ms after the group's step and
 * running `duration` ms.
 */
export interface Member {
  index: number
  at: number
  duration: number
  effect?: string
  params?: Record<string, ParamValue>
  /** its easing, else the group's own (an id of 1.4) */
  easing?: string
}

/**
 * What an effect plays beyond the element's own keyframes through the runtime pieces
 * (pieces.ts, docs/spec/motion.md, 9.9): text segments and strips, a material mask,
 * styled overlays, a computed style moved to its own value
 */
export interface RuntimePlan {
  seg?: SegmentPlan
  mask?: MaskPlan
  ov?: OverlayPlan[]
  sty?: StylePlan
  /** transform-origin of the element while the effect plays */
  origin?: string
  /** batch 4 (docs/spec/motion.md, 9.14): a shader background and an axis lens */
  gl?: ShaderPlan
  lens?: LensPlan
  /** Living Photo (docs/spec/living-photo.md, 3): the plan the living runtime draws */
  lp?: LivingPlan
}

/**
 * A generated overlay part of an effect (docs/spec/motion.md, 9.8): not in the document,
 * placed beside the element and played on the step's clock.
 */
export interface Piece {
  /**
   * a filled circle, a four-point spark, a copy of the element, or batch 2's (9.10) paper
   * scrap, leaf, petal or bubble (a ring)
   */
  look: 'dot' | 'spark' | 'ghost' | 'paper' | 'leaf' | 'petal' | 'bubble' | 'ring'
  /** its box in px from the element's top-left corner */
  x: number
  y: number
  w: number
  h: number
  /** its fill (dot, spark), its line (bubble, ring) */
  color?: string
  /** a ring's line width, px (the gallery effects, 9.13) */
  line?: number
  /** its frames over the step, relative to that box (linear between them) */
  kf: MotionKeyframe[]
}

/** PowerPoint's preset for an effect, or its nearest one (`lossy`: the export notice lists it) */
export interface PptxMapping {
  effect: string
  direction?: 'left' | 'right' | 'top' | 'bottom'
  lossy?: true
}

export interface MotionEffect {
  id: string
  kind: MotionKind
  /** default duration, ms */
  duration: number
  /** default easing: an easing id or a CSS easing (easing.ts), or one that depends on the element */
  easing: string | ((ctx: EffectContext) => string)
  /** the easing eases the whole run instead of each keyframe segment (motion paths) */
  curve?: true
  /** parameters and their defaults */
  params?: Record<string, ParamValue>
  /**
   * The effect as keyframes relative to the element at rest (a property missing at 0 or 1
   * is at rest there). Played by the browser as Web Animations with these keyframes.
   */
  keyframes?(ctx: EffectContext): MotionKeyframe[]
  /**
   * A procedural effect: the frame at linear progress `p` (0–1). Pure: no clock, no
   * Math.random (the seed is in `ctx`). The browser plays it as keyframes sampled at 60 fps.
   */
  sample?(p: number, ctx: EffectContext): MotionFrame
  /**
   * Parts of the element the effect moves (docs/spec/motion.md, 9.7): keyframes per part
   * (`stroke`, `fill`: its SVG geometry; `mark`, `tape`, `follower`, `sheen`, `hover-fill`:
   * what the renderer adds for the effect), played with the step's timing and easing.
   */
  parts?(ctx: EffectContext): Record<string, MotionKeyframe[]>
  /** generated overlay parts (typing dots, sparks, trail copies), each with its keyframes */
  pieces?(ctx: EffectContext): Piece[]
  /** segments, a material mask, styled overlays or a style move (RuntimePlan, 9.9) */
  runtime?(ctx: EffectContext): RuntimePlan
  /** a loop whose period follows from the element (a marquee's width at its speed), ms */
  period?(ctx: EffectContext): number
  /** stepped at 12 (`on-twos`) or 8 (`on-threes`) frames a second unless the element names an easing */
  fps?: 8 | 12
  /** a text box's effect plays on each of its paragraphs as its own step (danmaku) */
  paragraphs?: true
  /** the end state stays once the effect has played (motion paths; a ranged Draw on, by its params) */
  holds?: true | ((ctx: EffectContext) => boolean)
  /**
   * Under reduced motion (docs/spec/motion.md, 1.5): `fade` becomes a 200 ms fade in (an
   * exit: out), `final` jumps to its end state, `none` does not play.
   */
  reduced: 'fade' | 'final' | 'none'
  /** what PowerPoint export writes; null: nothing (the element stays in its final state) */
  pptx: PptxMapping | null
  /** notes for the video frame renderer ("exact": nothing special) */
  video: string
  /** a page transition's CSS transform-origin (3-D turns about an edge, batch 2) */
  origin?: string
  /**
   * On a group: the effect plays on its children (`ctx.kids`), each as its own step with
   * its own start and run (docs/spec/motion.md, 9.13); the group itself only appears.
   */
  members?(ctx: EffectContext): Member[]
  /** websites: the viewer can drag the effect's progress (slider-reveal, 9.13) */
  drag?: true
  /**
   * its frames add to the element's other steps and play on top of those of its group
   * (an additive Custom motion step, docs/spec/motion/custom-motion-extras.md, 12.3)
   */
  adds?(ctx: EffectContext): boolean
  /** its overlays cover the element as drawn: it reads the element's outline (`ctx.clip`) */
  outline?: true
}
