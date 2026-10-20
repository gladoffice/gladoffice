// SPDX-License-Identifier: Apache-2.0
/**
 * Drawn line kinds as data (docs/spec/editors.md, Drawn and compound lines): each kind's
 * default parameters and footprint, and the shape of the geometry. Pure constants and
 * types: importing this never loads the geometry generator (utils/drawn.ts).
 */
import type { StrokeKind, StrokeParams } from '../types'

/** each kind's parameters when the element has none */
export const DRAWN_DEFAULTS: Record<StrokeKind, StrokeParams> = {
  'hand-drawn': { wobble: 0.5, pressure: 0.3, grain: 0, taper: 0, segment: 0 },
  yarn: { wobble: 0.3, pressure: 0.2, grain: 0.5, taper: 0, segment: 0 },
  stitch: { wobble: 0.2, pressure: 0, grain: 0, taper: 0, segment: 0.3 },
  chalk: { wobble: 0.2, pressure: 0.3, grain: 0.6, taper: 0, segment: 0 },
  woodcut: { wobble: 0.3, pressure: 0.6, grain: 0.4, taper: 0.6, segment: 0 },
  brush: { wobble: 0.2, pressure: 0.7, grain: 0.2, taper: 0.7, segment: 0 },
  crayon: { wobble: 0.2, pressure: 0.3, grain: 0.6, taper: 0.3, segment: 0 },
  'machine-stitch': { wobble: 0.05, pressure: 0.3, grain: 0.4, taper: 0.2, segment: 0.22 },
  sashiko: { wobble: 0.4, pressure: 0.2, grain: 0.3, taper: 0.35, segment: 0.4 },
  'back-stitch': { wobble: 0.15, pressure: 0.3, grain: 0.4, taper: 0.3, segment: 0.28 },
  darning: { wobble: 0.15, pressure: 0.3, grain: 0.3, taper: 0.25, segment: 0.3 },
  topstitch: { wobble: 0.05, pressure: 0.35, grain: 0.6, taper: 0.2, segment: 0.2 },
  'saddle-stitch': { wobble: 0.05, pressure: 0.4, grain: 0.2, taper: 0.2, segment: 0.18 },
  'stem-stitch': { wobble: 0.15, pressure: 0.3, grain: 0.1, taper: 0.3, segment: 0.3 },
  'cross-stitch': { wobble: 0.1, pressure: 0.3, grain: 0.2, taper: 0.25, segment: 0.33 },
  'blanket-stitch': { wobble: 0.1, pressure: 0.3, grain: 0.3, taper: 0.25, segment: 0.2 },
  jute: { wobble: 0.3, pressure: 0.4, grain: 0.8, taper: 0, segment: 0.4 },
  'cotton-cord': { wobble: 0.15, pressure: 0.4, grain: 0.15, taper: 0, segment: 0.55 },
  braid: { wobble: 0.1, pressure: 0.35, grain: 0.15, taper: 0, segment: 0.2 },
  wire: { wobble: 0.5, pressure: 0.7, grain: 0, taper: 0, segment: 0 },
  beads: { wobble: 0.05, pressure: 0.5, grain: 0, taper: 0, segment: 0.1 },
  chain: { wobble: 0, pressure: 0.5, grain: 0, taper: 0, segment: 0.4 },
  zipper: { wobble: 0, pressure: 0.4, grain: 0.3, taper: 0, segment: 0.3 },
}

/**
 * How wide each kind draws across its path, × the stroke width (the width is the
 * thread's or cord's thickness; layout and exports pad by this much)
 */
export const DRAWN_FOOTPRINT: Record<StrokeKind, number> = {
  'hand-drawn': 1,
  yarn: 1,
  stitch: 1,
  chalk: 1,
  woodcut: 1,
  brush: 1,
  crayon: 1,
  'machine-stitch': 1,
  sashiko: 1.6,
  'back-stitch': 1.4,
  darning: 7.2,
  topstitch: 6.2,
  'saddle-stitch': 1.6,
  'stem-stitch': 1.6,
  'cross-stitch': 4.6,
  'blanket-stitch': 5.2,
  jute: 2.4,
  'cotton-cord': 2.2,
  braid: 2.2,
  wire: 1.5,
  beads: 1.3,
  chain: 4.6,
  zipper: 6.8,
}

/**
 * A layer's colour, mixed from the stroke colour when painting: `body` the stroke,
 * `shade` 42 % towards black, `tint` 55 % towards white, `shadow` and `hole` black,
 * `highlight` white
 */
export type DrawnTone = 'body' | 'shade' | 'tint' | 'shadow' | 'highlight' | 'hole'

/** the mix towards black (shade) or white (tint) of each tone */
export const DRAWN_TONE_MIX: Record<DrawnTone, readonly [string, number] | null> = {
  body: null,
  shade: ['#000000', 0.42],
  tint: ['#ffffff', 0.55],
  shadow: ['#000000', 1],
  hole: ['#000000', 1],
  highlight: ['#ffffff', 1],
}

export interface DrawnLayer {
  tone: DrawnTone
  /** 0–1; below 1 its pieces never overlap one another */
  alpha: number
  /** filled pieces; each a list of rings `[x0, y0, x1, y1, …]` (holes run the other way) */
  pieces: number[][][]
  /** each piece as SVG path data */
  paths: string[]
}

export interface DrawnGeometry {
  /** painted in this order; the seven plain kinds have one opaque body layer */
  layers: DrawnLayer[]
  /** 0.85 for crayon, else 1 */
  opacity: number
  /** how many points in all */
  points: number
}
