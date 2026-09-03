import { nanoid } from 'nanoid'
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
import { matrixForTransform, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type {
  Paint,
  Project,
  SceneNode,
  Stroke,
  Transform,
  Vec2,
} from '../model/types'

const SUPPORTED_ELEMENTS = new Set([
  'g', 'rect', 'ellipse', 'circle', 'line', 'polyline', 'polygon', 'path', 'text', 'image',
])

const PRESENTATION_ATTRIBUTES = new Set([
  'fill', 'stroke', 'stroke-width', 'opacity', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-dashoffset', 'font-family', 'font-size', 'font-weight',
  'text-anchor',
])

const COMMON_ATTRIBUTES = new Set([
  'id', 'data-name', 'transform', 'style', ...PRESENTATION_ATTRIBUTES,
])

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

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
const NUMBER_PATTERN = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g
interface WarningList {
  legacy: string[]
  messages: TranslationMessage[]
}

function createWarningList(): WarningList {
  return { legacy: [], messages: [] }
}

function pushWarning(warnings: WarningList, message: string, key: string, vars?: TranslationVars): void {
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
  viewport: { width: number; height: number }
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
  const radians = angle * Math.PI / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const aroundOrigin = { a: cosine, b: sine, c: -sine, d: cosine, e: 0, f: 0 }
  return multiplyMatrices(
    multiplyMatrices(translation(x, y), aroundOrigin),
    translation(-x, -y),
  )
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
      pushWarning(warnings, `Ignored malformed transform on ${label}.`, 'io.svg.malformedTransform', { label })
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
      const tangent = Math.tan(args[0] * Math.PI / 180)
      operation = name === 'skewx'
        ? { a: 1, b: 0, c: tangent, d: 1, e: 0, f: 0 }
        : { a: 1, b: tangent, c: 0, d: 1, e: 0, f: 0 }
      pushWarning(warnings, `Skew transform on ${label} was approximated as translate/rotate/scale.`, 'io.svg.skewTransform', { label })
    } else {
      pushWarning(warnings, `Ignored unsupported or malformed ${match[1]} transform on ${label}.`, 'io.svg.unsupportedTransform', { name: match[1], label })
    }

    if (operation) matrix = multiplyMatrices(matrix, operation)
  }

  if (value.slice(cursor).replace(/[\s,]+/g, '')) {
    pushWarning(warnings, `Ignored malformed transform on ${label}.`, 'io.svg.malformedTransform', { label })
  }
  return matrix
}

function exportedTransform(value: string | null): Transform | null {
  if (!value) return null
  const matches = [...value.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)]
  if (matches.length !== 5 || matches.map((match) => match[1].toLowerCase()).join(' ') !== 'translate rotate translate scale translate') {
    return null
  }
  if (matches.map((match) => match[0]).join(' ').replace(/\s+/g, ' ').trim() !== value.replace(/\s+/g, ' ').trim()) {
    return null
  }
  const values = matches.map((match) => (match[2].match(NUMBER_PATTERN) ?? []).map(Number))
  const [position, rotate, anchor, scale, negativeAnchor] = values
  if (
    (position.length !== 1 && position.length !== 2)
    || rotate.length !== 3
    || anchor.length !== 2
    || (scale.length !== 1 && scale.length !== 2)
    || negativeAnchor.length !== 2
  ) return null
  const anchorX = rotate[1]
  const anchorY = rotate[2]
  if (
    Math.abs(anchor[0] - anchorX) > 1e-8
    || Math.abs(anchor[1] - anchorY) > 1e-8
    || Math.abs(negativeAnchor[0] + anchorX) > 1e-8
    || Math.abs(negativeAnchor[1] + anchorY) > 1e-8
  ) return null
  return {
    x: position[0],
    y: position[1] ?? 0,
    rotation: rotate[0],
    scaleX: scale[0],
    scaleY: scale[1] ?? scale[0],
    anchorX,
    anchorY,
  }
}

