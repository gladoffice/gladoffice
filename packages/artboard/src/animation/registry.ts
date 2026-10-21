// SPDX-License-Identifier: Apache-2.0
// What a motion effect is (docs/spec/motion.md, 2 and "Adding an effect"): one module per
// effect under ./effects, each a pure description the sampler, the live player, the HTML
// export and the PowerPoint export read.
import type { MotionFrame, MotionKeyframe } from './frame'
import type { MaskPlan, OverlayPlan, SegmentPlan, StylePlan } from './pieces'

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
  /** a motion path's path data, and where earlier paths left the element (page px) */
  path?: string
  at?: { x: number; y: number }
  /** a text effect's segments (ElementAnimation.split) and the element's own easing */
  split?: 'line' | 'word' | 'grapheme'
  easing?: string
}

/** what an effect plays beyond the element's own keyframes (pieces.ts, docs/spec/motion.md, 9.7) */
export interface EffectPieces {
  seg?: SegmentPlan
  mask?: MaskPlan
  ov?: OverlayPlan[]
  sty?: StylePlan
  /** transform-origin of the element while the effect plays */
  origin?: string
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
  /** segments, a generated mask, overlays or a computed style the runtime pieces play */
  pieces?(ctx: EffectContext): EffectPieces
  /** the end state stays once the effect has played (motion paths) */
  holds?: true
  /**
   * Under reduced motion (docs/spec/motion.md, 1.5): `fade` becomes a 200 ms fade in (an
   * exit: out), `final` jumps to its end state, `none` does not play.
   */
  reduced: 'fade' | 'final' | 'none'
  /** what PowerPoint export writes; null: nothing (the element stays in its final state) */
  pptx: PptxMapping | null
  /** notes for the video frame renderer ("exact": nothing special) */
  video: string
}
