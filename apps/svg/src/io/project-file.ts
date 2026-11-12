// SPDX-License-Identifier: Apache-2.0
import type {
  AnimTrack,
  Easing,
  GradientStop,
  Keyframe,
  Paint,
  PreservedSvg,
  Project,
  SceneNode,
  Stroke,
  SvgRect,
  Transform,
  Vec2,
} from '../model/types'
import type { TranslationMessage } from '../i18n'
import { isUnsafeAttribute, sanitizeMarkup } from './svg-preserve'

type JsonObject = Record<string, unknown>
interface WarningList {
  legacy: string[]
  messages: TranslationMessage[]
}

function createWarningList(): WarningList {
  return { legacy: [], messages: [] }
}

const BASE_NODE_FIELDS = [
  'id',
  'name',
  'visible',
  'locked',
  'opacity',
  'transform',
  'fill',
  'stroke',
  'type',
  'attrs',
  'preservedChildren',
] as const
const ANIMATABLE_PROPERTIES = new Set([
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
  'fillColor',
  'strokeColor',
  'strokeWidth',
  'pathD',
  'dashOffset',
])
const EASING_PRESETS = new Set([
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInBack',
  'easeOutBack',
  'easeInOutBack',
  'easeOutBounce',
  'easeOutElastic',
])

function warnStripped(warnings: WarningList): void {
  warnings.legacy.push('Scripts and event handlers were removed from the imported markup.')
  warnings.messages.push({ key: 'io.svg.scriptStripped' })
}

/** Markup from a project file reaches the canvas verbatim, so it is sanitised too. */
function sanitized(markup: string, warnings: WarningList): string {
  const result = sanitizeMarkup(markup)
  if (result.stripped) warnStripped(warnings)
  return result.markup
}

/** `attrs` is spread onto the canvas element, so it is sanitised like markup. */
function sanitizedAttrs(
  attrs: Record<string, string>,
  warnings: WarningList,
): Record<string, string> {
  const safe: Record<string, string> = {}
  let stripped = false
  for (const [name, value] of Object.entries(attrs)) {
    if (isUnsafeAttribute(name, value)) stripped = true
    else safe[name] = value
  }
  if (stripped) warnStripped(warnings)
  return safe
}

function fail(detail: string): never {
  throw new Error(`Unable to open project: ${detail}.`)
}

function objectAt(value: unknown, path: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${path} must be an object`)
  }
  return value as JsonObject
}

function arrayAt(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(`${path} must be an array`)
  return value
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== 'string') fail(`${path} must be a string`)
  return value
}

function numberAt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${path} must be a finite number`)
  return value
}

function booleanAt(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(`${path} must be true or false`)
  return value
}

function stringArrayAt(value: unknown, path: string): string[] {
  return arrayAt(value, path).map((item, index) => stringAt(item, `${path}[${index}]`))
}

function stringMapAt(value: unknown, path: string): Record<string, string> {
  const object = objectAt(value, path)
  const result: Record<string, string> = {}
  for (const [key, entry] of Object.entries(object)) {
    result[key] = stringAt(entry, `${path}.${key}`)
  }
  return result
}

function warnUnknown(
  object: JsonObject,
  fields: readonly string[],
  path: string,
  warnings: WarningList,
): void {
  const known = new Set(fields)
  for (const field of Object.keys(object)) {
    if (!known.has(field)) {
      const unknownPath = `${path}.${field}`
      warnings.legacy.push(`Ignored unknown field “${unknownPath}”.`)
      warnings.messages.push({ key: 'io.project.unknownField', vars: { path: unknownPath } })
    }
  }
}

function readVec2(value: unknown, path: string, warnings: WarningList): Vec2 {
  const object = objectAt(value, path)
  warnUnknown(object, ['x', 'y'], path, warnings)
  return { x: numberAt(object.x, `${path}.x`), y: numberAt(object.y, `${path}.y`) }
}

function readTransform(value: unknown, path: string, warnings: WarningList): Transform {
  const object = objectAt(value, path)
  warnUnknown(
    object,
    ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'anchorX', 'anchorY', 'skewX'],
    path,
    warnings,
  )
  return {
    x: numberAt(object.x, `${path}.x`),
    y: numberAt(object.y, `${path}.y`),
    rotation: numberAt(object.rotation, `${path}.rotation`),
    scaleX: numberAt(object.scaleX, `${path}.scaleX`),
    scaleY: numberAt(object.scaleY, `${path}.scaleY`),
    anchorX: numberAt(object.anchorX, `${path}.anchorX`),
    anchorY: numberAt(object.anchorY, `${path}.anchorY`),
    ...(object.skewX === undefined ? {} : { skewX: numberAt(object.skewX, `${path}.skewX`) }),
  }
}

