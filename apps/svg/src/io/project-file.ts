// SPDX-License-Identifier: Apache-2.0
import { readVersion, type FormatVersion } from '@gladoffice/gladformat/version'
import { formatJsonLines, type JsonLinesLayout } from '@gladoffice/platform/json-lines'
import { isBoneProperty, withKnownBones } from '../bones/pose'
import { readEffects } from '../model/effects'
import { isMaskMode } from '../model/clip'
import { ARC_TYPES, arcFields } from '../model/arc'
import { MAX_SHAPE_SIZE } from '../model/factories'
import type {
  AnimTrack,
  ArcType,
  EllipseNode,
  AssetFrames,
  AssetInfo,
  Bone,
  BoneId,
  Easing,
  IkConstraint,
  GradientStop,
  Keyframe,
  Paint,
  PreservedSvg,
  Project,
  SceneNode,
  Stroke,
  Swatch,
  SvgRect,
  Transform,
  Vec2,
} from '../model/types'
import type { TranslationMessage } from '../i18n'
import { modelInfo, readModelInfo } from './svg-info'
import {
  isSafeImageHref,
  isUnsafeAttribute,
  sanitizeMarkup,
  strippedKey,
  type StrippedKey,
} from './svg-preserve'

type JsonObject = Record<string, unknown>
const SVG_FORMAT = 'glad-svg'
/**
 * the model's version this editor reads, and the newest it writes (docs/spec/svg-editor.md,
 * Model version): minor 1 has gallery shape layers, minor 2 a layer's `origin`, minor 3 a
 * bone's stretch (its `scaleX` track), minor 4 a path that bends over several bones
 */
export const SVG_VERSION = { format: SVG_FORMAT, schema: 1, minor: 4 } as const

/** The lowest minor that holds `project`, so a file without the newer parts stays readable. */
function minorFor(project: Project): number {
  const nodes = Object.values(project.nodes)
  if (nodes.some((node) => node.type === 'path' && node.bendBoneIds)) return 4
  if (project.tracks.some((track) => track.boneId !== undefined && track.property === 'scaleX'))
    return 3
  if (nodes.some((node) => node.origin)) return 2
  return nodes.some((node) => node.type === 'shape') ? 1 : 0
}

interface WarningList {
  legacy: string[]
  messages: TranslationMessage[]
  ignoreUnknown: boolean
}

function createWarningList(ignoreUnknown = false): WarningList {
  return { legacy: [], messages: [], ignoreUnknown }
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
  'origin',
  'boneId',
  'blur',
  'shadow',
  'blend',
  'markerStart',
  'markerEnd',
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
  'ikMix',
  'ikBend',
])
const IK_PROPERTIES = new Set(['ikMix', 'ikBend'])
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

function warnStripped(warnings: WarningList, keys: Iterable<StrippedKey>): void {
  for (const key of keys) {
    warnings.legacy.push('Parts of the markup that run or load something were removed.')
    warnings.messages.push({ key })
  }
}

/** Markup from a project file reaches the canvas verbatim, so it is sanitised too. */
function sanitized(markup: string, warnings: WarningList): string {
  const result = sanitizeMarkup(markup)
  warnStripped(warnings, result.stripped)
  return result.markup
}

/** A picture from another site is not loaded: its address is dropped. */
function safeImageHref(href: string, warnings: WarningList): string {
  if (isSafeImageHref(href)) return href
  warnStripped(warnings, [strippedKey('href', href)])
  return ''
}

