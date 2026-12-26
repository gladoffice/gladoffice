// SPDX-License-Identifier: Apache-2.0
// SVG import, part 1 (svg-import.ts): element and attribute tables, the import context types,
// transforms, colours and the cascaded style of an element.
import { formatColor, parseColor as parseCssColor } from '@gladoffice/ui/color'
import type { TranslationMessage, TranslationVars } from '../i18n'
import {
  clamp,
  cleanNumber,
  decomposeMatrix,
  multiplyMatrices,
  type Matrix,
} from '../model/geometry'
import type {
  GradientStop,
  Paint,
  SceneNode,
  Stroke,
  SvgRect,
  Transform,
  Vec2,
} from '../model/types'
import { parseDeclarations, resolveMatchedStyle, type CssRule, type Declarations } from './svg-css'
import { ARC_ATTRIBUTES, PX, viewportLength } from './svg-arc'
import type { PreservationContext } from './svg-preserve'
import { INITIAL_FILL, INITIAL_FONT, isInitialPaint } from './svg-serialization'

export const SUPPORTED_ELEMENTS = new Set([
  'g',
  'rect',
  'ellipse',
  'circle',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'image',
])

const PRESENTATION_ATTRIBUTES = new Set([
  'fill',
  'stroke',
  'stroke-width',
  'opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
])

/** Properties the importer maps onto the model, so they never land in `attrs`. */
export const MAPPED_PROPERTIES = new Set([...PRESENTATION_ATTRIBUTES, 'display'])

/** Attributes handled by the geometry mapping of each element. */
export const ELEMENT_ATTRIBUTES: Record<string, Set<string>> = {
  g: new Set(),
  rect: new Set(['x', 'y', 'width', 'height', 'rx', 'ry']),
  ellipse: new Set(['cx', 'cy', 'rx', 'ry']),
  circle: new Set(['cx', 'cy', 'r']),
  line: new Set(['x1', 'y1', 'x2', 'y2']),
  polyline: new Set(['points']),
  polygon: new Set(['points']),
  // a partial ellipse's arc data is read, or dropped with an outline edited elsewhere
  path: new Set(['d', ...ARC_ATTRIBUTES]),
  text: new Set(['x', 'y']),
  image: new Set(['x', 'y', 'width', 'height', 'href', 'xlink:href']),
}

/**
 * Geometry the importer maps onto the model. Presentation attributes have their own
 * list; these are excluded from `attrs` for every element type because SVG 2 also
 * allows them as CSS declarations, where they would fight the mapped value.
 */
export const GEOMETRY_PROPERTIES = new Set([
  'transform',
  'd',
  'points',
  'x',
  'y',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'x1',
  'y1',
  'x2',
  'y2',
  'href',
])

/** `<tspan>` positioning attributes that make a `<text>` too complex to model. */
export const COMPLEX_TSPAN_ATTRIBUTES = ['x', 'y', 'dx', 'dy', 'rotate', 'textLength']

export const GRADIENT_ATTRIBUTES = new Set(['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits'])
export const RADIAL_GRADIENT_ATTRIBUTES = new Set([
  'id',
  'cx',
  'cy',
  'r',
  'fx',
  'fy',
  'gradientUnits',
])
export const STOP_ATTRIBUTES = new Set([
  'id',
  'offset',
  'stop-color',
  'stop-opacity',
  'style',
  'data-gladoffice-swatch',
])

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
export const NUMBER_PATTERN = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g
export const URL_REFERENCE = /^url\(\s*["']?#([^\s"')]+)["']?\s*\)$/i
export const XML_NAME = /^[A-Za-z_][\w.-]*$/

/**
 * Additive import options; `io` stays pure, so layout measuring is injected. The
 * source element is passed along so a measurer can resolve `url(#…)` references
 * against the document the markup came from.
 */
export interface SvgImportOptions {
  measureBBox?(markup: string, element?: Element): SvgRect | null
  /**
   * Keep each `data-gladoffice-bone` group as a group attached to that bone (a library
   * asset, docs/spec/svg-asset-library.md, 11) instead of dropping the wrapper.
   */
  boneGroups?: boolean
}