function readRect(value: unknown, path: string, warnings: WarningList): SvgRect {
  const object = objectAt(value, path)
  warnUnknown(object, ['x', 'y', 'width', 'height'], path, warnings)
  return {
    x: numberAt(object.x, `${path}.x`),
    y: numberAt(object.y, `${path}.y`),
    width: numberAt(object.width, `${path}.width`),
    height: numberAt(object.height, `${path}.height`),
  }
}

function readPreserved(value: unknown, path: string, warnings: WarningList): PreservedSvg {
  const object = objectAt(value, path)
  warnUnknown(object, ['rootAttributes', 'head', 'defs'], path, warnings)
  return {
    rootAttributes: stringMapAt(object.rootAttributes, `${path}.rootAttributes`),
    // `head` is never rendered, so it keeps <script> as written.
    head: stringArrayAt(object.head, `${path}.head`),
    defs: sanitized(stringAt(object.defs, `${path}.defs`), warnings),
  }
}

function readGradientStop(value: unknown, path: string, warnings: WarningList): GradientStop {
  const object = objectAt(value, path)
  warnUnknown(object, ['offset', 'color', 'opacity'], path, warnings)
  return {
    offset: numberAt(object.offset, `${path}.offset`),
    color: stringAt(object.color, `${path}.color`),
    opacity: numberAt(object.opacity, `${path}.opacity`),
  }
}

function readPaint(value: unknown, path: string, warnings: WarningList): Paint {
  const object = objectAt(value, path)
  const kind = stringAt(object.kind, `${path}.kind`)
  if (kind === 'none') {
    warnUnknown(object, ['kind'], path, warnings)
    return { kind: 'none' }
  }
  if (kind === 'solid') {
    warnUnknown(object, ['kind', 'color'], path, warnings)
    return { kind: 'solid', color: stringAt(object.color, `${path}.color`) }
  }
  if (kind === 'linear-gradient') {
    warnUnknown(object, ['kind', 'from', 'to', 'stops'], path, warnings)
    return {
      kind: 'linear-gradient',
      from: readVec2(object.from, `${path}.from`, warnings),
      to: readVec2(object.to, `${path}.to`, warnings),
      stops: arrayAt(object.stops, `${path}.stops`).map((stop, index) =>
        readGradientStop(stop, `${path}.stops[${index}]`, warnings),
      ),
    }
  }
  fail(`${path}.kind is not supported`)
}

function readStroke(value: unknown, path: string, warnings: WarningList): Stroke | null {
  if (value === null) return null
  const object = objectAt(value, path)
  warnUnknown(object, ['paint', 'width', 'cap', 'join', 'dash', 'dashOffset'], path, warnings)
  const cap = stringAt(object.cap, `${path}.cap`)
  const join = stringAt(object.join, `${path}.join`)
  if (cap !== 'butt' && cap !== 'round' && cap !== 'square') fail(`${path}.cap is not supported`)
  if (join !== 'miter' && join !== 'round' && join !== 'bevel')
    fail(`${path}.join is not supported`)
  return {
    paint: readPaint(object.paint, `${path}.paint`, warnings),
    width: numberAt(object.width, `${path}.width`),
    cap,
    join,
    dash: arrayAt(object.dash, `${path}.dash`).map((item, index) =>
      numberAt(item, `${path}.dash[${index}]`),
    ),
    dashOffset: numberAt(object.dashOffset, `${path}.dashOffset`),
  }
}

function readBaseNode(object: JsonObject, path: string, warnings: WarningList) {
  return {
    id: stringAt(object.id, `${path}.id`),
    name: stringAt(object.name, `${path}.name`),
    visible: booleanAt(object.visible, `${path}.visible`),
    locked: booleanAt(object.locked, `${path}.locked`),
    opacity: numberAt(object.opacity, `${path}.opacity`),
    transform: readTransform(object.transform, `${path}.transform`, warnings),
    fill: readPaint(object.fill, `${path}.fill`, warnings),
    stroke: readStroke(object.stroke, `${path}.stroke`, warnings),
    ...(object.attrs === undefined
      ? {}
      : { attrs: sanitizedAttrs(stringMapAt(object.attrs, `${path}.attrs`), warnings) }),
    ...(object.preservedChildren === undefined
      ? {}
      : { preservedChildren: stringAt(object.preservedChildren, `${path}.preservedChildren`) }),
  }
}