/** `attrs` is spread onto the canvas element, so it is sanitised like markup. */
function sanitizedAttrs(
  attrs: Record<string, string>,
  warnings: WarningList,
): Record<string, string> {
  const safe: Record<string, string> = {}
  const stripped = new Set<StrippedKey>()
  for (const [name, value] of Object.entries(attrs)) {
    if (isUnsafeAttribute(name, value)) stripped.add(strippedKey(name, value))
    else safe[name] = value
  }
  warnStripped(warnings, stripped)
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

/** A gallery shape's width or height: above zero, at most MAX_SHAPE_SIZE. */
function shapeSizeAt(value: unknown, path: string): number {
  const number = numberAt(value, path)
  if (number <= 0 || number > MAX_SHAPE_SIZE)
    fail(`${path} must be above zero and at most ${MAX_SHAPE_SIZE}`)
  return number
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
  if (warnings.ignoreUnknown) return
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
  warnUnknown(object, ['offset', 'color', 'opacity', 'swatch'], path, warnings)
  return {
    offset: numberAt(object.offset, `${path}.offset`),
    color: stringAt(object.color, `${path}.color`),
    opacity: numberAt(object.opacity, `${path}.opacity`),
    ...(typeof object.swatch === 'string' ? { swatch: object.swatch } : {}),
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
  if (kind === 'radial-gradient') {
    warnUnknown(object, ['kind', 'center', 'radius', 'focal', 'stops'], path, warnings)
    const radius = numberAt(object.radius, `${path}.radius`)
    if (radius <= 0) fail(`${path}.radius must be more than 0`)
    return {
      kind: 'radial-gradient',
      center: readVec2(object.center, `${path}.center`, warnings),
      radius,
      ...(object.focal === undefined
        ? {}
        : { focal: readVec2(object.focal, `${path}.focal`, warnings) }),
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
    ...(object.origin === undefined
      ? {}
      : { origin: readVec2(object.origin, `${path}.origin`, warnings) }),
    // An unusable bone id is dropped later with the other unknown bone references.
    ...(object.boneId === undefined ? {} : { boneId: textOr(object.boneId) }),
  }
}

/** A string as is; anything else as '' (never a bone id, so the reference is dropped). */
function textOr(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function readPoints(value: unknown, path: string, warnings: WarningList): Vec2[] {
  return arrayAt(value, path).map((point, index) => readVec2(point, `${path}[${index}]`, warnings))
}

const ARC_FIELDS = ['startAngle', 'endAngle', 'arcType'] as const

/** A partial ellipse's arc: both angles and a known type, or none of the three. */
function readArc(object: JsonObject, path: string): Partial<EllipseNode> {
  if (ARC_FIELDS.every((field) => object[field] === undefined)) return {}
  const arcType = stringAt(object.arcType, `${path}.arcType`)
  if (!ARC_TYPES.includes(arcType as ArcType)) fail(`${path}.arcType is not supported`)
  const fields = arcFields(
    numberAt(object.startAngle, `${path}.startAngle`),
    numberAt(object.endAngle, `${path}.endAngle`),
    arcType as ArcType,
  )
  return fields.startAngle === undefined ? {} : fields
}

/** A node with its blur and shadow last, where the importer and the editor add them. */
function readNode(value: unknown, path: string, warnings: WarningList): SceneNode {
  return { ...readNodeShape(value, path, warnings), ...readEffects(objectAt(value, path)) }
}

function readNodeShape(value: unknown, path: string, warnings: WarningList): SceneNode {
  const object = objectAt(value, path)
  const type = stringAt(object.type, `${path}.type`)
  const base = readBaseNode(object, path, warnings)

  if (type === 'group') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'children', 'clip', 'mask'], path, warnings)
    return {
      ...base,
      type,
      children: stringArrayAt(object.children, `${path}.children`),
      ...(object.clip === true ? { clip: true as const } : {}),
      ...(isMaskMode(object.mask) ? { mask: object.mask } : {}),
    }
  }
  if (type === 'rect') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'width', 'height', 'rx', 'ry'], path, warnings)
    return {
      ...base,
      type,
      width: numberAt(object.width, `${path}.width`),
      height: numberAt(object.height, `${path}.height`),
      rx: numberAt(object.rx, `${path}.rx`),
      ...(object.ry === undefined ? {} : { ry: numberAt(object.ry, `${path}.ry`) }),
    }
  }
  if (type === 'ellipse') {
    warnUnknown(object, [...BASE_NODE_FIELDS, 'rx', 'ry', ...ARC_FIELDS], path, warnings)
    return {
      ...base,
      type,
      rx: numberAt(object.rx, `${path}.rx`),
      ry: numberAt(object.ry, `${path}.ry`),
      ...readArc(object, path),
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
    warnUnknown(object, [...BASE_NODE_FIELDS, 'd', 'bendBoneIds'], path, warnings)
    const d = stringAt(object.d, `${path}.d`)
    if (!Array.isArray(object.bendBoneIds)) return { ...base, type, d }
    return { ...base, type, d, bendBoneIds: object.bendBoneIds.map(textOr) }
  }
  if (type === 'shape') {
    warnUnknown(
      object,
      [...BASE_NODE_FIELDS, 'shapeId', 'width', 'height', 'adjust', 'd'],
      path,
      warnings,
    )
    const adjust =
      object.adjust === undefined ? undefined : objectAt(object.adjust, `${path}.adjust`)
    return {
      ...base,
      type,
      shapeId: stringAt(object.shapeId, `${path}.shapeId`),
      width: shapeSizeAt(object.width, `${path}.width`),
      height: shapeSizeAt(object.height, `${path}.height`),
      ...(adjust
        ? {
            adjust: Object.fromEntries(
              Object.entries(adjust).map(([key, v]) => [key, numberAt(v, `${path}.adjust.${key}`)]),
            ),
          }
        : {}),
      d: stringAt(object.d, `${path}.d`),
    }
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
      href: safeImageHref(stringAt(object.href, `${path}.href`), warnings),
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
  warnUnknown(object, ['id', 'nodeId', 'boneId', 'property', 'keyframes'], path, warnings)
  const property = stringAt(object.property, `${path}.property`)
  if (!ANIMATABLE_PROPERTIES.has(property)) fail(`${path}.property is not supported`)
  return {
    id: stringAt(object.id, `${path}.id`),
    nodeId: stringAt(object.nodeId, `${path}.nodeId`),
    ...(object.boneId === undefined ? {} : { boneId: textOr(object.boneId) }),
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
    if (track.boneId === undefined && !hasNode(track.nodeId))
      fail(`track “${track.id}” references missing node “${track.nodeId}”`)
  }
  refuseGroupCycles(project)
}

/** A group may not contain itself, directly or through its descendants (no parent walk ends). */
function refuseGroupCycles(project: Project): void {
  const done = new Set<string>()
  const open = new Set<string>()
  for (const start of Object.keys(project.nodes)) {
    if (done.has(start)) continue
    // depth first, without recursion: each entry is a group and its next child index
    const stack: [string, number][] = [[start, 0]]
    open.add(start)
    while (stack.length > 0) {
      const top = stack.at(-1)!
      const node = project.nodes[top[0]]!
      const childId = node.type === 'group' ? node.children[top[1]] : undefined
      if (childId === undefined) {
        stack.pop()
        open.delete(top[0])
        done.add(top[0])
        continue
      }
      top[1] += 1
      if (open.has(childId)) fail(`group “${childId}” contains itself`)
      if (done.has(childId)) continue
      open.add(childId)
      stack.push([childId, 0])
    }
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Bones that are well formed; any other entry is dropped, never a throw. */
function readBones(value: unknown, warnings: WarningList): Record<BoneId, Bone> {
  const bones = Object.create(null) as Record<BoneId, Bone>
  if (!isObject(value)) {
    warnings.legacy.push('Ignored malformed “project.bones”.')
    warnings.messages.push({ key: 'bones.load.malformedBones' })
    return bones
  }
  for (const [key, entry] of Object.entries(value)) {
    const valid =
      isObject(entry) &&
      entry.id === key &&
      typeof entry.name === 'string' &&
      (entry.parentId === null || typeof entry.parentId === 'string') &&
      isFiniteNumber(entry.x) &&
      isFiniteNumber(entry.y) &&
      isFiniteNumber(entry.rotation) &&
      isFiniteNumber(entry.length)
    if (!valid) {
      warnings.legacy.push(`Ignored malformed bone “${key}”.`)
      warnings.messages.push({ key: 'bones.load.malformedBone', vars: { id: key } })
      continue
    }
    bones[key] = {
      id: key,
      name: entry.name as string,
      parentId: entry.parentId as BoneId | null,
      x: entry.x as number,
      y: entry.y as number,
      rotation: entry.rotation as number,
      length: entry.length as number,
    }
  }
  return bones
}

function readIk(value: unknown, warnings: WarningList): IkConstraint[] {
  if (!Array.isArray(value)) {
    warnings.legacy.push('Ignored malformed “project.ik”.')
    warnings.messages.push({ key: 'bones.load.malformedIk' })
    return []
  }
  return value.flatMap((entry, index): IkConstraint[] => {
    const valid =
      isObject(entry) &&
      typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      Array.isArray(entry.boneIds) &&
      (entry.boneIds.length === 1 || entry.boneIds.length === 2) &&
      entry.boneIds.every((id) => typeof id === 'string') &&
      typeof entry.targetId === 'string' &&
      (entry.bend === 1 || entry.bend === -1) &&
      (entry.mix === undefined ||
        (typeof entry.mix === 'number' && entry.mix >= 0 && entry.mix <= 1)) &&
      (entry.softness === undefined ||
        (typeof entry.softness === 'number' && entry.softness >= 0 && entry.softness < Infinity))
    if (!valid) {
      warnings.legacy.push(`Ignored malformed IK constraint ${index}.`)
      warnings.messages.push({ key: 'bones.load.malformedIkConstraint', vars: { index } })
      return []
    }
    return [
      {
        id: entry.id as string,
        name: entry.name as string,
        boneIds: [...(entry.boneIds as string[])] as IkConstraint['boneIds'],
        targetId: entry.targetId as BoneId,
        bend: entry.bend as 1 | -1,
        // defaults are never kept, so a save writes what a file without them writes
        ...(entry.mix === undefined || entry.mix === 1 ? {} : { mix: entry.mix as number }),
        ...(!entry.softness ? {} : { softness: entry.softness as number }),
      },
    ]
  })
}

/** Swatches that are well formed (docs/spec/svg-asset-library.md, 11); others are dropped. */
export function readSwatches(value: unknown): Swatch[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry): Swatch[] => {
    if (!isObject(entry) || typeof entry.id !== 'string' || typeof entry.color !== 'string')
      return []
    const tones = isObject(entry.tones)
      ? Object.entries(entry.tones).filter(
          (tone): tone is [string, string] => typeof tone[1] === 'string',
        )
      : []
    return [
      {
        id: entry.id,
        color: entry.color,
        ...(tones.length ? { tones: Object.fromEntries(tones) } : {}),
      },
    ]
  })
}

/**
 * A pixel asset's clips (svg-asset-library.md, 15), well formed: fps 1–30, each clip a
 * non-empty list of frame names; undefined when none is left.
 */
export function readAssetFrames(value: unknown): AssetFrames | undefined {
  if (!isObject(value) || !isFiniteNumber(value.fps) || !isObject(value.clips)) return undefined
  const clips: Record<string, string[]> = {}
  for (const [id, list] of Object.entries(value.clips))
    if (Array.isArray(list) && list.length && list.every((f) => typeof f === 'string'))
      clips[id] = list as string[]
  if (!Object.keys(clips).length) return undefined
  return { fps: Math.min(30, Math.max(1, value.fps)), clips }
}

export function readAssetView(value: unknown): string {
  if (value === 'top-down') return 'top'
  return typeof value === 'string' ? value : 'side'
}

function readAsset(value: unknown): AssetInfo | undefined {
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.rig !== 'string')
    return undefined
  const poses: Record<string, Record<string, number>> = {}
  if (isObject(value.poses)) {
    for (const [id, pose] of Object.entries(value.poses)) {
      if (!isObject(pose)) continue
      poses[id] = Object.fromEntries(
        Object.entries(pose).filter((entry): entry is [string, number] => isFiniteNumber(entry[1])),
      )
    }
  }
  return {
    id: value.id,
    rig: value.rig,
    view: readAssetView(value.view),
    ...(Object.keys(poses).length ? { poses } : {}),
    ...(readAssetFrames(value.frames) ? { frames: readAssetFrames(value.frames) } : {}),
  }
}