export interface WarningList {
  legacy: string[]
  messages: TranslationMessage[]
}

export function createWarningList(): WarningList {
  return { legacy: [], messages: [] }
}

export function pushWarning(
  warnings: WarningList,
  message: string,
  key: string,
  vars?: TranslationVars,
): void {
  warnings.legacy.push(message)
  warnings.messages.push(vars ? { key, vars } : { key })
}

export interface StyleState {
  fill: string
  stroke: string
  strokeWidth: number
  cap: Stroke['cap']
  join: Stroke['join']
  dash: number[]
  dashOffset: number
  fontFamily: string
  fontSize: number
  fontWeight: number
  textAnchor: 'start' | 'middle' | 'end'
}

/** A plain `<linearGradient>` or `<radialGradient>`, its coordinates as written. */
export type GradientDefinition = {
  units: 'userSpaceOnUse' | 'objectBoundingBox'
  stops: GradientStop[]
} & (
  | { type: 'linear'; x1: string; y1: string; x2: string; y2: string }
  | { type: 'radial'; cx: string; cy: string; r: string; fx: string; fy: string }
)

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export interface ImportContext {
  warnings: WarningList
  nodes: Record<string, SceneNode>
  usedIds: Set<string>
  gradients: Map<string, GradientDefinition>
  /** Gradient elements mapped onto the model, so they are not preserved twice. */
  mappedGradients: Set<Element>
  /** Ids of the gradients a node actually references. */
  usedGradients: Set<string>
  /** Each shape's `x` and `y`, by its layer (`keepOrigins`). */
  offsets: Map<string, Vec2>
  /** Definition elements to preserve, in source order. */
  definitions: Element[]
  /** Those the model holds now: they go, unless something kept still names them. */
  takenOver: Set<Element>
  /** What a clone shows and the groups around it: a paint nothing sets stays unset there. */
  cloned: Set<Element>
  /** Drawn originals kept as written, as a layer would show their clones wrong. */
  keptOriginals: Set<Element>
  documentIds: Set<string>
  nextLayerId: number
  /** The stylesheet rules of each element (`matchRules`). */
  matched: Map<Element, CssRule[]>
  /** The stylesheet rules kept as they are, which may name definitions. */
  keptCss: string
  preservation: PreservationContext
  viewport: { width: number; height: number }
  foreignCount: number
  hoistedCount: number
  boneGroups: boolean
}

/** A stroke with `paint` and the width, cap, join and dash the cascade resolved. */
export function strokeFromStyle(paint: Paint, style: StyleState): Stroke {
  const { cap, join, dash, dashOffset } = style
  return { paint, width: Math.max(0, style.strokeWidth), cap, join, dash, dashOffset }
}

/**
 * A layer whose own stroke paint is kept (in `attrs`) has a normal stroke with paint none,
 * resolved as any stroke is, so its parts are edited and written as a normal stroke's
 * (docs/spec/svg-editor.md, Kept paints).
 */
export function withKeptStroke<T extends SceneNode>(node: T, style: StyleState): T {
  const kept = node.attrs?.stroke
  if (kept === undefined || isInitialPaint(kept) || node.stroke) return node
  return { ...node, stroke: strokeFromStyle({ kind: 'none' }, style) }
}

export const DEFAULT_STYLE: StyleState = {
  fill: INITIAL_FILL,
  stroke: 'none',
  strokeWidth: 1,
  cap: 'butt',
  join: 'miter',
  dash: [],
  dashOffset: 0,
  fontFamily: INITIAL_FONT,
  fontSize: 16,
  fontWeight: 400,
  textAnchor: 'start',
}

export function translation(x: number, y: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y }
}

function rotation(angle: number, x = 0, y = 0): Matrix {
  const radians = (angle * Math.PI) / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const aroundOrigin = { a: cosine, b: sine, c: -sine, d: cosine, e: 0, f: 0 }
  return multiplyMatrices(multiplyMatrices(translation(x, y), aroundOrigin), translation(-x, -y))
}

function scaling(x: number, y: number): Matrix {
  return { a: x, b: 0, c: 0, d: y, e: 0, f: 0 }
}

