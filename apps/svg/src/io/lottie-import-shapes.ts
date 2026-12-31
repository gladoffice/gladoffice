// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 2: a shape list (a shape layer's or a group's items) as editor nodes.
import {
  createEllipse,
  createGroup,
  createLine,
  createPath,
  createPolygon,
  createRect,
} from '../model/factories'
import type { AnimatableProperty, SceneNode, Transform, Vec2 } from '../model/types'
import {
  type JsonObject,
  type ImportContext,
  type TrackSpec,
  type TransformResult,
  type StyleResult,
  type GeometryResult,
  objectAt,
  arrayAt,
  warn,
  decodeScalar,
  decodeVector,
  readProperty,
  addTrackSpecs,
  parseTransform,
  decodeShape,
  shapeToPath,
  markerType,
  uniqueId,
} from './lottie-import-read'
import {
  type Repeater,
  type Trim,
  mergeOutlines,
  readRepeater,
  readRoundCorners,
  readTrim,
  roundedOutline,
  trimAsDash,
  trimmedOutline,
} from './lottie-import-modifiers'
import {
  FIRST,
  type Outline,
  geometryOutline,
  isStatic,
  outlineData,
} from './lottie-import-outline'
import { bakedTrack } from './lottie-import-sample'
import { readStyle, shiftStyle } from './lottie-import-style'
import '../i18n/en-late'

function identityTransform(): Transform {
  return { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 }
}

function geometryNode(
  item: JsonObject,
  path: string,
  style: StyleResult,
  name: string,
  preferredId: unknown,
  context: ImportContext,
): GeometryResult | null {
  const type = item.ty
  const id = uniqueId(preferredId ?? item.smId, context)
  const common = {
    id,
    name,
    fill: style.fill,
    stroke: style.stroke,
    transform: identityTransform(),
  }
  if (type === 'rc') {
    const position = readProperty(item.p, `${path}.p`, [0, 0], decodeVector, context)
    const size = readProperty(item.s, `${path}.s`, [0, 0], decodeVector, context)
    const radius = readProperty(item.r, `${path}.r`, 0, decodeScalar, context)
    const width = Math.max(0, size.value[0])
    const height = Math.max(0, size.value[1])
    return {
      node: createRect({ ...common, width, height, rx: Math.max(0, radius.value) }),
      tracks: [...style.tracks],
      offset: { x: position.value[0] - width / 2, y: position.value[1] - height / 2 },
    }
  }
  if (type === 'el') {
    const position = readProperty(item.p, `${path}.p`, [0, 0], decodeVector, context)
    const size = readProperty(item.s, `${path}.s`, [0, 0], decodeVector, context)
    return {
      node: createEllipse({
        ...common,
        rx: Math.max(0, size.value[0] / 2),
        ry: Math.max(0, size.value[1] / 2),
      }),
      tracks: [...style.tracks],
      offset: { x: position.value[0], y: position.value[1] },
    }
  }
  if (type !== 'sh') return null
  const shape = readProperty(
    item.ks,
    `${path}.ks`,
    {
      vertices: [],
      inTangents: [],
      outTangents: [],
      closed: false,
    },
    decodeShape,
    context,
  )
  const marker = markerType(item.mn)
  let node: SceneNode
  if (marker === 'line' && shape.value.vertices.length >= 2 && !shape.keyframes) {
    const first = shape.value.vertices[0]
    const second = shape.value.vertices[1]
    node = createLine({
      ...common,
      fill: { kind: 'none' },
      x2: second.x - first.x,
      y2: second.y - first.y,
    })
    return { node, tracks: [...style.tracks], offset: first }
  }
  if (marker === 'polygon' && !shape.keyframes) {
    node = createPolygon({ ...common, points: shape.value.vertices, closed: shape.value.closed })
    return { node, tracks: [...style.tracks], offset: { x: 0, y: 0 } }
  }
  node = createPath({ ...common, d: shapeToPath(shape.value) })
  const tracks = [...style.tracks]
  if (shape.keyframes) {
    tracks.push({
      property: 'pathD',
      keyframes: shape.keyframes.map((keyframe) => ({
        ...keyframe,
        value: shapeToPath(keyframe.value),
      })),
    })
  }
  return { node, tracks, offset: { x: 0, y: 0 } }
}