function readPoints(value: unknown, path: string, warnings: WarningList): Vec2[] {
  return arrayAt(value, path).map((point, index) => readVec2(point, `${path}[${index}]`, warnings))
}

function readNode(value: unknown, path: string, warnings: WarningList): SceneNode {
  const object = objectAt(value, path)
  const type = stringAt(object.type, `${path}.type`)
  const base = readBaseNode(object, path, warnings)

  if (type === 'group') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'children'], path, warnings)
    return { ...base, type, children: stringArrayAt(object.children, `${path}.children`) }
  }
  if (type === 'rect') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'width', 'height', 'rx'], path, warnings)
    return {
      ...base,
      type,
      width: numberAt(object.width, `${path}.width`),
      height: numberAt(object.height, `${path}.height`),
      rx: numberAt(object.rx, `${path}.rx`),
    }
  }
  if (type === 'ellipse') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'rx', 'ry'], path, warnings)
    return {
      ...base,
      type,
      rx: numberAt(object.rx, `${path}.rx`),
      ry: numberAt(object.ry, `${path}.ry`),
    }
  }
  if (type === 'line') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'x2', 'y2'], path, warnings)
    return {
      ...base,
      type,
      x2: numberAt(object.x2, `${path}.x2`),
      y2: numberAt(object.y2, `${path}.y2`),
    }
  }
  if (type === 'polygon') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'points', 'closed'], path, warnings)
    return {
      ...base,
      type,
      points: readPoints(object.points, `${path}.points`, warnings),
      closed: booleanAt(object.closed, `${path}.closed`),
    }
  }
  if (type === 'path') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'd'], path, warnings)
    return { ...base, type, d: stringAt(object.d, `${path}.d`) }
  }
  if (type === 'text') {
    warnUnknown(
      object,
      [...BASE_NODE_FIELDS, 'text', 'fontFamily', 'fontSize', 'fontWeight', 'textAnchor'],
      path,
      warnings,
    )
    const textAnchor = stringAt(object.textAnchor, `${path}.textAnchor`)
    if (textAnchor !== 'start' && textAnchor !== 'middle' && textAnchor !== 'end') {
      fail(`${path}.textAnchor is not supported`)
    }
    return {
      ...base,
      type,
      text: stringAt(object.text, `${path}.text`),
      fontFamily: stringAt(object.fontFamily, `${path}.fontFamily`),
      fontSize: numberAt(object.fontSize, `${path}.fontSize`),
      fontWeight: numberAt(object.fontWeight, `${path}.fontWeight`),
      textAnchor,
    }
  }
  if (type === 'image') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'href', 'width', 'height'], path, warnings)
    return {
      ...base,
      type,
      href: stringAt(object.href, `${path}.href`),
      width: numberAt(object.width, `${path}.width`),
      height: numberAt(object.height, `${path}.height`),
    }
  }
  if (type === 'foreign') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'tag', 'markup', 'bbox'], path, warnings)
    return {
      ...base,
      type,
      tag: stringAt(object.tag, `${path}.tag`),
      markup: sanitized(stringAt(object.markup, `${path}.markup`), warnings),
      bbox: object.bbox === null ? null : readRect(object.bbox, `${path}.bbox`, warnings),
    }
  }
  fail(`${path}.type is not supported`)
}

function readEasing(value: unknown, path: string, warnings: WarningList): Easing {
  const object = objectAt(value, path)
  const kind = stringAt(object.kind, `${path}.kind`)
  if (kind === 'linear' || kind === 'hold') {
    warnUnknown(object, ['kind'], path, warnings)
    return { kind }
  }
  if (kind === 'preset') {
    warnUnknown(object, ['kind', 'name'], path, warnings)
    const name = stringAt(object.name, `${path}.name`)
    if (!EASING_PRESETS.has(name)) fail(`${path}.name is not supported`)
    return { kind, name: name as Extract<Easing, { kind: 'preset' }>['name'] }
  }
  if (kind === 'bezier') {
    warnUnknown(object, ['kind', 'p1', 'p2'], path, warnings)
    return {
      kind,
      p1: readVec2(object.p1, `${path}.p1`, warnings),
      p2: readVec2(object.p2, `${path}.p2`, warnings),
    }
  }
  fail(`${path}.kind is not supported`)
}