export function parseTransform(value: string | null, warnings: WarningList, label: string): Matrix {
  if (!value?.trim()) return IDENTITY
  const matcher = /([a-zA-Z]+)\s*\(([^)]*)\)/g
  let matrix = IDENTITY
  let cursor = 0
  let match: RegExpExecArray | null

  while ((match = matcher.exec(value)) !== null) {
    if (value.slice(cursor, match.index).replace(/[\s,]+/g, '')) {
      pushWarning(
        warnings,
        `Ignored malformed transform on ${label}.`,
        'io.svg.malformedTransform',
        { label },
      )
    }
    cursor = matcher.lastIndex
    const name = match[1].toLowerCase()
    const args = (match[2].match(NUMBER_PATTERN) ?? []).map(Number)
    let operation: Matrix | null = null

    if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      operation = translation(args[0], args[1] ?? 0)
    } else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      operation = rotation(args[0], args[1] ?? 0, args[2] ?? 0)
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      operation = scaling(args[0], args[1] ?? args[0])
    } else if (name === 'matrix' && args.length === 6) {
      operation = { a: args[0], b: args[1], c: args[2], d: args[3], e: args[4], f: args[5] }
    } else if ((name === 'skewx' || name === 'skewy') && args.length === 1) {
      const tangent = Math.tan((args[0] * Math.PI) / 180)
      operation =
        name === 'skewx'
          ? { a: 1, b: 0, c: tangent, d: 1, e: 0, f: 0 }
          : { a: 1, b: tangent, c: 0, d: 1, e: 0, f: 0 }
    } else {
      pushWarning(
        warnings,
        `Ignored unsupported or malformed ${match[1]} transform on ${label}.`,
        'io.svg.unsupportedTransform',
        { name: match[1], label },
      )
    }

    if (operation) matrix = multiplyMatrices(matrix, operation)
  }

  if (value.slice(cursor).replace(/[\s,]+/g, '')) {
    pushWarning(warnings, `Ignored malformed transform on ${label}.`, 'io.svg.malformedTransform', {
      label,
    })
  }
  return matrix
}

/**
 * The editor's short form, `[translate(x+ax y+ay)] [rotate(r)] [scale(sx sy)]
 * [skewX(k)] [translate(-ax -ay)]` with at least one of rotate, scale or skewX:
 * read back with its anchor instead of decomposing the matrix.
 */
function compactTransform(shape: string, values: number[][]): Transform | null {
  const parts = /^(translate )?(rotate )?(scale )?(skewx )?(translate )?$/.exec(`${shape} `)
  if (!parts || (!parts[2] && !parts[3] && !parts[4])) return null
  let index = 0
  const take = (present: string | undefined) => (present ? values[index++] : null)
  const lead = take(parts[1])
  const rotate = take(parts[2])
  const scale = take(parts[3])
  const skew = take(parts[4])
  const anchor = take(parts[5])
  const isPair = (pair: number[] | null) => pair === null || pair.length === 1 || pair.length === 2
  if (!isPair(lead) || !isPair(scale) || !isPair(anchor)) return null
  if ((rotate && rotate.length !== 1) || (skew && skew.length !== 1)) return null
  const anchorX = anchor ? -anchor[0] : 0
  const anchorY = anchor ? -(anchor[1] ?? 0) : 0
  const clean = (value: number) => Number(value.toFixed(9))
  return {
    x: clean((lead?.[0] ?? 0) - anchorX),
    y: clean((lead?.[1] ?? 0) - anchorY),
    rotation: rotate?.[0] ?? 0,
    scaleX: scale?.[0] ?? 1,
    scaleY: scale?.[1] ?? scale?.[0] ?? 1,
    anchorX: anchorX === 0 ? 0 : anchorX,
    anchorY: anchorY === 0 ? 0 : anchorY,
    ...(skew ? { skewX: skew[0] } : {}),
  }
}