/**
 * The geometry's own origin sits at `offset` in the layer's (or group's) space: the editor
 * anchor moves by `-offset` so that it stays the same point, and `x`/`y` (and their keys,
 * `p - a`) by `+offset`.
 */
function combineOffset(transform: Transform, offset: Vec2): Transform {
  return {
    ...transform,
    x: transform.x + offset.x,
    y: transform.y + offset.y,
    anchorX: transform.anchorX - offset.x,
    anchorY: transform.anchorY - offset.y,
  }
}

function offsetTracks(tracks: TrackSpec[], offset: Vec2): TrackSpec[] {
  return tracks.map((track) =>
    track.property === 'x' || track.property === 'y'
      ? {
          ...track,
          keyframes: track.keyframes.map((keyframe) => ({
            ...keyframe,
            value: (keyframe.value as number) + offset[track.property as 'x' | 'y'],
          })),
        }
      : track,
  )
}

const IDENTITY_TRANSFORM = identityTransform()
const TRANSFORM_PROPERTIES = new Set<AnimatableProperty>([
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
])

/** A node whose own transform and opacity change nothing, so a layer can take its place. */
function isPlainGroup(node: SceneNode, context: ImportContext): boolean {
  const transform = node.transform
  return (
    node.opacity === 1 &&
    (Object.keys(IDENTITY_TRANSFORM) as Array<keyof Transform>).every(
      (key) => (transform[key] ?? 0) === IDENTITY_TRANSFORM[key],
    ) &&
    (transform.skewX ?? 0) === 0 &&
    !context.tracks.some(
      (track) => track.nodeId === node.id && TRANSFORM_PROPERTIES.has(track.property),
    )
  )
}

export function registerNode(node: SceneNode, context: ImportContext): void {
  context.nodes[node.id] = node
}

/** A modifier that also reaches the shapes of the groups before it. */
export type Modifier = { kind: 'round'; radius: number } | { kind: 'trim'; trim: Trim }

/** A shape item (or shapes merged into one) and what the modifiers after it did to it. */
interface ShapeEntry {
  kind: 'shape'
  item: JsonObject
  path: string
  itemIndex: number
  outline: Outline
  /** nothing changed it: it imports as the item's own node */
  native: boolean
  /** rounded corners on a still rectangle without its own roundness */
  rectRadius: number | null
  /** a trim still to apply: as a dash where it can be, else baked into the outline */
  trim: Trim | null
  evenOdd: boolean
}

interface GroupEntry {
  kind: 'group'
  item: JsonObject
  path: string
  itemIndex: number
  modifiers: Modifier[]
}

interface RepeatEntry {
  kind: 'repeat'
  itemIndex: number
  entries: Entry[]
  repeater: Repeater
}

type Entry = ShapeEntry | GroupEntry | RepeatEntry

const SUPPORTED_ITEMS = new Set([
  'gr',
  'rc',
  'el',
  'sh',
  'sr',
  'fl',
  'st',
  'tr',
  'gf',
  'gs',
  'rd',
  'tm',
  'mm',
  'rp',
])
const GEOMETRY_ITEMS = new Set(['rc', 'el', 'sh', 'sr'])

function foldTrim(entry: ShapeEntry): void {
  if (!entry.trim) return
  entry.outline = trimmedOutline(entry.outline, entry.trim)
  entry.trim = null
}

/** A modifier applied to every entry before it (and inside the groups among them). */
function applyModifier(entries: Entry[], modifier: Modifier, context: ImportContext): void {
  for (const entry of entries) {
    if (entry.kind === 'group') entry.modifiers.push(modifier)
    else if (entry.kind === 'repeat') applyModifier(entry.entries, modifier, context)
    else if (modifier.kind === 'trim') {
      foldTrim(entry)
      entry.trim = modifier.trim
      entry.native = false
    } else if (entry.rectRadius === null) {
      foldTrim(entry)
      const ownRadius = readProperty(entry.item.r, `${entry.path}.r`, 0, decodeScalar, context)
      // a still rectangle without its own roundness takes the radius (players draw the same)
      const stillRect = entry.native && entry.item.ty === 'rc' && !ownRadius.keyframes
      if (stillRect && ownRadius.value <= 0) entry.rectRadius = modifier.radius
      // (a rectangle's own rounded corners have handles: players leave them as they are)
      else if (!stillRect) entry.native = false
      entry.outline = roundedOutline(entry.outline, modifier.radius)
    }
  }
}