function decomposeMatrix(matrix: Matrix, warnings?: WarningList, label?: string): Transform {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  const scaleY = scaleX > 1e-10 ? determinant / scaleX : Math.hypot(matrix.c, matrix.d)
  const rotationDegrees = scaleX > 1e-10 ? Math.atan2(matrix.b, matrix.a) * 180 / Math.PI : 0
  const dot = matrix.a * matrix.c + matrix.b * matrix.d
  const denominator = Math.max(1, Math.abs(scaleX * scaleY))
  if (warnings && Math.abs(dot) / denominator > 1e-7) {
    const target = label ?? 'element'
    pushWarning(warnings, `Skew in the transform matrix on ${target} was approximated as translate/rotate/scale.`, 'io.svg.matrixSkew', { label: target })
  }
  return {
    x: cleanNumber(matrix.e),
    y: cleanNumber(matrix.f),
    rotation: cleanNumber(rotationDegrees),
    scaleX: cleanNumber(scaleX),
    scaleY: cleanNumber(scaleY),
    anchorX: 0,
    anchorY: 0,
  }
}

function numeric(value: string | null, fallback: number, warnings: WarningList, label: string): number {
  if (value === null || value.trim() === '') return fallback
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) {
    pushWarning(warnings, `Invalid numeric value for ${label}; used ${fallback}.`, 'io.svg.invalidNumber', { label, fallback })
    return fallback
  }
  return parsed
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function colorByte(value: number): string {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
}

function normalizeColor(value: string, warnings: WarningList, label: string): string {
  const color = value.trim().toLowerCase()
  const named = NAMED_COLORS[color]
  if (named) return named

  const hex = color.match(/^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i)
  if (hex) {
    let digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      digits = digits.split('').map((digit) => digit + digit).join('')
    }
    if (digits.length === 6) return `#${digits}`
    const alpha = Number.parseInt(digits.slice(6, 8), 16) / 255
    return alpha >= 0.999
      ? `#${digits.slice(0, 6)}`
      : `rgba(${Number.parseInt(digits.slice(0, 2), 16)},${Number.parseInt(digits.slice(2, 4), 16)},${Number.parseInt(digits.slice(4, 6), 16)},${cleanNumber(alpha)})`
  }

  const rgb = color.match(/^rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/)
  if (rgb) {
    const component = (part: string) => part.endsWith('%')
      ? clamp(Number.parseFloat(part), 0, 100) * 2.55
      : clamp(Number.parseFloat(part), 0, 255)
    const alpha = rgb[4] === undefined
      ? 1
      : rgb[4].endsWith('%') ? clamp(Number.parseFloat(rgb[4]) / 100) : clamp(Number(rgb[4]))
    const red = component(rgb[1])
    const green = component(rgb[2])
    const blue = component(rgb[3])
    return alpha >= 0.999
      ? `#${colorByte(red)}${colorByte(green)}${colorByte(blue)}`
      : `rgba(${Math.round(red)},${Math.round(green)},${Math.round(blue)},${cleanNumber(alpha)})`
  }

  pushWarning(warnings, `Unsupported color “${value}” on ${label}; used black.`, 'io.svg.unsupportedColor', { value, label })
  return '#000000'
}

function styleDeclarations(element: Element, warnings: WarningList): Map<string, string> {
  const result = new Map<string, string>()
  const raw = element.getAttribute('style')
  if (!raw) return result
  for (const declaration of raw.split(';')) {
    if (!declaration.trim()) continue
    const separator = declaration.indexOf(':')
    if (separator < 0) {
      pushWarning(warnings, `Ignored malformed inline style on <${element.localName}>.`, 'io.svg.malformedStyle', { element: element.localName })
      continue
    }
    const property = declaration.slice(0, separator).trim().toLowerCase()
    const value = declaration.slice(separator + 1).trim()
    if (!PRESENTATION_ATTRIBUTES.has(property)) {
      pushWarning(warnings, `Ignored unsupported style property “${property}” on <${element.localName}>.`, 'io.svg.unsupportedStyle', { property, element: element.localName })
      continue
    }
    result.set(property, value)
  }
  return result
}