export function exportedTransform(value: string | null): Transform | null {
  if (!value) return null
  const matches = [...value.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)]
  const shape = matches.map((match) => match[1].toLowerCase()).join(' ')
  if (
    matches
      .map((match) => match[0])
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim() !== value.replace(/\s+/g, ' ').trim()
  ) {
    return null
  }
  const compact = compactTransform(
    shape,
    matches.map((match) => (match[2].match(NUMBER_PATTERN) ?? []).map(Number)),
  )
  if (compact) return compact
  // The long form written before the short one existed.
  const skewed = shape === 'translate rotate translate scale skewx translate'
  if ((!skewed && shape !== 'translate rotate translate scale translate') || matches.length < 5) {
    return null
  }
  const values = matches.map((match) => (match[2].match(NUMBER_PATTERN) ?? []).map(Number))
  const [position, rotate, anchor, scale, ...rest] = values
  const skew = skewed ? rest[0] : null
  const negativeAnchor = skewed ? rest[1] : rest[0]
  if (
    (position.length !== 1 && position.length !== 2) ||
    rotate.length !== 3 ||
    anchor.length !== 2 ||
    (scale.length !== 1 && scale.length !== 2) ||
    (skew !== null && skew.length !== 1) ||
    negativeAnchor.length !== 2
  )
    return null
  const anchorX = rotate[1]
  const anchorY = rotate[2]
  if (
    Math.abs(anchor[0] - anchorX) > 1e-8 ||
    Math.abs(anchor[1] - anchorY) > 1e-8 ||
    Math.abs(negativeAnchor[0] + anchorX) > 1e-8 ||
    Math.abs(negativeAnchor[1] + anchorY) > 1e-8
  )
    return null
  return {
    x: position[0],
    y: position[1] ?? 0,
    rotation: rotate[0],
    scaleX: scale[0],
    scaleY: scale[1] ?? scale[0],
    anchorX,
    anchorY,
    ...(skew ? { skewX: skew[0] } : {}),
  }
}

export function transformFromMatrix(
  matrix: Matrix,
  warnings?: WarningList,
  label?: string,
): Transform {
  const { transform, exact } = decomposeMatrix(matrix)
  if (warnings && !exact) {
    const target = label ?? 'element'
    pushWarning(
      warnings,
      `The transform matrix on ${target} is singular and was approximated.`,
      'io.svg.singularTransform',
      { label: target },
    )
  }
  return transform
}

export function numeric(
  value: string | null,
  fallback: number,
  warnings: WarningList,
  label: string,
): number {
  if (value === null || value.trim() === '') return fallback
  return validNumber(Number.parseFloat(value), fallback, warnings, label)
}

function validNumber(parsed: number, fallback: number, warnings: WarningList, label: string) {
  if (Number.isFinite(parsed)) return parsed
  pushWarning(
    warnings,
    `Invalid numeric value for ${label}; used ${fallback}.`,
    'io.svg.invalidNumber',
    { label, fallback },
  )
  return fallback
}

/** An opacity from 0 to 1, also written in percent (`50%`). */
export function opacityOf(value: string | null, warnings: WarningList, label: string): number {
  const whole = value?.trim().endsWith('%') ? 100 : 1
  return clamp(numeric(value, whole, warnings, label) / whole)
}

/** A length in user units (`viewportLength`); one that is no CSS length warns and is `fallback`. */
export function lengthValue(
  value: string | null,
  fallback: number,
  viewport: { width: number; height: number; fontSize?: number },
  axis: 'x' | 'y' | 'diagonal',
  warnings: WarningList,
  label: string,
): number {
  if (value === null || ['', 'inherit'].includes(value.trim().toLowerCase())) return fallback
  return validNumber(viewportLength(value, viewport, axis), fallback, warnings, label)
}

/** `#rrggbb` / `rgba()` for the colors the model can represent, null for the rest. */
export function parseColor(value: string): string | null {
  if (value.trim().toLowerCase() === 'transparent') return 'rgba(0,0,0,0)'
  const color = parseCssColor(value)
  if (!color) return null
  return color.a >= 0.999
    ? formatColor({ ...color, a: 1 })
    : `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${cleanNumber(color.a)})`
}