function mergeEntries(
  entries: Entry[],
  item: JsonObject,
  path: string,
  evenOddFill: boolean,
  context: ImportContext,
): Entry[] {
  if (entries.length < 2) return entries
  const shapes = entries.filter((entry): entry is ShapeEntry => entry.kind === 'shape')
  shapes.forEach(foldTrim)
  const merged =
    shapes.length === entries.length
      ? mergeOutlines(
          shapes.map((shape) => shape.outline),
          typeof item.mm === 'number' ? item.mm : 1,
          context.clipper,
        )
      : null
  if (!merged) {
    warn(
      context,
      `Merge paths at ${path} could not combine the shapes before them; they were kept separate.`,
      'io.lottie.mergeSeparate',
      { path },
    )
    return entries
  }
  return [
    {
      ...shapes[0],
      outline: merged.outline,
      native: false,
      rectRadius: null,
      evenOdd: merged.evenOdd || (evenOddFill && item.mm !== 3 && item.mm !== 4),
    },
  ]
}

/** what Lottie export writes beside the contours of one gallery shape */
const CONTOUR_LIST_ITEMS = new Set(['sh', 'fl', 'gf', 'st', 'gs', 'tr'])

/**
 * The contours of one gallery shape as Lottie export writes them, one `sh` each and only the
 * first with the shape's id, are one path again, so its hole stays a hole (docs/spec/
 * svg-editor.md, Basic shapes). Only that: a list with a modifier or a keyed contour is not
 * the exporter's, and stays as it is.
 */
function joinContours(entries: Entry[], items: JsonObject[]): Entry[] {
  if (!items.every((item) => CONTOUR_LIST_ITEMS.has(String(item.ty)))) return entries
  const ours = (entry: Entry | undefined): entry is ShapeEntry =>
    entry?.kind === 'shape' && entry.item.mn === 'gladoffice:path' && isStatic(entry.outline)
  const joined: Entry[] = []
  for (let i = 0; i < entries.length;) {
    const first = entries[i]!
    const contours = [first]
    i++
    if (ours(first) && first.item.smId !== undefined)
      for (let next = entries[i]; ours(next) && next.item.smId === undefined; next = entries[i]) {
        contours.push(next)
        i++
      }
    if (contours.length === 1) joined.push(first)
    else
      joined.push({
        ...(first as ShapeEntry),
        outline: mergeOutlines(
          (contours as ShapeEntry[]).map((entry) => entry.outline),
          1,
          undefined,
        )!.outline,
        native: false,
        evenOdd: items.some((item) => (item.ty === 'fl' || item.ty === 'gf') && item.r === 2),
      })
  }
  return joined
}

/** A shape list's items as entries, its modifiers (and `inherited`, from outer lists) applied. */
function readEntries(
  items: JsonObject[],
  path: string,
  inherited: readonly Modifier[],
  context: ImportContext,
): Entry[] {
  const evenOddFill = items.some((item) => item.ty === 'fl' && item.r === 2)
  let entries: Entry[] = []
  items.forEach((item, itemIndex) => {
    const at = `${path}[${itemIndex}]`
    const type = item.ty
    if (type === 'gr') {
      entries.push({ kind: 'group', item, path: at, itemIndex, modifiers: [] })
      return
    }
    if (item.hd === true) return
    if (typeof type === 'string' && GEOMETRY_ITEMS.has(type)) {
      const outline = geometryOutline(item, at, context)
      if (!outline) return
      entries.push({
        kind: 'shape',
        item,
        path: at,
        itemIndex,
        outline,
        native: type === 'sh' || (type !== 'sr' && isStatic(outline)),
        rectRadius: null,
        trim: null,
        evenOdd: false,
      })
    } else if (type === 'rd') {
      applyModifier(
        entries,
        { kind: 'round', radius: readRoundCorners(item, at, context) },
        context,
      )
    } else if (type === 'tm') {
      applyModifier(entries, { kind: 'trim', trim: readTrim(item, at, context) }, context)
    } else if (type === 'mm') {
      entries = mergeEntries(entries, item, at, evenOddFill, context)
    } else if (type === 'rp') {
      entries = [{ kind: 'repeat', itemIndex, entries, repeater: readRepeater(item, at, context) }]
    }
  })
  inherited.forEach((modifier) => applyModifier(entries, modifier, context))
  return inherited.length > 0 ? entries : joinContours(entries, items)
}

