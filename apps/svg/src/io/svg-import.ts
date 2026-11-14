// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { TranslationMessage, TranslationVars } from '../i18n'
import {
  createEllipse,
  createGroup,
  createImage,
  createLine,
  createPath,
  createPolygon,
  createRect,
  createText,
} from '../model/factories'
import { decomposeMatrix, matrixForTransform, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Paint, Project, SceneNode, Stroke, SvgRect, Transform, Vec2 } from '../model/types'
import { parseStyleSheet, resolveMatchedStyle } from './svg-css'
import type { CssRule } from './svg-css'
import { NO_BACKGROUND } from '../model/background'
import { BACKGROUND_ATTRIBUTE, fallbackLayerName } from './svg-serialization'
import {
  SVG_NAMESPACE,
  collectRootAttributes,
  createPreservationContext,
  foreignNodeFromElement,
  isDefinitionElement,
  isNonRenderingChild,
  isPreservedHeadElement,
  isSvgElement,
  isUnsafeAttribute,
  preserveDefinition,
  preserveHeadElement,
  preservedChildrenOf,
} from './svg-preserve'
import type { PreservationContext } from './svg-preserve'

const SUPPORTED_ELEMENTS = new Set([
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
const MAPPED_PROPERTIES = new Set([...PRESENTATION_ATTRIBUTES, 'display'])

/** Attributes handled by the geometry mapping of each element. */
const ELEMENT_ATTRIBUTES: Record<string, Set<string>> = {
  g: new Set(),
  rect: new Set(['x', 'y', 'width', 'height', 'rx', 'ry']),
  ellipse: new Set(['cx', 'cy', 'rx', 'ry']),
  circle: new Set(['cx', 'cy', 'r']),
  line: new Set(['x1', 'y1', 'x2', 'y2']),
  polyline: new Set(['points']),
  polygon: new Set(['points']),
  path: new Set(['d']),
  text: new Set(['x', 'y']),
  image: new Set(['x', 'y', 'width', 'height', 'href', 'xlink:href']),
}

/**
 * Geometry the importer maps onto the model. Presentation attributes have their own
 * list; these are excluded from `attrs` for every element type because SVG 2 also
 * allows them as CSS declarations, where they would fight the mapped value.
 */
const GEOMETRY_PROPERTIES = new Set([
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
const COMPLEX_TSPAN_ATTRIBUTES = ['x', 'y', 'dx', 'dy', 'rotate', 'textLength']

const GRADIENT_ATTRIBUTES = new Set(['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits'])
const STOP_ATTRIBUTES = new Set(['id', 'offset', 'stop-color', 'stop-opacity', 'style'])

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
const NUMBER_PATTERN = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g
const URL_REFERENCE = /^url\(\s*["']?#([^\s"')]+)["']?\s*\)$/i
const XML_NAME = /^[A-Za-z_][\w.-]*$/

/**
 * Additive import options; `io` stays pure, so layout measuring is injected. The
 * source element is passed along so a measurer can resolve `url(#…)` references
 * against the document the markup came from.
 */
interface SvgImportOptions {
  measureBBox?(markup: string, element?: Element): SvgRect | null
}

interface WarningList {
  legacy: string[]
  messages: TranslationMessage[]
}

function createWarningList(): WarningList {
  return { legacy: [], messages: [] }
}

function pushWarning(
  warnings: WarningList,
  message: string,
  key: string,
  vars?: TranslationVars,
): void {
  warnings.legacy.push(message)
  warnings.messages.push(vars ? { key, vars } : { key })
}

interface StyleState {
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

interface GradientDefinition {
  units: 'userSpaceOnUse' | 'objectBoundingBox'
  x1: string
  y1: string
  x2: string
  y2: string
  stops: Array<{ offset: number; color: string; opacity: number }>
}

interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

interface ImportContext {
  warnings: WarningList
  nodes: Record<string, SceneNode>
  usedIds: Set<string>
  gradients: Map<string, GradientDefinition>
  /** Gradient elements mapped onto the model, so they are not preserved twice. */
  mappedGradients: Set<Element>
  /** Ids of the gradients a node actually references. */
  usedGradients: Set<string>
  /** Definition elements to preserve, in source order. */
  definitions: Element[]
  documentIds: Set<string>
  cssRules: CssRule[]
  preservation: PreservationContext
  viewport: { width: number; height: number }
  foreignCount: number
  hoistedCount: number
}

const DEFAULT_STYLE: StyleState = {
  fill: '#000000',
  stroke: 'none',
  strokeWidth: 1,
  cap: 'butt',
  join: 'miter',
  dash: [],
  dashOffset: 0,
  fontFamily: 'Arial, sans-serif',
  fontSize: 16,
  fontWeight: 400,
  textAnchor: 'start',
}

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  aqua: '#00ffff',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  olive: '#808000',
  lime: '#00ff00',
  teal: '#008080',
  navy: '#000080',
  purple: '#800080',
  orange: '#ffa500',
  transparent: 'rgba(0,0,0,0)',
}

function cleanNumber(value: number): number {
  if (Math.abs(value) < 1e-10) return 0
  return Number(value.toFixed(8))
}

function translation(x: number, y: number): Matrix {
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

function parseTransform(value: string | null, warnings: WarningList, label: string): Matrix {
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

function exportedTransform(value: string | null): Transform | null {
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

function transformFromMatrix(matrix: Matrix, warnings?: WarningList, label?: string): Transform {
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

function numeric(
  value: string | null,
  fallback: number,
  warnings: WarningList,
  label: string,
): number {
  if (value === null || value.trim() === '') return fallback
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) {
    pushWarning(
      warnings,
      `Invalid numeric value for ${label}; used ${fallback}.`,
      'io.svg.invalidNumber',
      { label, fallback },
    )
    return fallback
  }
  return parsed
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function colorByte(value: number): string {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, '0')
}

/** `#rrggbb` / `rgba()` for the colors the model can represent, null for the rest. */
function parseColor(value: string): string | null {
  const color = value.trim().toLowerCase()
  const named = NAMED_COLORS[color]
  if (named) return named

  const hex = color.match(/^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i)
  if (hex) {
    let digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      digits = digits
        .split('')
        .map((digit) => digit + digit)
        .join('')
    }
    if (digits.length === 6) return `#${digits}`
    const alpha = Number.parseInt(digits.slice(6, 8), 16) / 255
    return alpha >= 0.999
      ? `#${digits.slice(0, 6)}`
      : `rgba(${Number.parseInt(digits.slice(0, 2), 16)},${Number.parseInt(digits.slice(2, 4), 16)},${Number.parseInt(digits.slice(4, 6), 16)},${cleanNumber(alpha)})`
  }

  const rgb = color.match(
    /^rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/,
  )
  if (rgb) {
    const component = (part: string) =>
      part.endsWith('%')
        ? clamp(Number.parseFloat(part), 0, 100) * 2.55
        : clamp(Number.parseFloat(part), 0, 255)
    const alpha =
      rgb[4] === undefined
        ? 1
        : rgb[4].endsWith('%')
          ? clamp(Number.parseFloat(rgb[4]) / 100)
          : clamp(Number(rgb[4]))
    const red = component(rgb[1])
    const green = component(rgb[2])
    const blue = component(rgb[3])
    return alpha >= 0.999
      ? `#${colorByte(red)}${colorByte(green)}${colorByte(blue)}`
      : `rgba(${Math.round(red)},${Math.round(green)},${Math.round(blue)},${cleanNumber(alpha)})`
  }

  return null
}

/** Gradient stops have nowhere to preserve an unsupported color, so they warn. */
function normalizeColor(value: string, warnings: WarningList, label: string): string {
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
function inlineDeclarations(element: Element, warnings: WarningList): Map<string, string> {
  const result = new Map<string, string>()
  const raw = element.getAttribute('style')
  if (!raw) return result
  for (const declaration of raw.split(';')) {
    if (!declaration.trim()) continue
    const separator = declaration.indexOf(':')
    if (separator < 0) {
      pushWarning(
        warnings,
        `Ignored malformed inline style on <${element.localName}>.`,
        'io.svg.malformedStyle',
        { element: element.localName },
      )
      continue
    }
    result.set(
      declaration.slice(0, separator).trim().toLowerCase(),
      declaration.slice(separator + 1).trim(),
    )
  }
  return result
}

/** Matched stylesheet rules under the inline `style` attribute (spec §6.2.1). */
function elementDeclarations(element: Element, context: ImportContext): Map<string, string> {
  const declarations = new Map<string, string>()
  for (const [property, value] of Object.entries(resolveMatchedStyle(element, context.cssRules))) {
    declarations.set(property, value)
  }
  for (const [property, value] of inlineDeclarations(element, context.warnings)) {
    declarations.set(property, value)
  }
  return declarations
}

function propertyValue(
  element: Element,
  declarations: Map<string, string>,
  name: string,
): string | null {
  return declarations.get(name) ?? element.getAttribute(name)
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

function readStyle(
  element: Element,
  declarations: Map<string, string>,
  inherited: StyleState,
  warnings: WarningList,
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
  const opacityValue = propertyValue(element, declarations, 'opacity')
  const opacity =
    opacityValue === null ? 1 : clamp(numeric(opacityValue, 1, warnings, `${label} opacity`))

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

  return {
    style: {
      fill: inheritedValue(propertyValue(element, declarations, 'fill'), inherited.fill),
      stroke: inheritedValue(propertyValue(element, declarations, 'stroke'), inherited.stroke),
      strokeWidth: numeric(
        propertyValue(element, declarations, 'stroke-width'),
        inherited.strokeWidth,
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
      fontSize: numeric(
        propertyValue(element, declarations, 'font-size'),
        inherited.fontSize,
        warnings,
        `${label} font-size`,
      ),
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

function parseOffset(value: string | null): number {
  if (!value) return 0
  const amount = Number.parseFloat(value)
  if (!Number.isFinite(amount)) return 0
  return clamp(value.trim().endsWith('%') ? amount / 100 : amount)
}

function hasOnlyAttributes(element: Element, allowed: Set<string>): boolean {
  return Array.from(element.attributes).every((attribute) => allowed.has(attribute.name))
}

/**
 * Reads a `<linearGradient>` the model can represent. Anything richer
 * (gradientTransform, `xlink:href` chains, radial gradients) returns false and
 * stays in `preserved.defs` instead.
 */
function readGradient(element: Element, context: ImportContext): boolean {
  if (!isSvgElement(element, 'linearGradient')) return false
  const id = element.getAttribute('id')?.trim()
  if (!id || !hasOnlyAttributes(element, GRADIENT_ATTRIBUTES)) return false
  const unitsValue = element.getAttribute('gradientUnits')
  if (unitsValue !== null && unitsValue !== 'userSpaceOnUse' && unitsValue !== 'objectBoundingBox')
    return false

  const stops: GradientDefinition['stops'] = []
  for (const child of Array.from(element.children)) {
    if (!isSvgElement(child, 'stop') || !hasOnlyAttributes(child, STOP_ATTRIBUTES)) return false
    const inline = new Map<string, string>()
    for (const [property, value] of inlineDeclarations(child, context.warnings)) {
      if (property !== 'stop-color' && property !== 'stop-opacity') return false
      inline.set(property, value)
    }
    const colorValue = inline.get('stop-color') ?? child.getAttribute('stop-color') ?? '#000000'
    const opacityValue = inline.get('stop-opacity') ?? child.getAttribute('stop-opacity')
    stops.push({
      offset: parseOffset(child.getAttribute('offset')),
      color: normalizeColor(colorValue, context.warnings, `gradient #${id}`),
      opacity:
        opacityValue === null || opacityValue === undefined
          ? 1
          : clamp(numeric(opacityValue, 1, context.warnings, `gradient #${id} stop-opacity`)),
    })
  }

  context.gradients.set(id, {
    units: unitsValue === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox',
    x1: element.getAttribute('x1') ?? '0%',
    y1: element.getAttribute('y1') ?? '0%',
    x2: element.getAttribute('x2') ?? '100%',
    y2: element.getAttribute('y2') ?? '0%',
    stops:
      stops.length > 0
        ? stops.sort((a, b) => a.offset - b.offset)
        : [
            { offset: 0, color: '#000000', opacity: 1 },
            { offset: 1, color: '#000000', opacity: 1 },
          ],
  })
  return true
}

function readGradients(root: Element, context: ImportContext): void {
  for (const container of Array.from(root.getElementsByTagName('*'))) {
    if (!isSvgElement(container, 'defs')) continue
    for (const definition of Array.from(container.children)) {
      if (readGradient(definition, context)) context.mappedGradients.add(definition)
    }
  }
}

function gradientCoordinate(
  value: string,
  axis: 'x' | 'y',
  definition: GradientDefinition,
  bounds: Bounds,
  viewport: ImportContext['viewport'],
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

function paintFromValue(
  value: string,
  bounds: Bounds,
  context: ImportContext,
  label: string,
): Paint {
  if (value.trim().toLowerCase() === 'none') return { kind: 'none' }
  const reference = value.trim().match(URL_REFERENCE)
  if (reference) {
    const gradient = context.gradients.get(reference[1])
    if (gradient) context.usedGradients.add(reference[1])
    if (!gradient) {
      // Unmappable references stay in `attrs`; only dangling ones are worth a warning.
      if (!context.documentIds.has(reference[1])) {
        pushWarning(
          context.warnings,
          `Missing linear gradient #${reference[1]} referenced by ${label}; used none.`,
          'io.svg.missingGradient',
          { id: reference[1], label },
        )
      }
      return { kind: 'none' }
    }
    return {
      kind: 'linear-gradient',
      from: {
        x: gradientCoordinate(gradient.x1, 'x', gradient, bounds, context.viewport),
        y: gradientCoordinate(gradient.y1, 'y', gradient, bounds, context.viewport),
      },
      to: {
        x: gradientCoordinate(gradient.x2, 'x', gradient, bounds, context.viewport),
        y: gradientCoordinate(gradient.y2, 'y', gradient, bounds, context.viewport),
      },
      stops: gradient.stops.map((stop) => ({ ...stop })),
    }
  }
  // `currentColor`, `context-fill` and friends have no model equivalent: the paint
  // stays neutral and the original value is kept in `attrs` (see `preservedPaint`).
  const color = parseColor(value)
  return color === null ? { kind: 'none' } : { kind: 'solid', color }
}

function paintAndStroke(style: StyleState, bounds: Bounds, context: ImportContext, label: string) {
  const fill = paintFromValue(style.fill, bounds, context, `${label} fill`)
  const strokePaint = paintFromValue(style.stroke, bounds, context, `${label} stroke`)
  const stroke: Stroke | null =
    strokePaint.kind === 'none'
      ? null
      : {
          paint: strokePaint,
          width: Math.max(0, style.strokeWidth),
          cap: style.cap,
          join: style.join,
          dash: style.dash,
          dashOffset: style.dashOffset,
        }
  return { fill, stroke }
}

/** A paint the model cannot represent keeps its original value in `attrs`. */
function preservedPaint(
  element: Element,
  declarations: Map<string, string>,
  name: 'fill' | 'stroke',
  context: ImportContext,
): string | null {
  const raw = propertyValue(element, declarations, name)
  if (raw === null) return null
  const value = raw.trim()
  const lower = value.toLowerCase()
  if (lower === 'none' || lower === 'inherit') return null
  const reference = value.match(URL_REFERENCE)
  if (reference) return context.gradients.has(reference[1]) ? null : value
  return parseColor(value) === null ? value : null
}

/** The model keeps one corner radius; a differing `ry` is preserved verbatim. */
function preservedCornerRadius(element: Element): string | null {
  if (element.localName !== 'rect') return null
  const ry = element.getAttribute('ry')
  if (ry === null) return null
  const rx = element.getAttribute('rx')
  return rx !== null && Number(rx) !== Number(ry) ? ry : null
}

/** Every attribute and declaration the importer could not map, kept verbatim. */
function collectAttrs(
  element: Element,
  declarations: Map<string, string>,
  geometry: Set<string>,
  context: ImportContext,
): Record<string, string> | undefined {
  const attrs: Record<string, string> = {}
  // Declarations whose property is not a valid XML name (`-inkscape-…`) cannot become
  // attributes, so they are kept as a `style` remainder instead.
  const style: string[] = []
  // `attrs` is spread onto the canvas element, so it is sanitised like markup.
  const keep = (name: string, value: string) => {
    if (isUnsafeAttribute(name, value)) context.preservation.scriptStripped = true
    else attrs[name] = value
  }
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name
    if (name === 'style' || name === 'data-name') continue
    if (geometry.has(name) || GEOMETRY_PROPERTIES.has(name) || MAPPED_PROPERTIES.has(name)) continue
    keep(name, attribute.value)
  }
  for (const [property, value] of declarations) {
    if (
      geometry.has(property) ||
      GEOMETRY_PROPERTIES.has(property) ||
      MAPPED_PROPERTIES.has(property)
    )
      continue
    if (!XML_NAME.test(property)) style.push(`${property}:${value}`)
    else keep(property, value)
  }
  const display = propertyValue(element, declarations, 'display')
  if (display !== null && display.trim() !== 'none') attrs.display = display
  for (const name of ['fill', 'stroke'] as const) {
    const paint = preservedPaint(element, declarations, name, context)
    if (paint !== null) attrs[name] = paint
  }
  const radius = preservedCornerRadius(element)
  if (radius !== null) attrs.ry = radius
  if (style.length > 0) attrs.style = style.join(';')
  return Object.keys(attrs).length > 0 ? attrs : undefined
}

function pointsFromAttribute(value: string | null, warnings: WarningList, label: string): Vec2[] {
  const values = (value?.match(NUMBER_PATTERN) ?? []).map(Number)
  if (values.length % 2 !== 0)
    pushWarning(
      warnings,
      `Ignored an unmatched coordinate in ${label} points.`,
      'io.svg.unmatchedPoint',
      { label },
    )
  const points: Vec2[] = []
  for (let index = 0; index + 1 < values.length; index += 2) {
    points.push({ x: values[index], y: values[index + 1] })
  }
  return points
}

function boundsForPoints(points: Vec2[]): Bounds {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  const x = Math.min(...points.map((point) => point.x))
  const y = Math.min(...points.map((point) => point.y))
  return {
    x,
    y,
    width: Math.max(...points.map((point) => point.x)) - x,
    height: Math.max(...points.map((point) => point.y)) - y,
  }
}

function elementName(element: Element, fallback: string): string {
  return element.getAttribute('data-name')?.trim() || element.getAttribute('id')?.trim() || fallback
}

function nodeId(element: Element, context: ImportContext): string | undefined {
  const sourceId = element.getAttribute('id')?.trim()
  if (!sourceId) return undefined
  if (!context.usedIds.has(sourceId)) {
    context.usedIds.add(sourceId)
    return sourceId
  }
  pushWarning(
    context.warnings,
    `Duplicate SVG id “${sourceId}” was replaced.`,
    'io.svg.duplicateId',
    { id: sourceId },
  )
  return undefined
}

function register(node: SceneNode, context: ImportContext): string {
  context.usedIds.add(node.id)
  context.nodes[node.id] = node
  return node.id
}

function transformFor(element: Element, offset: Vec2, context: ImportContext): Transform {
  const label = `<${element.localName}${element.getAttribute('id') ? `#${element.getAttribute('id')}` : ''}>`
  const editorTransform =
    offset.x === 0 && offset.y === 0 ? exportedTransform(element.getAttribute('transform')) : null
  if (editorTransform) return editorTransform
  const matrix = multiplyMatrices(
    parseTransform(element.getAttribute('transform'), context.warnings, label),
    translation(offset.x, offset.y),
  )
  return transformFromMatrix(matrix, context.warnings, label)
}

/** `<text>` is modelled only when its children carry no own positioning. */
function isSimpleText(element: Element): boolean {
  return Array.from(element.childNodes).every((child) => {
    if (child.nodeType !== 1) return true
    const candidate = child as Element
    if (isNonRenderingChild(candidate)) return true
    return (
      isSvgElement(candidate, 'tspan') &&
      !COMPLEX_TSPAN_ATTRIBUTES.some((name) => candidate.hasAttribute(name))
    )
  })
}

function simpleTextContent(element: Element): string {
  return Array.from(element.childNodes)
    .map((child) => {
      if (child.nodeType === 3) return child.nodeValue ?? ''
      if (child.nodeType === 1 && !isNonRenderingChild(child as Element))
        return child.textContent ?? ''
      return ''
    })
    .join('')
}

function collectDefsChildren(element: Element, context: ImportContext): void {
  context.definitions.push(...Array.from(element.children))
}

/**
 * Definitions are serialised once the whole tree is known: a gradient the model
 * took over is dropped here, an unreferenced one is preserved like any other
 * definition.
 */
function finalizeDefinitions(context: ImportContext): void {
  for (const definition of context.definitions) {
    const id = definition.getAttribute('id') ?? ''
    if (context.mappedGradients.has(definition) && context.usedGradients.has(id)) continue
    preserveDefinition(context.preservation, definition)
  }
}

/** Definitions found outside the root `<defs>` are moved into it. */
function hoistDefinition(element: Element, context: ImportContext): void {
  context.hoistedCount += 1
  if (isSvgElement(element, 'defs')) {
    collectDefsChildren(element, context)
    return
  }
  context.definitions.push(element)
}

/**
 * A group this editor wraps a bone-attached part in (docs/spec/svg-bones.md, Save and
 * export). In the setup pose the wrappers of a part compose to the identity, so a file
 * imported without its metadata drops them and keeps their content where it is drawn.
 */
function isBoneWrapper(element: Element): boolean {
  return isSvgElement(element, 'g') && element.hasAttribute('data-gladoffice-bone')
}

/** The element's node, or the nodes inside a bone wrapper group. */
function importElements(element: Element, style: StyleState, context: ImportContext): string[] {
  if (isBoneWrapper(element)) return importChildren(element, style, context)
  const id = importElement(element, style, context)
  return id ? [id] : []
}

function importChildren(parent: Element, style: StyleState, context: ImportContext): string[] {
  const ids: string[] = []
  for (const child of Array.from(parent.children)) {
    if (isNonRenderingChild(child)) continue
    ids.push(...importElements(child, style, context))
  }
  return ids
}

/** Children of a modelled shape that are neither preserved nor renderable. */
function reportUnsupportedChildren(element: Element, context: ImportContext): void {
  for (const child of Array.from(element.children)) {
    if (isNonRenderingChild(child) || isSvgElement(child, 'tspan')) continue
    if (isDefinitionElement(child)) {
      hoistDefinition(child, context)
      continue
    }
    pushWarning(
      context.warnings,
      `Ignored unsupported <${child.localName}> element.`,
      'io.svg.unsupportedElement',
      { element: child.localName },
    )
  }
}

/** Attributes that identify an element; no CSS declaration may overwrite them. */
const NEVER_BAKED = new Set(['id', 'class'])

/** `<text>` is modelled only when its children carry no own positioning (see `isSimpleText`). */
function isModelledElement(element: Element): boolean {
  const tag = element.localName
  return (
    element.namespaceURI === SVG_NAMESPACE &&
    SUPPORTED_ELEMENTS.has(tag) &&
    (tag !== 'text' || isSimpleText(element))
  )
}

/**
 * Geometry the importer reads straight from the attributes of an element it maps —
 * a declaration for one of those is dropped from `attrs` as well, so baking it would
 * change the imported geometry. Returns null for an element kept as verbatim markup,
 * where every declaration is baked.
 */
function bakedGeometryExceptions(element: Element, context: ImportContext): Set<string> | null {
  // The root's width, height, viewBox and transform are read by `readSize` and the
  // root matrix, so it is treated like a mapped element here.
  if (element === context.preservation.root) return new Set()
  return isModelledElement(element) ? (ELEMENT_ATTRIBUTES[element.localName] ?? new Set()) : null
}

/**
 * Bakes the declarations the stylesheet resolves for one element onto it, as
 * presentation attributes. Cascade: presentation attribute < matched rule < inline
 * `style`; a property that is not a valid XML name joins the `style` attribute, the
 * same rule `attrs.style` follows.
 */
function bakeElementStyle(element: Element, context: ImportContext, quiet: WarningList): void {
  const geometry = bakedGeometryExceptions(element, context)
  const inline = inlineDeclarations(element, quiet)
  const remainder: string[] = []
  for (const [property, value] of Object.entries(resolveMatchedStyle(element, context.cssRules))) {
    if (inline.has(property) || NEVER_BAKED.has(property)) continue
    if (geometry && (geometry.has(property) || GEOMETRY_PROPERTIES.has(property))) continue
    if (isUnsafeAttribute(property, value)) context.preservation.scriptStripped = true
    else if (XML_NAME.test(property)) element.setAttribute(property, value)
    else remainder.push(`${property}:${value}`)
  }
  if (remainder.length > 0) {
    const existing = (element.getAttribute('style') ?? '').trim().replace(/;$/, '').trim()
    element.setAttribute('style', [existing, ...remainder].filter(Boolean).join(';'))
  }
}

function bakeElementTree(element: Element, context: ImportContext, quiet: WarningList): void {
  // A <style> is consumed by `collectStyleSheets` and a <script> never survives the
  // import, so neither is styled; the markup inside a <foreignObject> keeps its own
  // stylesheet (`collectStyleSheets` leaves it alone) and is not touched either.
  if (element.localName === 'script' || element.localName === 'style') return
  if (element.namespaceURI === SVG_NAMESPACE) bakeElementStyle(element, context, quiet)
  if (isSvgElement(element, 'foreignObject')) return
  for (const child of Array.from(element.children)) bakeElementTree(child, context, quiet)
}

/**
 * Stylesheet rules are consumed on import (spec §6.2.1), so before anything is read
 * from the tree the declarations they resolve to are baked onto the parsed source
 * document as presentation attributes. Everything downstream — the foreign markup the
 * exporter re-emits, the element the bbox measurer mounts, and the attribute mapping
 * of modelled elements — then sees the styling in place. Modelled elements keep the
 * values they had: their own cascade already resolved the same rules, and the geometry
 * the importer maps itself is left to the original attributes.
 */
function bakeStyleSheet(context: ImportContext): void {
  if (context.cssRules.length === 0) return
  // A malformed inline style is reported when the element is imported; parsing it
  // here as well must not report it twice.
  bakeElementTree(context.preservation.root, context, createWarningList())
}

function importElement(
  element: Element,
  inherited: StyleState,
  context: ImportContext,
): string | null {
  // Namespace-agnostic: an `<h:script>` in the content tree is dropped like an SVG one.
  if (element.localName === 'script') {
    context.preservation.scriptStripped = true
    return null
  }
  if (isDefinitionElement(element)) {
    hoistDefinition(element, context)
    return null
  }

  const tag = element.localName
  const modelled = isModelledElement(element)
  const id = nodeId(element, context)
  if (!modelled) {
    const foreign = foreignNodeFromElement(context.preservation, element, id)
    if (!foreign) return null
    context.foreignCount += 1
    return register(foreign, context)
  }

  const declarations = elementDeclarations(element, context)
  const { style, opacity } = readStyle(element, declarations, inherited, context.warnings)
  const preservedChildren = preservedChildrenOf(context.preservation, element)
  const attrs = collectAttrs(element, declarations, ELEMENT_ATTRIBUTES[tag], context)
  const visible = propertyValue(element, declarations, 'display')?.trim() !== 'none'
  const fallbackName = fallbackLayerName(tag)
  const common = {
    id,
    name: elementName(element, fallbackName),
    opacity,
    visible,
    ...(attrs ? { attrs } : {}),
    ...(preservedChildren ? { preservedChildren } : {}),
  }

  if (tag === 'g') {
    const children = importChildren(element, style, context)
    const paint = paintAndStroke(
      style,
      { x: 0, y: 0, width: context.viewport.width, height: context.viewport.height },
      context,
      '<g>',
    )
    return register(
      createGroup({
        ...common,
        children,
        transform: transformFor(element, { x: 0, y: 0 }, context),
        ...paint,
      }),
      context,
    )
  }

  reportUnsupportedChildren(element, context)
  let node: SceneNode
  if (tag === 'rect') {
    const width = Math.max(
      0,
      numeric(element.getAttribute('width'), 0, context.warnings, '<rect> width'),
    )
    const height = Math.max(
      0,
      numeric(element.getAttribute('height'), 0, context.warnings, '<rect> height'),
    )
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<rect> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<rect> y')
    const bounds = { x: 0, y: 0, width, height }
    node = createRect({
      ...common,
      width,
      height,
      rx: Math.max(
        0,
        numeric(
          element.getAttribute('rx') ?? element.getAttribute('ry'),
          0,
          context.warnings,
          '<rect> rx',
        ),
      ),
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(style, bounds, context, '<rect>'),
    })
  } else if (tag === 'ellipse' || tag === 'circle') {
    const rx = Math.max(
      0,
      numeric(
        element.getAttribute(tag === 'circle' ? 'r' : 'rx'),
        0,
        context.warnings,
        `<${tag}> radius`,
      ),
    )
    const ry =
      tag === 'circle'
        ? rx
        : Math.max(0, numeric(element.getAttribute('ry'), 0, context.warnings, '<ellipse> ry'))
    const cx = numeric(element.getAttribute('cx'), 0, context.warnings, `<${tag}> cx`)
    const cy = numeric(element.getAttribute('cy'), 0, context.warnings, `<${tag}> cy`)
    const bounds = { x: -rx, y: -ry, width: rx * 2, height: ry * 2 }
    node = createEllipse({
      ...common,
      rx,
      ry,
      transform: transformFor(element, { x: cx, y: cy }, context),
      ...paintAndStroke(style, bounds, context, `<${tag}>`),
    })
  } else if (tag === 'line') {
    const x1 = numeric(element.getAttribute('x1'), 0, context.warnings, '<line> x1')
    const y1 = numeric(element.getAttribute('y1'), 0, context.warnings, '<line> y1')
    const x2 = numeric(element.getAttribute('x2'), 0, context.warnings, '<line> x2') - x1
    const y2 = numeric(element.getAttribute('y2'), 0, context.warnings, '<line> y2') - y1
    const bounds = boundsForPoints([
      { x: 0, y: 0 },
      { x: x2, y: y2 },
    ])
    node = createLine({
      ...common,
      x2,
      y2,
      transform: transformFor(element, { x: x1, y: y1 }, context),
      ...paintAndStroke(style, bounds, context, '<line>'),
    })
  } else if (tag === 'polyline' || tag === 'polygon') {
    const points = pointsFromAttribute(element.getAttribute('points'), context.warnings, `<${tag}>`)
    node = createPolygon({
      ...common,
      points,
      closed: tag === 'polygon',
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paintAndStroke(style, boundsForPoints(points), context, `<${tag}>`),
    })
  } else if (tag === 'path') {
    const d = element.getAttribute('d') ?? ''
    const pathNumbers = (d.match(NUMBER_PATTERN) ?? []).map(Number)
    const approximatePoints: Vec2[] = []
    for (let index = 0; index + 1 < pathNumbers.length; index += 2) {
      approximatePoints.push({ x: pathNumbers[index], y: pathNumbers[index + 1] })
    }
    node = createPath({
      ...common,
      d,
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paintAndStroke(style, boundsForPoints(approximatePoints), context, '<path>'),
    })
  } else if (tag === 'text') {
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<text> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<text> y')
    const text = simpleTextContent(element)
    const estimatedWidth = text.length * style.fontSize * 0.6
    const startX =
      style.textAnchor === 'middle'
        ? -estimatedWidth / 2
        : style.textAnchor === 'end'
          ? -estimatedWidth
          : 0
    node = createText({
      ...common,
      text,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      textAnchor: style.textAnchor,
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(
        style,
        { x: startX, y: -style.fontSize, width: estimatedWidth, height: style.fontSize },
        context,
        '<text>',
      ),
    })
  } else {
    const width = Math.max(
      0,
      numeric(element.getAttribute('width'), 0, context.warnings, '<image> width'),
    )
    const height = Math.max(
      0,
      numeric(element.getAttribute('height'), 0, context.warnings, '<image> height'),
    )
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<image> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<image> y')
    node = createImage({
      ...common,
      width,
      height,
      href: element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? '',
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(style, { x: 0, y: 0, width, height }, context, '<image>'),
    })
  }
  return register(node, context)
}

function readSize(root: Element, warnings: WarningList) {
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
  const width = numeric(root.getAttribute('width'), 800, warnings, '<svg> width')
  const height = numeric(root.getAttribute('height'), 600, warnings, '<svg> height')
  return {
    width: width > 0 ? width : 800,
    height: height > 0 ? height : 600,
    minX: 0,
    minY: 0,
  }
}

function hasForeignObjectAncestor(element: Element): boolean {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.localName === 'foreignObject') return true
  }
  return false
}

/**
 * Every `<style>` element, consumed and removed from the tree (spec §6.2.1). A
 * stylesheet inside a `<foreignObject>` belongs to that foreign markup and stays.
 */
function collectStyleSheets(root: Element): { rules: CssRule[]; unsupported: string[] } {
  const rules: CssRule[] = []
  const unsupported: string[] = []
  for (const style of Array.from(root.getElementsByTagName('style'))) {
    if (hasForeignObjectAncestor(style)) continue
    const sheet = parseStyleSheet(style.textContent ?? '')
    for (const rule of sheet.rules) rules.push({ ...rule, order: rules.length })
    unsupported.push(...sheet.unsupported)
    style.remove()
  }
  return { rules, unsupported }
}

function collectDocumentIds(root: Element): Set<string> {
  const ids = new Set<string>()
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    const id = element.getAttribute('id')
    if (id) ids.add(id)
  }
  return ids
}

function selectorList(unsupported: string[]): string {
  return unsupported.map((rule) => rule.split('{')[0].trim() || rule).join(', ')
}

/** Parse a static SVG document into the editor's scene graph. */
export function importSvg(
  svgText: string,
  options: SvgImportOptions = {},
): {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
} {
  const document = new DOMParser().parseFromString(trustedHtml(svgText), 'image/svg+xml')
  const parseError = document.querySelector('parsererror')
  const root = document.documentElement
  if (parseError || root.localName.toLowerCase() !== 'svg') {
    throw new Error('Unable to import SVG: the file is not valid SVG markup.')
  }

  const warnings = createWarningList()
  const size = readSize(root, warnings)
  const stylesheet = collectStyleSheets(root)
  const preservation = createPreservationContext(root, options.measureBBox)
  const context: ImportContext = {
    warnings,
    nodes: Object.create(null) as Record<string, SceneNode>,
    usedIds: new Set(),
    gradients: new Map(),
    mappedGradients: new Set(),
    usedGradients: new Set(),
    definitions: [],
    documentIds: collectDocumentIds(root),
    cssRules: stylesheet.rules,
    preservation,
    viewport: { width: size.width, height: size.height },
    foreignCount: 0,
    hoistedCount: 0,
  }
  // Gradients are read from the untouched document (a baked declaration would make a
  // mappable gradient look like one the model cannot represent), then the stylesheet
  // is baked in — once, before anything walks, serialises or measures the tree.
  readGradients(root, context)
  bakeStyleSheet(context)

  const rootAttributes = collectRootAttributes(root)
  const rootStyle = readStyle(
    root,
    elementDeclarations(root, context),
    DEFAULT_STYLE,
    warnings,
  ).style
  const rootIds: string[] = []
  let background = NO_BACKGROUND
  let backgroundRead = false
  for (const child of Array.from(root.children)) {
    // the editor's own background rect, before any layer (docs/spec/svg-editor.md,
    // Artboard settings), is the artboard background, not a layer
    if (
      !backgroundRead &&
      rootIds.length === 0 &&
      isSvgElement(child, 'rect') &&
      child.hasAttribute(BACKGROUND_ATTRIBUTE)
    ) {
      backgroundRead = true
      background = child.getAttribute('fill') || NO_BACKGROUND
      continue
    }
    if (isSvgElement(child, 'defs')) {
      collectDefsChildren(child, context)
    } else if (isPreservedHeadElement(child)) {
      preserveHeadElement(preservation, child)
    } else {
      rootIds.push(...importElements(child, rootStyle, context))
    }
  }

  finalizeDefinitions(context)

  const rootMatrix = multiplyMatrices(
    translation(-size.minX, -size.minY),
    parseTransform(root.getAttribute('transform'), warnings, '<svg>'),
  )
  if (
    rootMatrix.a !== 1 ||
    rootMatrix.b !== 0 ||
    rootMatrix.c !== 0 ||
    rootMatrix.d !== 1 ||
    rootMatrix.e !== 0 ||
    rootMatrix.f !== 0
  ) {
    for (const id of rootIds) {
      const node = context.nodes[id]
      if (!node) continue
      context.nodes[id] = {
        ...node,
        transform: transformFromMatrix(
          multiplyMatrices(rootMatrix, matrixForTransform(node.transform)),
          warnings,
          `<${node.type}>`,
        ),
      }
    }
  }

  if (stylesheet.unsupported.length > 0) {
    const css = stylesheet.unsupported.join('\n')
    preservation.head.push(`<style>${css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</style>`)
    const selectors = selectorList(stylesheet.unsupported)
    pushWarning(
      warnings,
      `Unsupported CSS rules were kept as a stylesheet: ${selectors}.`,
      'io.svg.cssUnsupported',
      { selectors },
    )
  }
  if (context.foreignCount > 0) {
    pushWarning(
      warnings,
      `${context.foreignCount} element(s) the editor cannot model were preserved as foreign layers.`,
      'io.svg.foreignPreserved',
      { count: context.foreignCount },
    )
  }
  if (context.hoistedCount > 0) {
    pushWarning(
      warnings,
      `${context.hoistedCount} definition(s) were moved into <defs>.`,
      'io.svg.definitionHoisted',
      { count: context.hoistedCount },
    )
  }
  if (preservation.scriptStripped) {
    pushWarning(
      warnings,
      'Scripts and event handlers were removed from the imported markup.',
      'io.svg.scriptStripped',
    )
  }
  if (preservation.scriptPreserved) {
    pushWarning(
      warnings,
      'A root-level <script> element was kept in the document header; it is not run in the editor.',
      'io.svg.scriptPreserved',
    )
  }

  return {
    project: {
      version: 1,
      id: crypto.randomUUID(),
      name:
        root.getAttribute('data-name')?.trim() || root.getAttribute('id')?.trim() || 'Imported SVG',
      width: size.width,
      height: size.height,
      background,
      fps: 30,
      duration: 3000,
      nodes: context.nodes,
      rootIds,
      tracks: [],
      preserved: {
        rootAttributes,
        head: preservation.head,
        defs: preservation.defs.join(''),
      },
    },
    warnings: warnings.legacy,
    warningMessages: warnings.messages,
  }
}