function readKeyframe(value: unknown, path: string, warnings: WarningList): Keyframe {
  const object = objectAt(value, path)
  warnUnknown(object, ['id', 'time', 'value', 'easing'], path, warnings)
  const keyframeValue = object.value
  if (typeof keyframeValue !== 'number' && typeof keyframeValue !== 'string') {
    fail(`${path}.value must be a number or string`)
  }
  if (typeof keyframeValue === 'number' && !Number.isFinite(keyframeValue)) {
    fail(`${path}.value must be finite`)
  }
  return {
    id: stringAt(object.id, `${path}.id`),
    time: numberAt(object.time, `${path}.time`),
    value: keyframeValue,
    easing: readEasing(object.easing, `${path}.easing`, warnings),
  }
}

function readTrack(value: unknown, path: string, warnings: WarningList): AnimTrack {
  const object = objectAt(value, path)
  warnUnknown(object, ['id', 'nodeId', 'property', 'keyframes'], path, warnings)
  const property = stringAt(object.property, `${path}.property`)
  if (!ANIMATABLE_PROPERTIES.has(property)) fail(`${path}.property is not supported`)
  return {
    id: stringAt(object.id, `${path}.id`),
    nodeId: stringAt(object.nodeId, `${path}.nodeId`),
    property: property as AnimTrack['property'],
    keyframes: arrayAt(object.keyframes, `${path}.keyframes`).map((keyframe, index) =>
      readKeyframe(keyframe, `${path}.keyframes[${index}]`, warnings),
    ),
  }
}

function validateReferences(project: Project): void {
  const hasNode = (id: string) => Object.prototype.hasOwnProperty.call(project.nodes, id)
  for (const id of project.rootIds) {
    if (!hasNode(id)) fail(`rootIds references missing node “${id}”`)
  }
  for (const [key, node] of Object.entries(project.nodes)) {
    if (node.id !== key) fail(`nodes.${key}.id must match its record key`)
    if (node.type === 'group') {
      for (const childId of node.children) {
        if (!hasNode(childId)) fail(`nodes.${key}.children references missing node “${childId}”`)
      }
    }
  }
  for (const track of project.tracks) {
    if (!hasNode(track.nodeId))
      fail(`track “${track.id}” references missing node “${track.nodeId}”`)
  }
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project)
}

export function deserializeProject(json: string): {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
} {
  let value: unknown
  try {
    value = JSON.parse(json) as unknown
  } catch {
    fail('the file is not valid JSON')
  }

  const warnings = createWarningList()
  const object = objectAt(value, 'project')
  warnUnknown(
    object,
    [
      'version',
      'id',
      'name',
      'width',
      'height',
      'background',
      'fps',
      'duration',
      'nodes',
      'rootIds',
      'tracks',
      'preserved',
    ],
    'project',
    warnings,
  )
  if (object.version !== 1) fail('the project version is missing or unsupported')

  const nodesValue = objectAt(object.nodes, 'project.nodes')
  const nodes = Object.create(null) as Record<string, SceneNode>
  for (const [id, node] of Object.entries(nodesValue)) {
    nodes[id] = readNode(node, `project.nodes.${id}`, warnings)
  }

  const project: Project = {
    version: 1,
    id: stringAt(object.id, 'project.id'),
    name: stringAt(object.name, 'project.name'),
    width: numberAt(object.width, 'project.width'),
    height: numberAt(object.height, 'project.height'),
    background: stringAt(object.background, 'project.background'),
    fps: numberAt(object.fps, 'project.fps'),
    duration: numberAt(object.duration, 'project.duration'),
    nodes,
    rootIds: stringArrayAt(object.rootIds, 'project.rootIds'),
    tracks: arrayAt(object.tracks, 'project.tracks').map((track, index) =>
      readTrack(track, `project.tracks[${index}]`, warnings),
    ),
    ...(object.preserved === undefined
      ? {}
      : { preserved: readPreserved(object.preserved, 'project.preserved', warnings) }),
  }
  if (project.width <= 0 || project.height <= 0) fail('width and height must be greater than zero')
  if (project.fps <= 0 || project.duration < 0)
    fail('fps must be positive and duration cannot be negative')
  validateReferences(project)
  return { project, warnings: warnings.legacy, warningMessages: warnings.messages }
}