/** A changed shape as a path in the list's coordinates, a trim as its dash where it can be. */
function outlineNode(
  entry: ShapeEntry,
  style: StyleResult,
  name: string,
  preferredId: unknown,
  context: ImportContext,
): GeometryResult {
  let outline = entry.outline
  let stroke = style.stroke
  const tracks = [...style.tracks]
  if (entry.trim) {
    const dash =
      stroke && style.fill.kind === 'none' ? trimAsDash(outline, entry.trim, stroke, context) : null
    if (dash) {
      stroke = dash.stroke
      tracks.push(...dash.tracks)
    } else outline = trimmedOutline(outline, entry.trim)
  }
  const pathTrack = bakedTrack(
    'pathD',
    outline.sources,
    (time) => outlineData(outline.at(time), true),
    context,
    outline.affine,
  )
  if (pathTrack) tracks.push(pathTrack)
  const node = createPath({
    id: uniqueId(preferredId ?? entry.item.smId, context),
    name,
    fill: style.fill,
    stroke,
    transform: identityTransform(),
    d: outlineData(outline.at(FIRST), pathTrack !== null),
    ...(entry.evenOdd ? { attrs: { 'fill-rule': 'evenodd' } } : {}),
  })
  return { node, tracks, offset: { x: 0, y: 0 } }
}

function shapeNode(
  entry: ShapeEntry,
  style: StyleResult,
  name: string,
  preferredId: unknown,
  context: ImportContext,
): GeometryResult | null {
  if (!entry.native) return outlineNode(entry, style, name, preferredId, context)
  const result = geometryNode(entry.item, entry.path, style, name, preferredId, context)
  if (result && entry.rectRadius !== null && result.node.type === 'rect')
    result.node = { ...result.node, rx: entry.rectRadius }
  // gradient points are in the list's space; the node's own origin is at `offset`
  return result && shiftStyle(result)
}

/** A geometry node registered in the list's coordinates, with its tracks. */
function placeGeometry(geometry: GeometryResult, context: ImportContext): SceneNode {
  const node = {
    ...geometry.node,
    transform: combineOffset(geometry.node.transform, geometry.offset),
  } as SceneNode
  registerNode(node, context)
  addTrackSpecs(node.id, geometry.tracks, context)
  return node
}

/** A repeater's copies, each a group with the repeater's transform composed `k + offset` times. */
function repeatNode(
  entry: RepeatEntry,
  style: StyleResult,
  name: string,
  context: ImportContext,
): SceneNode {
  const { repeater } = entry
  const copies: SceneNode[] = []
  for (let copy = 0; copy < repeater.copies; copy += 1) {
    const children = entryNodes(entry.entries, style, name, context)
    const group = createGroup({
      id: uniqueId(undefined, context),
      name: `${name} Copy ${copy + 1}`,
      opacity: repeater.opacity(copy),
      transform: repeater.transform(copy + repeater.offset),
      fill: { kind: 'none' },
      stroke: null,
      children: children.map((node) => node.id),
    })
    registerNode(group, context)
    copies.push(group)
  }
  // SVG children run bottom first: above, the last copy is on top
  if (!repeater.above) copies.reverse()
  const group = createGroup({
    id: uniqueId(undefined, context),
    name: `${name} Repeater`,
    fill: { kind: 'none' },
    stroke: null,
    children: copies.map((node) => node.id),
  })
  registerNode(group, context)
  return group
}