/**
 * A paint the model cannot represent keeps its value in `attrs`: the resolved one, own or
 * inherited, so a layer never depends on its group for it (svg-editor.md, Kept paints).
 */
export function preservedPaint(value: string, context: ImportContext): string | null {
  const lower = value.toLowerCase()
  if (lower === 'none' || lower === 'inherit') return null
  const reference = value.match(URL_REFERENCE)
  if (reference) return context.gradients.has(reference[1]!) ? null : value
  return parseColor(value) === null ? value : null
}

/** Gradient stops have nowhere to preserve an unsupported color, so they warn. */
export function normalizeColor(value: string, warnings: WarningList, label: string): string {
  const color = parseColor(value)
  if (color !== null) return color
  pushWarning(
    warnings,
    `Unsupported color “${value}” on ${label}; used black.`,
    'io.svg.unsupportedColor',
    { value, label },
  )
  return '#000000'
}

/** Declarations of the `style` attribute; unmapped ones become `attrs` entries. */
export function inlineDeclarations(element: Element, warnings: WarningList): Declarations {
  return parseDeclarations(element.getAttribute('style') ?? '', () =>
    pushWarning(
      warnings,
      `Ignored malformed inline style on <${element.localName}>.`,
      'io.svg.malformedStyle',
      { element: element.localName },
    ),
  )
}

/**
 * The declarations that win over the presentation attributes, in CSS's cascade (spec
 * §6.2.1): stylesheet < inline `style` < stylesheet `!important` < inline `!important`.
 */
export function elementDeclarations(element: Element, context: ImportContext): Map<string, string> {
  const matched = resolveMatchedStyle(context.matched.get(element))
  const inline = inlineDeclarations(element, context.warnings)
  const declarations = new Map(Object.entries(matched.declarations))
  for (const [property, value] of Object.entries(inline.declarations)) {
    if (inline.important.has(property) || !matched.important.has(property))
      declarations.set(property, value)
  }
  return declarations
}

export function propertyValue(
  element: Element,
  declarations: Map<string, string>,
  name: string,
): string | null {
  return declarations.get(name) ?? element.getAttribute(name)
}

/** Whether the element or one around it, up to the root, sets a property it inherits. */
export function isSet(element: Element, name: string, context: ImportContext): boolean {
  const quiet = { ...context, warnings: createWarningList() }
  for (let at: Element | null = element; at; at = at.parentElement) {
    const value = propertyValue(at, elementDeclarations(at, quiet), name)
    if (value !== null && value.trim().toLowerCase() !== 'inherit') return true
  }
  return false
}

function inheritedValue(value: string | null, fallback: string): string {
  return value === null || value.trim().toLowerCase() === 'inherit' ? fallback : value.trim()
}

function parseDash(
  value: string | null,
  fallback: number[],
  warnings: WarningList,
  label: string,
): number[] {
  if (value === null || value.trim().toLowerCase() === 'inherit') return fallback
  if (value.trim().toLowerCase() === 'none') return []
  const values = (value.match(NUMBER_PATTERN) ?? []).map(Number)
  if (values.length === 0 || values.some((item) => item < 0)) {
    pushWarning(
      warnings,
      `Invalid stroke-dasharray on ${label}; used the inherited value.`,
      'io.svg.invalidDash',
      { label },
    )
    return fallback
  }
  return values
}

function parseFontWeight(value: string | null, fallback: number): number {
  if (value === null || value.trim().toLowerCase() === 'inherit') return fallback
  if (value.trim().toLowerCase() === 'normal') return 400
  if (value.trim().toLowerCase() === 'bold') return 700
  const weight = Number.parseInt(value, 10)
  return Number.isFinite(weight) ? weight : fallback
}

