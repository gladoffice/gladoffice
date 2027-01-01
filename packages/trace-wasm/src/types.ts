// SPDX-License-Identifier: Apache-2.0
// Shared types of Trace image (docs/spec/svg-editor.md, Trace image): every stage of the
// pipeline reads and writes these, so the stages stay separate modules.

/** An RGBA picture, 4 bytes a pixel, row by row (the shape of ImageData) */
export interface Rgba {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** An sRGB colour, 0–255 a channel */
export type Rgb = [number, number, number]

/** Label of a pixel that belongs to no colour (transparent or ignored background) */
export const NONE = 255
/** the most colours a palette may hold: labels are bytes and `NONE` takes 255 */
export const MAX_PALETTE_COLORS = 254

/**
 * A flat partition of a picture: one palette index a pixel (`NONE` for none), at most
 * 254 colours. `scale` is how many label pixels make one picture pixel (2 after the
 * sub-pixel pass), so geometry is divided by it.
 */
export interface LabelMap {
  width: number
  height: number
  labels: Uint8Array
  palette: Rgb[]
  scale: number
}

/** What kind of picture it is; each kind has its preset */
export type ImageKind = 'flat' | 'illustration' | 'photo' | 'lineart'

/** One path command, absolute coordinates in picture pixels */
export type PathCommand =
  | { type: 'M'; x: number; y: number }
  | { type: 'L'; x: number; y: number }
  | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: 'Z' }

/** A closed outline (or an open one for strokes): starts with M */
export type SubPath = PathCommand[]

/** A gradient stop: offset 0–1 and colour */
export interface Stop {
  offset: number
  color: Rgb
  /** 0–1, opaque when omitted */
  opacity?: number
}

/** Linear gradient in picture pixels (userSpaceOnUse) */
export interface LinearGradient {
  type: 'linear'
  x1: number
  y1: number
  x2: number
  y2: number
  stops: Stop[]
}

/** Radial gradient in picture pixels (userSpaceOnUse), circular */
export interface RadialGradient {
  type: 'radial'
  cx: number
  cy: number
  r: number
  stops: Stop[]
}

export type Gradient = LinearGradient | RadialGradient

/** An exact geometric shape found in place of an outline (Perfect shapes) */
export type PerfectShape =
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rotation: number }
  | {
      type: 'rect'
      x: number
      y: number
      width: number
      height: number
      /** corner radius, 0 for sharp corners */
      r: number
      /** degrees about the centre */
      rotation: number
    }

/**
 * One traced shape: the outline of one colour region (several subpaths: outer rings and
 * holes, nonzero or even-odd as `evenOdd` says), filled with its palette colour or a
 * gradient, or stroked (centreline) with `strokeWidth`. `shape` replaces the outline
 * when the outline is a perfect shape.
 */
export interface TracedShape {
  /** palette index */
  color: number
  subpaths: SubPath[]
  evenOdd?: boolean
  gradient?: Gradient
  shape?: PerfectShape
  /** stroke width in picture pixels: the shape is a centreline, not a fill */
  strokeWidth?: number
  /** the connected region of the label map it outlines (`Regions`), while tracing */
  region?: number
}

/** A line kept as text (Keep text as text): found by the caller, drawn above every shape */
export interface TracedText {
  text: string
  family: string
  weight: number
  /** picture pixels */
  size: number
  /** `#rrggbb` */
  color: string
  /** the first letter's origin on the baseline, in picture pixels */
  x: number
  y: number
  /** degrees clockwise about that origin */
  rotation: number
  /** the text drawn from its origin at a size of 1: closed polygons of x, y, … */
  outline: number[][]
}

/** The traced document: shapes bottom to top, in picture pixels */
export interface TraceResult {
  texts?: TracedText[]
  /** why the text to keep could not be read: its letters are shapes */
  unread?: string
  width: number
  height: number
  palette: Rgb[]
  shapes: TracedShape[]
  /** index of the background colour (bottom group) or -1 */
  background: number
}