function propertyValue(element: Element, styles: Map<string, string>, name: string): string | null {
  return styles.get(name) ?? element.getAttribute(name)
}

function inheritedValue(value: string | null, fallback: string): string {
  return value === null || value.trim().toLowerCase() === 'inherit' ? fallback : value.trim()
}

function parseDash(value: string | null, fallback: number[], warnings: WarningList, label: string): number[] {
  if (value === null || value.trim().toLowerCase() === 'inherit') return fallback
  if (value.trim().toLowerCase() === 'none') return []
  const values = (value.match(NUMBER_PATTERN) ?? []).map(Number)
  if (values.length === 0 || values.some((item) => item < 0)) {
    pushWarning(warnings, `Invalid stroke-dasharray on ${label}; used the inherited value.`, 'io.svg.invalidDash', { label })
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

function readStyle(element: Element, inherited: StyleState, warnings: WarningList): { style: StyleState; opacity: number } {
  const inline = styleDeclarations(element, warnings)
  const label = `<${element.localName}>`
  const capValue = inheritedValue(propertyValue(element, inline, 'stroke-linecap'), inherited.cap)
  const joinValue = inheritedValue(propertyValue(element, inline, 'stroke-linejoin'), inherited.join)
  const anchorValue = inheritedValue(propertyValue(element, inline, 'text-anchor'), inherited.textAnchor)
  const opacityValue = propertyValue(element, inline, 'opacity')
  const opacity = opacityValue === null ? 1 : clamp(numeric(opacityValue, 1, warnings, `${label} opacity`))

  if (!['butt', 'round', 'square'].includes(capValue)) {
    pushWarning(warnings, `Invalid stroke-linecap on ${label}; used “${inherited.cap}”.`, 'io.svg.invalidLineCap', { label, fallback: inherited.cap })
  }
  if (!['miter', 'round', 'bevel'].includes(joinValue)) {
    pushWarning(warnings, `Invalid stroke-linejoin on ${label}; used “${inherited.join}”.`, 'io.svg.invalidLineJoin', { label, fallback: inherited.join })
  }
  if (!['start', 'middle', 'end'].includes(anchorValue)) {
    pushWarning(warnings, `Invalid text-anchor on ${label}; used “${inherited.textAnchor}”.`, 'io.svg.invalidTextAnchor', { label, fallback: inherited.textAnchor })
  }

  return {
    style: {
      fill: inheritedValue(propertyValue(element, inline, 'fill'), inherited.fill),
      stroke: inheritedValue(propertyValue(element, inline, 'stroke'), inherited.stroke),
      strokeWidth: numeric(
        propertyValue(element, inline, 'stroke-width'),
        inherited.strokeWidth,
        warnings,
        `${label} stroke-width`,
      ),
      cap: ['butt', 'round', 'square'].includes(capValue) ? capValue as Stroke['cap'] : inherited.cap,
      join: ['miter', 'round', 'bevel'].includes(joinValue) ? joinValue as Stroke['join'] : inherited.join,
      dash: parseDash(propertyValue(element, inline, 'stroke-dasharray'), inherited.dash, warnings, label),
      dashOffset: numeric(
        propertyValue(element, inline, 'stroke-dashoffset'),
        inherited.dashOffset,
        warnings,
        `${label} stroke-dashoffset`,
      ),
      fontFamily: inheritedValue(propertyValue(element, inline, 'font-family'), inherited.fontFamily),
      fontSize: numeric(propertyValue(element, inline, 'font-size'), inherited.fontSize, warnings, `${label} font-size`),
      fontWeight: parseFontWeight(propertyValue(element, inline, 'font-weight'), inherited.fontWeight),
      textAnchor: ['start', 'middle', 'end'].includes(anchorValue)
        ? anchorValue as StyleState['textAnchor']
        : inherited.textAnchor,
    },
    opacity,
  }
}

function checkAttributes(
  element: Element,
  allowed: Set<string>,
  warnings: WarningList,
  includeCommon = true,
): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase()
    if (!(includeCommon && COMMON_ATTRIBUTES.has(name)) && !allowed.has(name)) {
      pushWarning(warnings, `Ignored unsupported attribute “${attribute.name}” on <${element.localName}>.`, 'io.svg.unsupportedAttribute', { attribute: attribute.name, element: element.localName })
    }
  }
}