export function readStyle(
  element: Element,
  declarations: Map<string, string>,
  inherited: StyleState,
  warnings: WarningList,
  viewport: { width: number; height: number },
): { style: StyleState; opacity: number } {
  const label = `<${element.localName}>`
  const capValue = inheritedValue(
    propertyValue(element, declarations, 'stroke-linecap'),
    inherited.cap,
  )
  const joinValue = inheritedValue(
    propertyValue(element, declarations, 'stroke-linejoin'),
    inherited.join,
  )
  const anchorValue = inheritedValue(
    propertyValue(element, declarations, 'text-anchor'),
    inherited.textAnchor,
  )
  const opacity = opacityOf(
    propertyValue(element, declarations, 'opacity'),
    warnings,
    `${label} opacity`,
  )

  if (!['butt', 'round', 'square'].includes(capValue)) {
    pushWarning(
      warnings,
      `Invalid stroke-linecap on ${label}; used “${inherited.cap}”.`,
      'io.svg.invalidLineCap',
      { label, fallback: inherited.cap },
    )
  }
  if (!['miter', 'round', 'bevel'].includes(joinValue)) {
    pushWarning(
      warnings,
      `Invalid stroke-linejoin on ${label}; used “${inherited.join}”.`,
      'io.svg.invalidLineJoin',
      { label, fallback: inherited.join },
    )
  }
  if (!['start', 'middle', 'end'].includes(anchorValue)) {
    pushWarning(
      warnings,
      `Invalid text-anchor on ${label}; used “${inherited.textAnchor}”.`,
      'io.svg.invalidTextAnchor',
      { label, fallback: inherited.textAnchor },
    )
  }
  // em, ex and % are of the parent's size
  const parentSize = inherited.fontSize
  const fontSize = lengthValue(
    propertyValue(element, declarations, 'font-size'),
    parentSize,
    { width: parentSize, height: parentSize, fontSize: parentSize },
    'x',
    warnings,
    `${label} font-size`,
  )

  return {
    style: {
      fill: inheritedValue(propertyValue(element, declarations, 'fill'), inherited.fill),
      stroke: inheritedValue(propertyValue(element, declarations, 'stroke'), inherited.stroke),
      strokeWidth: lengthValue(
        propertyValue(element, declarations, 'stroke-width'),
        inherited.strokeWidth,
        { ...viewport, fontSize },
        'diagonal',
        warnings,
        `${label} stroke-width`,
      ),
      cap: ['butt', 'round', 'square'].includes(capValue)
        ? (capValue as Stroke['cap'])
        : inherited.cap,
      join: ['miter', 'round', 'bevel'].includes(joinValue)
        ? (joinValue as Stroke['join'])
        : inherited.join,
      dash: parseDash(
        propertyValue(element, declarations, 'stroke-dasharray'),
        inherited.dash,
        warnings,
        label,
      ),
      dashOffset: numeric(
        propertyValue(element, declarations, 'stroke-dashoffset'),
        inherited.dashOffset,
        warnings,
        `${label} stroke-dashoffset`,
      ),
      fontFamily: inheritedValue(
        propertyValue(element, declarations, 'font-family'),
        inherited.fontFamily,
      ),
      fontSize,
      fontWeight: parseFontWeight(
        propertyValue(element, declarations, 'font-weight'),
        inherited.fontWeight,
      ),
      textAnchor: ['start', 'middle', 'end'].includes(anchorValue)
        ? (anchorValue as StyleState['textAnchor'])
        : inherited.textAnchor,
    },
    opacity,
  }
}

export function parseOffset(value: string | null): number {
  if (!value) return 0
  const amount = Number.parseFloat(value)
  if (!Number.isFinite(amount)) return 0
  return clamp(value.trim().endsWith('%') ? amount / 100 : amount)
}

export function hasOnlyAttributes(element: Element, allowed: Set<string>): boolean {
  return Array.from(element.attributes).every((attribute) => allowed.has(attribute.name))
}

type Viewport = ImportContext['viewport']

function gradientCoordinate(
  value: string,
  axis: 'x' | 'y',
  definition: GradientDefinition,
  bounds: Bounds,
  viewport: Viewport,
): number {
  const amount = Number.parseFloat(value)
  if (!Number.isFinite(amount)) return axis === 'x' ? bounds.x : bounds.y
  if (definition.units === 'objectBoundingBox') {
    const fraction = value.trim().endsWith('%') ? amount / 100 : amount
    return (
      (axis === 'x' ? bounds.x : bounds.y) +
      fraction * (axis === 'x' ? bounds.width : bounds.height)
    )
  }
  if (value.trim().endsWith('%'))
    return (amount / 100) * (axis === 'x' ? viewport.width : viewport.height)
  return amount
}

