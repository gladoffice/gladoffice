/**
 * Artboard document model.
 *
 * All coordinates are page-space pixels. `x`/`y` are the element's top-left
 * corner before rotation; rotation is degrees clockwise around the element
 * center. Group children use coordinates relative to the group's top-left.
 */

export type Fill = string | GradientFill

export interface GradientStop {
  color: string
  /** 0..1 position along the gradient axis */
  offset: number
}

export interface GradientFill {
  type: 'linear' | 'radial'
  /** degrees, CSS convention (0 = to top), linear only */
  angle: number
  stops: GradientStop[]
}

export interface Shadow {
  x: number
  y: number
  blur: number
  color: string
}

interface ElementBase {
  id: string
  x: number
  y: number
  width: number
  height: number
  /** degrees clockwise around center */
  rotation: number
  /** 0..1 */
  opacity: number
  locked?: boolean
  hidden?: boolean
  name?: string
}

export type TextAlign = 'left' | 'center' | 'right' | 'justify'
export type TextTransform = 'none' | 'uppercase' | 'lowercase' | 'capitalize'
export type ListStyle = 'none' | 'bullet' | 'number'

export interface TextElement extends ElementBase {
  type: 'text'
  /** plain text; \n for line breaks */
  text: string
  fontFamily: string
  fontSize: number
  fontWeight: number
  italic: boolean
  underline: boolean
  strike: boolean
  align: TextAlign
  /** multiplier, e.g. 1.2 */
  lineHeight: number
  /** em units, e.g. 0.05 */
  letterSpacing: number
  color: string
  textTransform?: TextTransform
  listStyle?: ListStyle
  shadow?: Shadow
  /** text background highlight */
  backgroundColor?: string
  /** stroke/outline */
  strokeColor?: string
  strokeWidth?: number
  /** when true, height follows content (the default for new text) */
  autoHeight?: boolean
}

export interface ImageFilters {
  brightness: number // 100 = neutral
  contrast: number // 100
  saturate: number // 100
  blur: number // px, 0
  grayscale: number // 0..100
  sepia: number // 0..100
  hueRotate: number // deg, 0
}

export const NEUTRAL_FILTERS: ImageFilters = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  hueRotate: 0,
}

export interface ImageElement extends ElementBase {
  type: 'image'
  /** data URL, blob URL or https URL; empty string = placeholder frame */
  src: string
  /** natural aspect used by crop math (w/h), 0 when unknown */
  naturalAspect?: number
  /** crop pan offsets, 0..1 fraction of the overflow */
  cropX: number
  cropY: number
  /** crop zoom >= 1 */
  cropScale: number
  /** corner radius px, or 'circle' */
  radius: number | 'circle'
  flipH: boolean
  flipV: boolean
  filters: ImageFilters
  shadow?: Shadow
  borderColor?: string
  borderWidth?: number
}

export interface ShapeElement extends ElementBase {
  type: 'shape'
  /** id into the shape library */
  shapeId: string
  fill: Fill
  stroke?: string
  strokeWidth: number
  /** dash pattern preset */
  strokeStyle?: 'solid' | 'dashed' | 'dotted'
  shadow?: Shadow
  flipH?: boolean
  flipV?: boolean
}

export type LineCap = 'none' | 'arrow' | 'triangle' | 'circle' | 'square' | 'bar'

export interface LineElement extends ElementBase {
  type: 'line'
  /** the segment runs horizontally through the box center; rotate to angle it */
  stroke: string
  strokeWidth: number
  strokeStyle: 'solid' | 'dashed' | 'dotted'
  startCap: LineCap
  endCap: LineCap
}

export interface GroupElement extends ElementBase {
  type: 'group'
  children: CanvasElement[]
}

export type CanvasElement =
  | TextElement
  | ImageElement
  | ShapeElement
  | LineElement
  | GroupElement

export type ElementType = CanvasElement['type']

export interface Page {
  id: string
  background: Fill
  elements: CanvasElement[]
}

export interface ArtboardDocument {
  /** schema version for forward migration */
  schema: 1
  id: string
  name: string
  width: number
  height: number
  pages: Page[]
  createdAt: number
  updatedAt: number
}

/** Localized template metadata (searchable in every locale) */
export interface TemplateI18nEntry {
  name?: string
  tags?: string[]
  description?: string
}

/** Template = document content + catalog metadata */
export interface TemplateMeta {
  id: string
  name: string
  category: string
  tags: string[]
  width: number
  height: number
  /** dominant colors for the gallery filter */
  palette: string[]
  /** premium-feeling short description shown in gallery */
  description?: string
  /** which Claude model authored this template (e.g. 'Fable 5', 'Opus 4.8') */
  author?: string
  /** translations keyed by locale (e.g. 'zh', 'fr') */
  i18n?: Record<string, TemplateI18nEntry>
}

export interface Template extends TemplateMeta {
  pages: Page[]
}

export type SizePreset = {
  name: string
  width: number
  height: number
  category: string
}