function parseOffset(value: string | null): number {
  if (!value) return 0
  const amount = Number.parseFloat(value)
  if (!Number.isFinite(amount)) return 0
  return clamp(value.trim().endsWith('%') ? amount / 100 : amount)
}

function readGradient(element: Element, context: ImportContext): void {
  const allowed = new Set(['id', 'x1', 'y1', 'x2', 'y2', 'gradientunits'])
  checkAttributes(element, allowed, context.warnings, false)
  const id = element.getAttribute('id')?.trim()
  if (!id) {
    pushWarning(context.warnings, 'Ignored <linearGradient> without an id.', 'io.svg.gradientMissingId')
    return
  }
  const unitsValue = element.getAttribute('gradientUnits')
  const units = unitsValue === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox'
  if (unitsValue && unitsValue !== 'userSpaceOnUse' && unitsValue !== 'objectBoundingBox') {
    pushWarning(context.warnings, `Unsupported gradientUnits “${unitsValue}” on #${id}; used objectBoundingBox.`, 'io.svg.unsupportedGradientUnits', { units: unitsValue, id })
  }
  const stops: GradientDefinition['stops'] = []
  for (const child of Array.from(element.children)) {
    if (child.localName.toLowerCase() !== 'stop') {
      pushWarning(context.warnings, `Ignored unsupported <${child.localName}> inside <linearGradient>.`, 'io.svg.unsupportedGradientChild', { element: child.localName })
      continue
    }
    checkAttributes(child, new Set(['offset', 'stop-color', 'stop-opacity', 'style']), context.warnings, false)
    const inline = new Map<string, string>()
    const rawStyle = child.getAttribute('style')
    if (rawStyle) {
      for (const declaration of rawStyle.split(';')) {
        const separator = declaration.indexOf(':')
        if (separator < 0) continue
        const property = declaration.slice(0, separator).trim().toLowerCase()
        const value = declaration.slice(separator + 1).trim()
        if (property === 'stop-color' || property === 'stop-opacity') inline.set(property, value)
        else if (property) pushWarning(context.warnings, `Ignored unsupported style property “${property}” on <stop>.`, 'io.svg.unsupportedStyle', { property, element: 'stop' })
      }
    }
    const colorValue = inline.get('stop-color') ?? child.getAttribute('stop-color') ?? '#000000'
    const opacityValue = inline.get('stop-opacity') ?? child.getAttribute('stop-opacity')
    stops.push({
      offset: parseOffset(child.getAttribute('offset')),
      color: normalizeColor(colorValue, context.warnings, `gradient #${id}`),
      opacity: opacityValue === null || opacityValue === undefined
        ? 1
        : clamp(numeric(opacityValue, 1, context.warnings, `gradient #${id} stop-opacity`)),
    })
  }
  context.gradients.set(id, {
    units,
    x1: element.getAttribute('x1') ?? '0%',
    y1: element.getAttribute('y1') ?? '0%',
    x2: element.getAttribute('x2') ?? '100%',
    y2: element.getAttribute('y2') ?? '0%',
    stops: stops.length > 0 ? stops.sort((a, b) => a.offset - b.offset) : [
      { offset: 0, color: '#000000', opacity: 1 },
      { offset: 1, color: '#000000', opacity: 1 },
    ],
  })
}