/** Entries as registered nodes, bottom first. */
function entryNodes(
  entries: Entry[],
  style: StyleResult,
  name: string,
  context: ImportContext,
): SceneNode[] {
  const nodes: SceneNode[] = []
  const shapes = entries.filter((entry) => entry.kind === 'shape')
  for (const entry of [...entries].sort((left, right) => right.itemIndex - left.itemIndex)) {
    if (entry.kind === 'group') {
      const node = importGroup(entry.item, entry.path, context, entry.modifiers)
      if (node) nodes.push(node)
    } else if (entry.kind === 'repeat') {
      nodes.push(repeatNode(entry, style, name, context))
    } else {
      const label = String(entry.item.nm ?? `${name} Shape ${shapes.indexOf(entry) + 1}`)
      const geometry = shapeNode(entry, style, label, entry.item.smId, context)
      if (geometry) nodes.push(placeGeometry(geometry, context))
    }
  }
  return nodes
}

export function importContainer(
  items: JsonObject[],
  path: string,
  name: string,
  marker: SceneNode['type'] | null,
  preferredId: unknown,
  transformResult: TransformResult,
  visible: boolean,
  context: ImportContext,
  forceGroup: boolean,
  inherited: readonly Modifier[] = [],
): SceneNode | null {
  items.forEach((item, index) => {
    if (typeof item.ty === 'string' && !SUPPORTED_ITEMS.has(item.ty)) {
      warn(
        context,
        `Unsupported shape type “${item.ty}” at ${path}[${index}] was skipped.`,
        'io.lottie.unsupportedShape',
        { type: String(item.ty), path: `${path}[${index}]` },
      )
    }
  })
  const style = readStyle(items, path, context)
  const entries = readEntries(items, path, inherited, context)
  const only = entries.length === 1 ? entries[0] : null
  const shouldGroup = forceGroup || marker === 'group' || only === null

  if (!shouldGroup && only?.kind === 'shape') {
    // a marked single shape keeps the layer's name and id
    const own = marker !== null
    const geometry = shapeNode(
      only,
      style,
      own ? name : String(only.item.nm ?? `${name} Shape 1`),
      own ? preferredId : only.item.smId,
      context,
    )
    if (!geometry) return null
    const node = {
      ...geometry.node,
      name,
      visible,
      opacity: transformResult.opacity,
      transform: combineOffset(transformResult.transform, geometry.offset),
    } as SceneNode
    registerNode(node, context)
    addTrackSpecs(
      node.id,
      [...geometry.tracks, ...offsetTracks(transformResult.tracks, geometry.offset)],
      context,
    )
    return node
  }

  const childNodes = entryNodes(entries, style, name, context)
  if (!shouldGroup && childNodes.length === 1 && isPlainGroup(childNodes[0], context)) {
    const child = childNodes[0]
    const node = {
      ...child,
      name,
      visible,
      opacity: transformResult.opacity,
      transform: transformResult.transform,
    } as SceneNode
    registerNode(node, context)
    addTrackSpecs(node.id, transformResult.tracks, context)
    return node
  }
  const group = createGroup({
    id: uniqueId(preferredId, context),
    name,
    visible,
    opacity: transformResult.opacity,
    transform: transformResult.transform,
    fill: { kind: 'none' },
    stroke: null,
    children: childNodes.map((node) => node.id),
  })
  registerNode(group, context)
  addTrackSpecs(group.id, transformResult.tracks, context)
  return group
}

function importGroup(
  item: JsonObject,
  path: string,
  context: ImportContext,
  inherited: readonly Modifier[],
): SceneNode | null {
  const items = arrayAt(item.it, `${path}.it`).map((value, index) =>
    objectAt(value, `${path}.it[${index}]`),
  )
  const transformIndex = items.findIndex((child) => child.ty === 'tr')
  const transform =
    transformIndex >= 0
      ? parseTransform(items[transformIndex], `${path}.it[${transformIndex}]`, context)
      : parseTransform(undefined, `${path}.tr`, context)
  const marker = markerType(item.mn)
  return importContainer(
    items,
    `${path}.it`,
    typeof item.nm === 'string' && item.nm.trim() ? item.nm : 'Group',
    marker,
    item.smId,
    transform,
    item.hd !== true,
    context,
    marker === null,
    inherited,
  )
}
