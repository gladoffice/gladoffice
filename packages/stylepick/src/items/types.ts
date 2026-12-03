// SPDX-License-Identifier: Apache-2.0
/** The item libraries (docs/spec/stylepick.md section 4). */

/**
 * The drawn line kinds, as artboard's `StrokeKind` names them. Spelled out here so the style
 * data needs no artboard import (docs/spec/stylepick.md 8.2); `tests/data-closure.test.ts`
 * keeps the two types equal.
 */
export type StrokeKind =
  | 'hand-drawn'
  | 'yarn'
  | 'stitch'
  | 'chalk'
  | 'woodcut'
  | 'brush'
  | 'crayon'
  | 'machine-stitch'
  | 'sashiko'
  | 'back-stitch'
  | 'darning'
  | 'topstitch'
  | 'saddle-stitch'
  | 'stem-stitch'
  | 'cross-stitch'
  | 'blanket-stitch'
  | 'jute'
  | 'cotton-cord'
  | 'braid'
  | 'wire'
  | 'beads'
  | 'chain'
  | 'zipper'

/** artboard's hand-drawn fill styles (`SketchFillStyle`), spelled out as StrokeKind is */
export type SketchFillStyle = 'hachure' | 'cross-hatch' | 'zigzag' | 'dots'

/** a never list's hue families and flags (4.5), as artboard's `NeverHue` and `NeverFlag` */
export type NeverHue = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'pink'
export type NeverFlag = 'gradient' | 'shadow' | 'soft-shadow' | 'glow'

export const ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'layout',
  'motion',
  'texture',
  'ornaments',
  'icons',
  'charts',
  'photos',
] as const
export type Item = (typeof ITEMS)[number]

/** Every item that colours something names one of these roles; the colour item gives their values. */
export const COLOUR_ROLES = [
  'ground',
  'surface',
  'text',
  'muted',
  'primary',
  'accent',
  'accent2',
  'line',
] as const
export type ColourRole = (typeof COLOUR_ROLES)[number]

export interface ItemOption<V> {
  id: string
  /** Interface languages; zh-TW is generated. */
  name: Record<string, string>
  /**
   * Temperament scores −2…2, level-1 or level-2 category ids the option suits, and those it
   * should stay away from (a flower mask on a photograph).
   */
  suits: { temperament?: Partial<Record<string, number>>; categories?: string[]; avoid?: string[] }
  values: V
}

/** A font and the weight a slot uses. */
export interface Face {
  family: string
  weight: number
}
export const SCRIPTS = [
  'zh-Hans',
  'zh-Hant',
  'ja',
  'ko',
  'arabic',
  'hebrew',
  'devanagari',
  'thai',
  'cyrillic',
  'greek',
] as const
export type Script = (typeof SCRIPTS)[number]
export interface FontValues {
  heading: Face
  body: Face
  /** a display face for quotes and runs with their own font; no script variants */
  accent?: Face
  scripts: Record<Script, { heading: Face; body: Face }>
}

export interface LineValues {
  strokeKind?: StrokeKind
  strokeStyle: 'solid' | 'dashed' | 'dotted' | 'dash-dot'
  strokeCompound?: 'dbl' | 'thickThin' | 'thinThick' | 'tri'
  strokeParams?: { wobble: number; pressure: number; grain: number; taper: number; segment: number }
  /** px at a 1000 px wide page */
  width: { divider: number; border: number; ornamentLine: number; connector: number }
  caps: 'butt' | 'round' | 'square'
  role: ColourRole
  glow?: boolean
  /** accent shapes filled by hand in this style (docs/spec/stylepick.md 5.8.5) */
  fillSketch?: SketchFillStyle
}

export interface ShadowValue {
  x: number
  y: number
  blur: number
  role: ColourRole
  /** 0–1 */
  alpha: number
  inner?: boolean
}
/** the kinds of element a shape option can give corners of their own (4.2, Per-element radius) */
export const RADIUS_ROLES = ['card', 'button', 'input', 'image', 'badge'] as const
export type RadiusRole = (typeof RADIUS_ROLES)[number]

export interface ShapeValues {
  /** fraction of the shorter side, 0–0.5 (mask options 0) */
  radius: number
  /** per kind of element, a fraction of its shorter side 0–0.5 over `radius` */
  radii?: Partial<Record<RadiusRole, number>>
  shadow?: ShadowValue
  glow?: { role: ColourRole; size: number }
  outline?: { width: number; role: ColourRole; style?: 'dashed'; alpha?: number }
  mask: string
  imageBorder?: { width: number; role: ColourRole; alpha?: number; bottom?: number }
}

export type PhotoFilters = Partial<{
  brightness: number
  contrast: number
  saturate: number
  sepia: number
  grayscale: number
  hueRotate: number
  blur: number
}>
export interface PhotoValues {
  filters?: PhotoFilters
  recolor?:
    | { kind: 'duotone-from-palette'; dark: ColourRole; light: ColourRole }
    | { kind: 'biLevel'; threshold: number }
}

export interface IconValues {
  library: 'lucide' | 'phosphor'
  weight: 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone'
  role: ColourRole
  accentRole?: ColourRole
}

export interface ChartValues {
  seriesRoles: ColourRole[]
  /** px, line, scatter and radar series */
  lineWidth: number
  /** fraction of the bar width; dropped in PPTX */
  barRadius: number
  gridlines: boolean
  gridRole: ColourRole
  fontRole: ColourRole
  /** px at the chart's own size */
  fontSize: number
  dataLabels: boolean
  marker: 'none' | 'circle' | 'square' | 'diamond'
}