function readGradients(root: Element, context: ImportContext): void {
  const definitionsContainers = Array.from(root.getElementsByTagName('*'))
    .filter((element) => element.localName.toLowerCase() === 'defs')
  for (const container of definitionsContainers) {
    checkAttributes(container, new Set(['id']), context.warnings, false)
    for (const definition of Array.from(container.children)) {
      if (definition.localName.toLowerCase() === 'lineargradient') readGradient(definition, context)
      else pushWarning(context.warnings, `Ignored unsupported <${definition.localName}> inside <defs>.`, 'io.svg.unsupportedDefinition', { element: definition.localName })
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
    return (axis === 'x' ? bounds.x : bounds.y) + fraction * (axis === 'x' ? bounds.width : bounds.height)
  }
  if (value.trim().endsWith('%')) return amount / 100 * (axis === 'x' ? viewport.width : viewport.height)
  return amount
}

function paintFromValue(value: string, bounds: Bounds, context: ImportContext, label: string): Paint {
  if (value.trim().toLowerCase() === 'none') return { kind: 'none' }
  const reference = value.trim().match(/^url\(\s*["']?#([^\s"')]+)["']?\s*\)$/i)
  if (reference) {
    const gradient = context.gradients.get(reference[1])
    if (!gradient) {
      pushWarning(context.warnings, `Missing linear gradient #${reference[1]} referenced by ${label}; used none.`, 'io.svg.missingGradient', { id: reference[1], label })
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
  return { kind: 'solid', color: normalizeColor(value, context.warnings, label) }
}

function paintAndStroke(style: StyleState, bounds: Bounds, context: ImportContext, label: string) {
  const fill = paintFromValue(style.fill, bounds, context, `${label} fill`)
  const strokePaint = paintFromValue(style.stroke, bounds, context, `${label} stroke`)
  const stroke: Stroke | null = strokePaint.kind === 'none' ? null : {
    paint: strokePaint,
    width: Math.max(0, style.strokeWidth),
    cap: style.cap,
    join: style.join,
    dash: style.dash,
    dashOffset: style.dashOffset,
  }
  return { fill, stroke }
}

function pointsFromAttribute(value: string | null, warnings: WarningList, label: string): Vec2[] {
  const values = (value?.match(NUMBER_PATTERN) ?? []).map(Number)
  if (values.length % 2 !== 0) pushWarning(warnings, `Ignored an unmatched coordinate in ${label} points.`, 'io.svg.unmatchedPoint', { label })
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
  return element.getAttribute('data-name')?.trim()
    || element.getAttribute('id')?.trim()
    || fallback
}

function nodeId(element: Element, context: ImportContext): string | undefined {
  const sourceId = element.getAttribute('id')?.trim()
  if (!sourceId) return undefined
  if (!context.usedIds.has(sourceId)) {
    context.usedIds.add(sourceId)
    return sourceId
  }
  pushWarning(context.warnings, `Duplicate SVG id “${sourceId}” was replaced.`, 'io.svg.duplicateId', { id: sourceId })
  return undefined
}

function register(node: SceneNode, context: ImportContext): string {
  context.usedIds.add(node.id)
  context.nodes[node.id] = node
  return node.id
}

function transformFor(element: Element, offset: Vec2, context: ImportContext): Transform {
  const label = `<${element.localName}${element.getAttribute('id') ? `#${element.getAttribute('id')}` : ''}>`
  const editorTransform = offset.x === 0 && offset.y === 0
    ? exportedTransform(element.getAttribute('transform'))
    : null
  if (editorTransform) return editorTransform
  const matrix = multiplyMatrices(
    parseTransform(element.getAttribute('transform'), context.warnings, label),
    translation(offset.x, offset.y),
  )
  return decomposeMatrix(matrix, context.warnings, label)
}

function importElement(element: Element, inherited: StyleState, context: ImportContext): string | null {
  const tag = element.localName.toLowerCase()
  if (tag === 'defs') return null
  if (!SUPPORTED_ELEMENTS.has(tag)) {
    pushWarning(context.warnings, `Ignored unsupported <${element.localName}> element.`, 'io.svg.unsupportedElement', { element: element.localName })
    return null
  }
  checkAttributes(element, ELEMENT_ATTRIBUTES[tag], context.warnings)
  const { style, opacity } = readStyle(element, inherited, context.warnings)
  const id = nodeId(element, context)

  if (tag === 'g') {
    const children = Array.from(element.children).flatMap((child) => {
      const childId = importElement(child, style, context)
      return childId ? [childId] : []
    })
    const paint = paintAndStroke(
      style,
      { x: 0, y: 0, width: context.viewport.width, height: context.viewport.height },
      context,
      '<g>',
    )
    return register(createGroup({
      id,
      name: elementName(element, 'Group'),
      children,
      opacity,
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paint,
    }), context)
  }

  let node: SceneNode
  const name = elementName(element, tag === 'circle' ? 'Ellipse' : tag[0].toUpperCase() + tag.slice(1))
  if (tag === 'rect') {
    const width = Math.max(0, numeric(element.getAttribute('width'), 0, context.warnings, '<rect> width'))
    const height = Math.max(0, numeric(element.getAttribute('height'), 0, context.warnings, '<rect> height'))
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<rect> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<rect> y')
    const bounds = { x: 0, y: 0, width, height }
    node = createRect({
      id, name, width, height,
      rx: Math.max(0, numeric(element.getAttribute('rx') ?? element.getAttribute('ry'), 0, context.warnings, '<rect> rx')),
      opacity, transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(style, bounds, context, '<rect>'),
    })
  } else if (tag === 'ellipse' || tag === 'circle') {
    const rx = Math.max(0, numeric(element.getAttribute(tag === 'circle' ? 'r' : 'rx'), 0, context.warnings, `<${tag}> radius`))
    const ry = tag === 'circle' ? rx : Math.max(0, numeric(element.getAttribute('ry'), 0, context.warnings, '<ellipse> ry'))
    const cx = numeric(element.getAttribute('cx'), 0, context.warnings, `<${tag}> cx`)
    const cy = numeric(element.getAttribute('cy'), 0, context.warnings, `<${tag}> cy`)
    const bounds = { x: -rx, y: -ry, width: rx * 2, height: ry * 2 }
    node = createEllipse({
      id, name, rx, ry, opacity,
      transform: transformFor(element, { x: cx, y: cy }, context),
      ...paintAndStroke(style, bounds, context, `<${tag}>`),
    })
  } else if (tag === 'line') {
    const x1 = numeric(element.getAttribute('x1'), 0, context.warnings, '<line> x1')
    const y1 = numeric(element.getAttribute('y1'), 0, context.warnings, '<line> y1')
    const x2 = numeric(element.getAttribute('x2'), 0, context.warnings, '<line> x2') - x1
    const y2 = numeric(element.getAttribute('y2'), 0, context.warnings, '<line> y2') - y1
    const bounds = boundsForPoints([{ x: 0, y: 0 }, { x: x2, y: y2 }])
    node = createLine({
      id, name, x2, y2, opacity,
      transform: transformFor(element, { x: x1, y: y1 }, context),
      ...paintAndStroke(style, bounds, context, '<line>'),
    })
  } else if (tag === 'polyline' || tag === 'polygon') {
    const points = pointsFromAttribute(element.getAttribute('points'), context.warnings, `<${tag}>`)
    node = createPolygon({
      id, name, points, closed: tag === 'polygon', opacity,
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
      id, name, d, opacity,
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paintAndStroke(style, boundsForPoints(approximatePoints), context, '<path>'),
    })
  } else if (tag === 'text') {
    for (const child of Array.from(element.children)) {
      pushWarning(context.warnings, `Ignored unsupported <${child.localName}> element inside <text>.`, 'io.svg.unsupportedTextChild', { element: child.localName })
    }
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<text> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<text> y')
    const text = element.textContent ?? ''
    const estimatedWidth = text.length * style.fontSize * 0.6
    const startX = style.textAnchor === 'middle' ? -estimatedWidth / 2 : style.textAnchor === 'end' ? -estimatedWidth : 0
    node = createText({
      id, name, text, fontFamily: style.fontFamily, fontSize: style.fontSize,
      fontWeight: style.fontWeight, textAnchor: style.textAnchor, opacity,
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(style, { x: startX, y: -style.fontSize, width: estimatedWidth, height: style.fontSize }, context, '<text>'),
    })
  } else {
    const width = Math.max(0, numeric(element.getAttribute('width'), 0, context.warnings, '<image> width'))
    const height = Math.max(0, numeric(element.getAttribute('height'), 0, context.warnings, '<image> height'))
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<image> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<image> y')
    node = createImage({
      id, name, width, height,
      href: element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? '',
      opacity, transform: transformFor(element, { x, y }, context),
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
  if (root.hasAttribute('viewBox')) pushWarning(warnings, 'Invalid SVG viewBox; used width and height instead.', 'io.svg.invalidViewBox')
  const width = numeric(root.getAttribute('width'), 800, warnings, '<svg> width')
  const height = numeric(root.getAttribute('height'), 600, warnings, '<svg> height')
  return {
    width: width > 0 ? width : 800,
    height: height > 0 ? height : 600,
    minX: 0,
    minY: 0,
  }
}

/** Parse a static SVG document into the editor's scene graph. */
export function importSvg(svgText: string): { project: Project; warnings: string[]; warningMessages: TranslationMessage[] } {
  const document = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const parseError = document.querySelector('parsererror')
  const root = document.documentElement
  if (parseError || root.localName.toLowerCase() !== 'svg') {
    throw new Error('Unable to import SVG: the file is not valid SVG markup.')
  }

  const warnings = createWarningList()
  checkAttributes(root, new Set([
    'xmlns', 'xmlns:xlink', 'version', 'width', 'height', 'viewbox', 'id', 'data-name',
    'transform', 'style', ...PRESENTATION_ATTRIBUTES,
  ]), warnings, false)
  const size = readSize(root, warnings)
  const context: ImportContext = {
    warnings,
    nodes: Object.create(null) as Record<string, SceneNode>,
    usedIds: new Set(),
    gradients: new Map(),
    viewport: { width: size.width, height: size.height },
  }
  readGradients(root, context)
  const rootStyle = readStyle(root, DEFAULT_STYLE, warnings).style
  const rootIds = Array.from(root.children).flatMap((element) => {
    const id = importElement(element, rootStyle, context)
    return id ? [id] : []
  })

  const rootMatrix = multiplyMatrices(
    translation(-size.minX, -size.minY),
    parseTransform(root.getAttribute('transform'), warnings, '<svg>'),
  )
  if (
    rootMatrix.a !== 1 || rootMatrix.b !== 0 || rootMatrix.c !== 0
    || rootMatrix.d !== 1 || rootMatrix.e !== 0 || rootMatrix.f !== 0
  ) {
    for (const id of rootIds) {
      const node = context.nodes[id]
      if (!node) continue
      context.nodes[id] = {
        ...node,
        transform: decomposeMatrix(multiplyMatrices(rootMatrix, matrixForTransform(node.transform)), warnings, `<${node.type}>`),
      }
    }
  }

  return {
    project: {
      version: 1,
      id: nanoid(),
      name: root.getAttribute('data-name')?.trim() || root.getAttribute('id')?.trim() || 'Imported SVG',
      width: size.width,
      height: size.height,
      background: 'rgba(0,0,0,0)',
      fps: 30,
      duration: 3000,
      nodes: context.nodes,
      rootIds,
      tracks: [],
    },
    warnings: warnings.legacy,
    warningMessages: warnings.messages,
  }
}
