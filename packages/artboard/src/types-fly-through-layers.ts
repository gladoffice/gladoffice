// SPDX-License-Identifier: Apache-2.0
// A fly-through's background layers and its boards' shapes (docs/spec/fly-through.md, 12 and
// 10.1, Board shapes).

/** a board's card: rounded (the default), square corners, the circle through the frame's
 * corners, or none; a name, so an unknown one is kept (and drawn rounded) */
export type BoardShape = 'rounded' | 'rect' | 'circle' | 'none' | (string & {})

/** a theme's piece set scattered across a layer from the fly-through's seed */
export interface LayerPieces {
  /** ids in the fly-through's `assets` */
  assets: string[]
  /** about one piece per this many px across */
  every: number
  /** a piece's height, a share of the frame's height (pixel art: at the fly-through's scale) */
  height?: number
  /** the range of a piece's bottom above the aligned edge, shares of the frame's height */
  lift: [number, number]
}

/** one full-bleed background layer; its content is exactly one of src, asset, colors, pieces */
export interface FlyThroughBackLayer {
  /** a picture: a PNG, JPEG or WebP data URL */
  src?: string
  /** an SVG of the asset library: an id in the fly-through's `assets` */
  asset?: string
  /** one colour, or 2–4 for a gradient from the frame's top to its bottom */
  colors?: string[]
  pieces?: LayerPieces
  /** 0 farthest (fixed), 1 with the content, about 1.5 foreground; 0–2, absent 0 */
  depth?: number
  /** 'x' | 'y' | 'both' | 'none'; absent 'x'; an unknown name is kept and drawn as 'x' */
  repeat?: string
  /** 'bottom' | 'top' | 'center'; absent 'bottom'; an unknown name is kept and drawn as 'bottom' */
  align?: string
  /** a picture's height, a share of the frame's height, 0.02–4; absent 1 (none: covering) */
  height?: number
  /** a picture's shift up from its edge, a share of the frame's height, -1 … 1 */
  lift?: number
  mirror?: boolean
  /** 0–1; absent 1 */
  opacity?: number
  /** the Fixed camera's drift, a share of the frame's width a second, -1 … 1 */
  drift?: number
  /** the panel's name for it */
  name?: string
}