/**
 * A radial gradient's radius: a fraction of the box's longer side (an ellipse in a
 * non-square box becomes a circle), or a percentage of the viewport's normalised
 * diagonal (docs/spec/svg-editor.md, Radial gradients).
 */
function gradientRadius(
  definition: GradientDefinition,
  value: string,
  bounds: Bounds,
  viewport: Viewport,
): number {
  const amount = Number.parseFloat(value)
  const percent = value.trim().endsWith('%')
  if (definition.units === 'objectBoundingBox')
    return (percent ? amount / 100 : amount) * Math.max(bounds.width, bounds.height)
  return percent
    ? ((amount / 100) * Math.hypot(viewport.width, viewport.height)) / Math.SQRT2
    : amount
}

/** The model paint of a gradient definition on a shape with the box `bounds`. */
export function gradientPaint(
  definition: GradientDefinition,
  bounds: Bounds,
  viewport: Viewport,
): Paint {
  const at = (x: string, y: string) => ({
    x: gradientCoordinate(x, 'x', definition, bounds, viewport),
    y: gradientCoordinate(y, 'y', definition, bounds, viewport),
  })
  const stops = definition.stops.map((stop) => ({ ...stop }))
  if (definition.type === 'linear') {
    const from = at(definition.x1, definition.y1)
    let to = at(definition.x2, definition.y2)
    const { width, height } = bounds
    if (definition.units === 'objectBoundingBox' && to.x !== from.x && to.y !== from.y) {
      // the box stretches the lines of one colour too: this end gives the same lines
      const [u, v] = [(to.x - from.x) / width, (to.y - from.y) / height]
      const by = (u * u + v * v) / ((u / width) ** 2 + (v / height) ** 2)
      to = { x: from.x + (u / width) * by, y: from.y + (v / height) * by }
    }
    return { kind: 'linear-gradient', from, to, stops }
  }
  const center = at(definition.cx, definition.cy)
  const focal = at(definition.fx, definition.fy)
  const radius = gradientRadius(definition, definition.r, bounds, viewport)
  return {
    kind: 'radial-gradient',
    center,
    radius:
      Number.isFinite(radius) && radius > 0
        ? radius
        : 0.5 * Math.max(bounds.width, bounds.height, 1),
    ...(focal.x !== center.x || focal.y !== center.y ? { focal } : {}),
    stops,
  }
}

/** the root's width or height in CSS px: physical units converted, px and plain numbers as they are */
function rootLength(
  value: string | null,
  fallback: number,
  warnings: WarningList,
  label: string,
): number {
  const unit = /(in|cm|mm|pt|pc)$/i.exec(value?.trim() ?? '')?.[1]?.toLowerCase()
  const n = numeric(value, fallback, warnings, label)
  return unit && Number.isFinite(Number.parseFloat(value!)) ? n * PX[unit]! : n
}

/** the drawing's size and origin: its viewBox, else its width and height */
export function readSize(root: Element, warnings: WarningList) {
  const viewBoxValues = (root.getAttribute('viewBox')?.match(NUMBER_PATTERN) ?? []).map(Number)
  if (viewBoxValues.length === 4 && viewBoxValues[2] > 0 && viewBoxValues[3] > 0) {
    return {
      width: viewBoxValues[2],
      height: viewBoxValues[3],
      minX: viewBoxValues[0],
      minY: viewBoxValues[1],
    }
  }
  if (root.hasAttribute('viewBox'))
    pushWarning(
      warnings,
      'Invalid SVG viewBox; used width and height instead.',
      'io.svg.invalidViewBox',
    )
  const width = rootLength(root.getAttribute('width'), 800, warnings, '<svg> width')
  const height = rootLength(root.getAttribute('height'), 600, warnings, '<svg> height')
  return {
    width: width > 0 ? width : 800,
    height: height > 0 ? height : 600,
    minX: 0,
    minY: 0,
  }
}