/**
 * Bone references that cannot be followed are dropped: unknown parents become roots, a
 * parent link closing a cycle becomes a root, unknown bones on nodes are detached, bone
 * tracks of unknown bones (or of properties a bone does not have, `ikMix` and `ikBend` off
 * the last bone of a kept chain) go, and so do IK
 * constraints that name an unknown bone or reuse a bone of another constraint.
 */
function validateBones(project: Project): Project {
  const bones = project.bones ?? {}
  for (const bone of Object.values(bones)) {
    if (bone.parentId !== null && !bones[bone.parentId]) bone.parentId = null
  }
  for (const start of Object.values(bones)) {
    const seen = new Set<BoneId>([start.id])
    let current = start
    while (current.parentId !== null) {
      if (seen.has(current.parentId)) {
        current.parentId = null
        break
      }
      seen.add(current.parentId)
      current = bones[current.parentId]
    }
  }
  const nodes = project.nodes
  for (const [id, node] of Object.entries(nodes)) {
    if (node.type === 'path' && node.bendBoneIds) nodes[id] = withKnownBones(node, bones)
    else if (node.boneId !== undefined && !bones[node.boneId]) {
      const { boneId: _unknown, ...rest } = node
      nodes[id] = rest as SceneNode
    }
  }
  const used = new Set<BoneId>()
  const ik = (project.ik ?? []).filter((constraint) => {
    const ids = [...constraint.boneIds, constraint.targetId]
    if (!ids.every((id) => bones[id]) || constraint.boneIds.some((id) => used.has(id))) return false
    constraint.boneIds.forEach((id) => used.add(id))
    return true
  })
  const order = (project.boneOrder ?? []).filter((id) => bones[id])
  // ikMix and ikBend key a constraint on its chain's last bone, never a node
  const ikEnds = new Set(ik.map((constraint) => constraint.boneIds.at(-1)))
  return {
    ...project,
    tracks: project.tracks.filter((track) =>
      track.boneId === undefined
        ? !IK_PROPERTIES.has(track.property)
        : bones[track.boneId] !== undefined &&
          (isBoneProperty(track.property) ||
            (IK_PROPERTIES.has(track.property) && ikEnds.has(track.boneId))),
    ),
    ...(project.bones === undefined ? {} : { bones }),
    ...(project.boneOrder === undefined ? {} : { boneOrder: [...new Set(order)] }),
    ...(project.ik === undefined ? {} : { ik }),
  }
}

export function serializeProject(project: Project, layout?: JsonLinesLayout): string {
  const { schema, info: rawInfo, ...fields } = project
  const info = modelInfo(rawInfo)
  const minor = minorFor(project)
  const model = {
    format: SVG_FORMAT,
    schema,
    ...(minor > 0 ? { minor } : {}),
    ...fields,
    ...(info ? { info } : {}),
  }
  return layout ? formatJsonLines(model, layout) : JSON.stringify(model)
}

export function deserializeProject(
  json: string,
  legacyAttribute = false,
): {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
  newer?: FormatVersion
} {
  let value: unknown
  try {
    value = JSON.parse(json) as unknown
  } catch {
    fail('the file is not valid JSON')
  }

  const object = objectAt(value, 'project')
  const legacy = object.format === undefined && (object.version === 1 || legacyAttribute)
  if (object.format !== SVG_FORMAT && !legacy) fail('the project format is not glad-svg')
  const envelope = legacy ? { ...object, schema: object.schema ?? 1 } : object
  // a newer major is NewerFormatError, which readSvgFile opens as the drawing alone
  const newer = readVersion(envelope, SVG_VERSION, (_code, message) => fail(message))
  const warnings = createWarningList(newer)
  warnUnknown(
    object,
    [
      'format',
      'schema',
      'minor',
      ...(legacy ? ['version'] : []),
      'id',
      'name',
      'width',
      'height',
      'background',
      'fps',
      'duration',
      'loop',
      'nodes',
      'rootIds',
      'tracks',
      'preserved',
      'bones',
      'boneOrder',
      'ik',
      'swatches',
      'asset',
      'info',
    ],
    'project',
    warnings,
  )
  const info = readModelInfo(
    object.info,
    (path) => warnUnknown({ [path]: true }, [], 'project.info', warnings),
    (path) => fail(`project.info${path ? `.${path}` : ''} is not valid`),
  )
  const nodesValue = objectAt(object.nodes, 'project.nodes')
  const nodes = Object.create(null) as Record<string, SceneNode>
  for (const [id, node] of Object.entries(nodesValue)) {
    nodes[id] = readNode(node, `project.nodes.${id}`, warnings)
  }

  const parsed: Project = {
    schema: SVG_VERSION.schema,
    id: stringAt(object.id, 'project.id'),
    name: stringAt(object.name, 'project.name'),
    width: numberAt(object.width, 'project.width'),
    height: numberAt(object.height, 'project.height'),
    background: stringAt(object.background, 'project.background'),
    fps: numberAt(object.fps, 'project.fps'),
    duration: numberAt(object.duration, 'project.duration'),
    // only a saved `false` is kept: absent means loop, as in files before the setting
    ...(object.loop === false ? { loop: false } : {}),
    nodes,
    rootIds: stringArrayAt(object.rootIds, 'project.rootIds'),
    tracks: arrayAt(object.tracks, 'project.tracks').map((track, index) =>
      readTrack(track, `project.tracks[${index}]`, warnings),
    ),
    ...(object.preserved === undefined
      ? {}
      : { preserved: readPreserved(object.preserved, 'project.preserved', warnings) }),
    ...(object.bones === undefined ? {} : { bones: readBones(object.bones, warnings) }),
    ...(object.boneOrder === undefined
      ? {}
      : {
          boneOrder: Array.isArray(object.boneOrder)
            ? object.boneOrder.filter((id): id is string => typeof id === 'string')
            : [],
        }),
    ...(object.ik === undefined ? {} : { ik: readIk(object.ik, warnings) }),
    ...(object.swatches === undefined ? {} : { swatches: readSwatches(object.swatches) }),
    ...(readAsset(object.asset) ? { asset: readAsset(object.asset) } : {}),
    ...(info ? { info } : {}),
  }
  const project = validateBones(parsed)
  if (project.width <= 0 || project.height <= 0) fail('width and height must be greater than zero')
  if (project.fps <= 0 || project.duration < 0)
    fail('fps must be positive and duration cannot be negative')
  validateReferences(project)
  return {
    project,
    warnings: warnings.legacy,
    warningMessages: warnings.messages,
    ...(newer ? { newer: { schema: SVG_VERSION.schema, minor: object.minor as number } } : {}),
  }
}
