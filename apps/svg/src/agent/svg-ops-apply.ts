// SPDX-License-Identifier: Apache-2.0
// SVG op catalog, part 2 (svg-ops.ts): finding layers, bones and paints, and the pure
// `project -> project` step of every op (APPLY).
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import {
  addBone,
  addIk,
  attachNodes,
  detachNodes,
  flipIkBend,
  removeBone,
  removeIk,
  renameBone,
  reparentBone,
  setBoneSetup,
} from '../bones/edit'
import { isBoneDescendant, validIk } from '../bones/pose'
import { arePathDataCompatible } from '../engine/interpolate'
import { parsePathData } from '../engine/path'
import type { AnchorRef } from '../engine/path-edit'
import { isConvertibleToPath } from '../engine/to-path'
import { alignNodes, distributeNodes, type AlignMode } from '../model/align'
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
import { clipRefusal } from '../model/clip'
import { takesMarkers } from '../model/markers'
import { clampBlur, DEFAULT_SHADOW, normalizeShadow } from '../model/effects'
import { compensateTransformForAnchor, findParentId } from '../model/geometry'
import type {
  AnimatableProperty,
  BlendMode,
  BoneId,
  DropShadow,
  Easing,
  EasingPresetName,
  KeyframeValue,
  MarkerKind,
  NodeId,
  Paint,
  Project,
  SceneNode,
  Stroke,
  Transform,
  Vec2,
} from '../model/types'
import { forAll, SetNodePropsCommand, type NodePropsPatch } from '../store/commands'
import { AddSnapshotCommand, cloneSnapshot, collectSubtrees } from '../store/editor-actions'
import { MakeClipCommand, ReleaseClipCommand } from '../store/clip-actions'
import { ConvertToPathCommand } from '../store/path-commands'
import { SetProjectTimingCommand } from '../store/project-commands'
import {
  AddNodeCommand,
  GroupCommand,
  RemoveNodesCommand,
  ReorderCommand,
  UngroupCommand,
} from '../store/structure-commands'
import {
  isTrackOf,
  MoveKeyframesCommand,
  RemoveKeyframesCommand,
  SetKeyframeCommand,
  SetKeyframeEasingCommand,
  type TrackTarget,
} from '../store/track-commands'
import { roundedCorners } from '../model/handled-shape'
import { arcOf } from './arc-op'
import { ASSET_APPLY } from './asset-ops'
import { BOOLEAN_MODES, booleanShapes, type Clipper } from './boolean'
import { breakPathOp, joinPathOp, offsetPaths, reversePathsOp, simplifyPathsOp } from './path-ops'
import { shapeFromOp, updateShape, type ShapeKit } from './shape-ops'
import { BONE_PROPERTIES, type SvgOpName } from './svg-ops-catalog'
import { setInfo } from './info-op'
import { traceImageOp, type Traced } from './trace-op'
import { importLottieOp, type Imported } from './lottie-op'

export interface Context {
  clip?: Clipper
  /** the shape gallery, when the batch has a shape op (shape-ops.ts, needsShapeKit) */
  shapes?: ShapeKit
  /** a traceImage op's trace (trace-op.ts, traceBatch) */
  traced?: Traced
  /** an importLottie op's drawing (lottie-op.ts, lottieBatch) */
  lottie?: Imported
  created: string[]
  /** what the op did that the caller may not expect (the result lists them) */
  warnings: { code: string; message: string }[]
}

export type Op = { op: SvgOpName } & Record<string, unknown>

// ── finding things ─────────────────────────────────────────────────────

function nodeOf(project: Project, id: string): SceneNode {
  const node = project.nodes[id]
  if (node) return node
  const guess = didYouMean(id, Object.keys(project.nodes))
  throw new OpError(`no layer "${id}"`, 'target_not_found', {
    ...(guess ? { did_you_mean: guess } : {}),
  })
}
const nodesOf = (project: Project, ids: string[]) => ids.map((id) => nodeOf(project, id))

function boneOf(project: Project, id: string) {
  const bone = project.bones?.[id]
  if (bone) return bone
  // an IK id given where a bone belongs: name the bone it meant
  const ik = (project.ik ?? []).find((constraint) => constraint.id === id)
  if (ik)
    throw new OpError(
      `no bone "${id}": "${id}" is an IK constraint; its target bone is "${ik.targetId}"`,
      'target_not_found',
      { did_you_mean: ik.targetId },
    )
  const guess = didYouMean(id, Object.keys(project.bones ?? {}))
  throw new OpError(`no bone "${id}"`, 'target_not_found', {
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

function ikOf(project: Project, id: string) {
  const ik = (project.ik ?? []).find((constraint) => constraint.id === id)
  if (ik) return ik
  const guess = didYouMean(
    id,
    (project.ik ?? []).map((constraint) => constraint.id),
  )
  throw new OpError(`no IK constraint "${id}"`, 'target_not_found', {
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

function groupOf(project: Project, id: string) {
  const node = nodeOf(project, id)
  if (node.type !== 'group') throw new OpError(`"${id}" is a ${node.type}, not a group`)
  return node
}

const usedIds = (project: Project) =>
  new Set([
    ...Object.keys(project.nodes),
    ...Object.keys(project.bones ?? {}),
    ...(project.ik ?? []).map((constraint) => constraint.id),
  ])

/** The id asked for (refused when taken), or the first free `<prefix><n>`. */
function freshId(project: Project, wanted: unknown, prefix: string, taken = usedIds(project)) {
  if (typeof wanted === 'string') {
    if (taken.has(wanted)) throw new OpError(`the id "${wanted}" is already used`)
    return wanted
  }
  let n = 1
  while (taken.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

// ── values ─────────────────────────────────────────────────────────────

interface GradientInput {
  type?: 'linear' | 'radial'
  from: Vec2
  to: Vec2
  center: Vec2
  radius: number
  focal?: Vec2
  stops: { offset: number; color: string; opacity?: number }[]
}

function paintOf(value: unknown): Paint {
  if (value === 'none') return { kind: 'none' }
  if (typeof value === 'string') return { kind: 'solid', color: value.toLowerCase() }
  const g = value as GradientInput
  const stops = [...g.stops]
    .sort((a, b) => a.offset - b.offset)
    .map((stop) => ({
      offset: stop.offset,
      color: stop.color.toLowerCase(),
      opacity: stop.opacity ?? 1,
    }))
  if (g.type === 'radial')
    return {
      kind: 'radial-gradient',
      center: { x: g.center.x, y: g.center.y },
      radius: g.radius,
      ...(g.focal ? { focal: { x: g.focal.x, y: g.focal.y } } : {}),
      stops,
    }
  return {
    kind: 'linear-gradient',
    from: { x: g.from.x, y: g.from.y },
    to: { x: g.to.x, y: g.to.y },
    stops,
  }
}

const NEW_STROKE: Stroke = {
  paint: { kind: 'solid', color: '#000000' },
  width: 1,
  cap: 'butt',
  join: 'miter',
  dash: [],
  dashOffset: 0,
}

function strokeOf(value: unknown, current: Stroke | null): Stroke | null {
  if (value === 'none') return null
  const input = value as Partial<Omit<Stroke, 'paint'>> & { paint?: unknown }
  const base = current ?? NEW_STROKE
  return {
    ...base,
    ...(input.paint !== undefined ? { paint: paintOf(input.paint) } : {}),
    ...(input.width !== undefined ? { width: input.width } : {}),
    ...(input.cap !== undefined ? { cap: input.cap } : {}),
    ...(input.join !== undefined ? { join: input.join } : {}),
    ...(input.dash !== undefined ? { dash: [...input.dash] } : {}),
    ...(input.dashOffset !== undefined ? { dashOffset: input.dashOffset } : {}),
  }
}

function easingOf(value: unknown): Easing {
  if (Array.isArray(value)) {
    const [x1, y1, x2, y2] = value as number[]
    if (x1! < 0 || x1! > 1 || x2! < 0 || x2! > 1)
      throw new OpError('a cubic bezier easing needs x1 and x2 between 0 and 1')
    return { kind: 'bezier', p1: { x: x1!, y: y1! }, p2: { x: x2!, y: y2! } }
  }
  if (value === undefined || value === 'linear') return { kind: 'linear' }
  if (value === 'hold') return { kind: 'hold' }
  return { kind: 'preset', name: value as EasingPresetName }
}

function checkPathData(d: string): void {
  if (!parsePathData(d)) throw new OpError('d is not SVG path data the editor can read')
}

/** Only the keys whose value is set (the factories read a present `undefined` as a value). */
export function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, field]) => field !== undefined),
  ) as Partial<T>
}

type Fields = Record<string, unknown>
const n = (op: Fields, key: string) => op[key] as number | undefined
const s = (op: Fields, key: string) => op[key] as string | undefined
const ids = (op: Fields) => op.ids as string[]

/** The style and transform fields every add op shares, for a factory. */
function common(op: Fields, transform: Partial<Transform>) {
  return defined({
    name: s(op, 'name'),
    opacity: n(op, 'opacity'),
    ...(op.fill !== undefined ? { fill: paintOf(op.fill) } : {}),
    ...(op.stroke !== undefined ? { stroke: strokeOf(op.stroke, null) } : {}),
    transform: defined({
      ...transform,
      rotation: n(op, 'rotation'),
      scaleX: n(op, 'scaleX'),
      scaleY: n(op, 'scaleY'),
    }),
  })
}

function addNode(
  project: Project,
  op: Fields,
  context: Context,
  make: (id: string) => SceneNode,
): Project {
  const parent = s(op, 'parent')
  if (parent !== undefined) groupOf(project, parent)
  const id = freshId(project, op.id, make('').type)
  const node = make(id)
  context.created.push(id)
  return AddNodeCommand(node, parent ?? null, n(op, 'index') ?? Number.POSITIVE_INFINITY).apply(
    project,
  )
}

/** Points in the parent's space as a polygon's local points, placed at their box. */
function placePoints(points: Vec2[]) {
  // in a loop: a spread of many points overflows the call stack
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of points) {
    ;[minX, maxX] = [Math.min(minX, x), Math.max(maxX, x)]
    ;[minY, maxY] = [Math.min(minY, y), Math.max(maxY, y)]
  }
  return {
    transform: { x: minX, y: minY, anchorX: (maxX - minX) / 2, anchorY: (maxY - minY) / 2 },
    points: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
  }
}

const unchanged = (before: Project, after: Project, why: string): Project => {
  if (after === before) throw new OpError(why)
  return after
}

/** Fields of `update` that each layer type takes. */
const UPDATE_FIELDS: Record<SceneNode['type'], string[]> = {
  rect: ['width', 'height', 'rx', 'ry'],
  image: ['width', 'height', 'href'],
  ellipse: ['rx', 'ry', 'startAngle', 'endAngle', 'arcType'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polygon: ['points', 'closed'],
  text: ['text', 'fontSize', 'fontFamily', 'fontWeight', 'align'],
  path: [],
  shape: ['width', 'height', 'adjust', 'shapeId'],
  group: [],
  foreign: [],
}

/** `Try: {…}`: a correct op for the case an error names, to copy (svg-bones.md, Checks for agents). */
const tryOp = (op: Record<string, unknown>) => ` Try: ${JSON.stringify(op)}`

/** The key op `op` with `fields` in place of its target and property, for a `Try:` example. */
function keyOpExample(op: Fields, fields: Record<string, unknown>): Record<string, unknown> {
  const { node: _node, bone: _bone, ...rest } = op
  return { ...rest, ...fields }
}

/** The example with a number (0) for every key value that is not one, as a rotation takes. */
function numericValues(example: Record<string, unknown>): Record<string, unknown> {
  const number = (value: unknown) => (typeof value === 'number' ? value : 0)
  const keys = Array.isArray(example.keys)
    ? example.keys.map((key) =>
        key && typeof key === 'object' ? { ...key, value: number((key as Fields).value) } : key,
      )
    : example.keys
  return {
    ...example,
    ...('value' in example ? { value: number(example.value) } : {}),
    ...(keys !== undefined ? { keys } : {}),
  }
}

/**
 * The `Try:` for a key op naming a property a bone cannot take: setKeys on its rotation; an
 * op on existing keys (moveKey, removeKeys, removeTrack) on a bone property whose track has
 * the keys it names, or none when no such track exists.
 */
function boneKeyExample(project: Project, op: Fields, bone: string): string {
  if (op.op === 'setKeys')
    return tryOp(numericValues(keyOpExample(op, { bone, property: 'rotation' })))
  const times =
    op.op === 'moveKey' ? [op.time] : op.op === 'removeKeys' ? (op.times as unknown[]) : []
  const property = BONE_PROPERTIES.find((candidate) => {
    const track = trackOf(project, { boneId: bone }, candidate)
    return track && times.every((at) => track.keyframes.some((key) => key.time === at))
  })
  return property ? tryOp(keyOpExample(op, { bone, property })) : ''
}

function keyTarget(project: Project, op: Fields): TrackTarget {
  const node = s(op, 'node')
  const bone = s(op, 'bone')
  if ((node === undefined) === (bone === undefined)) {
    // both: keep the bone when it can take the property; neither: name a layer
    const boneFits =
      bone !== undefined && BONE_PROPERTIES.includes(op.property as AnimatableProperty)
    const target = boneFits ? { bone } : { node: node ?? project.rootIds[0] ?? 'layer' }
    throw new OpError(`give either node or bone (one of them).${tryOp(keyOpExample(op, target))}`)
  }
  if (bone !== undefined) {
    boneOf(project, bone)
    if (!BONE_PROPERTIES.includes(op.property as AnimatableProperty))
      throw new OpError(
        `a bone animates x, y and rotation only, not ${String(op.property)}; to change a part, key its layer.${boneKeyExample(project, op, bone)}`,
      )
    return { boneId: bone }
  }
  nodeOf(project, node!)
  return node!
}

function keyValue(
  project: Project,
  target: TrackTarget,
  property: AnimatableProperty,
  value: unknown,
): KeyframeValue {
  if (property === 'fillColor' || property === 'strokeColor') {
    if (typeof value !== 'string' || !/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value))
      throw new OpError(`${property} keys take a colour #rrggbb or #rrggbbaa`)
    const node = project.nodes[target as string]!
    const solid =
      property === 'fillColor' ? node.fill.kind === 'solid' : node.stroke?.paint.kind === 'solid'
    if (!solid)
      throw new OpError(
        `${property} animates a solid ${property === 'fillColor' ? 'fill' : 'stroke'}; "${node.id}" has none (set one with setStyle first)`,
      )
    return value.toLowerCase()
  }
  if (property === 'pathD') {
    const node = project.nodes[target as string]!
    if (node.type !== 'path')
      throw new OpError(`pathD animates a path; "${node.id}" is a ${node.type}`)
    if (typeof value !== 'string') throw new OpError('pathD keys take path data')
    checkPathData(value)
    if (!arePathDataCompatible([node.d, value]))
      throw new OpError(
        `a pathD key needs the same commands as the path's own d ("${node.d.slice(0, 40)}"), so the shapes can morph`,
      )
    return value
  }
  if (typeof value !== 'number') throw new OpError(`${property} keys take a number`)
  if (property === 'opacity' && (value < 0 || value > 1))
    throw new OpError('opacity keys are between 0 and 1')
  if (property === 'strokeWidth' && value < 0) throw new OpError('strokeWidth keys are 0 or more')
  return value
}

/** transform's fields and the property each one sets */
const TRANSFORM_FIELDS = [
  ['x', 'x'],
  ['dx', 'x'],
  ['y', 'y'],
  ['dy', 'y'],
  ['rotation', 'rotation'],
  ['scaleX', 'scaleX'],
  ['scaleY', 'scaleY'],
] as const satisfies readonly (readonly [string, AnimatableProperty])[]

const trackOf = (project: Project, target: TrackTarget, property: AnimatableProperty) =>
  project.tracks.find((track) => isTrackOf(track, target, property))

function keyAt(project: Project, target: TrackTarget, property: AnimatableProperty, at: number) {
  const track = trackOf(project, target, property)
  const key = track?.keyframes.find((keyframe) => keyframe.time === at)
  if (key) return key
  const times = track?.keyframes.map((keyframe) => keyframe.time) ?? []
  throw new OpError(
    times.length
      ? `no ${property} key at ${at} ms (keys at ${times.join(', ')} ms)`
      : `no ${property} track on this ${typeof target === 'string' ? 'layer' : 'bone'}`,
    'target_not_found',
  )
}

// ── the ops ────────────────────────────────────────────────────────────

type Apply = (project: Project, op: Fields, context: Context) => Project

export const APPLY: Record<SvgOpName, Apply> = {
  addRect: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createRect({
        id,
        ...common(op, { x: n(op, 'x'), y: n(op, 'y') }),
        width: n(op, 'width')!,
        height: n(op, 'height')!,
        ...defined({ rx: n(op, 'rx'), ry: n(op, 'ry') }),
      } as Parameters<typeof createRect>[0]),
    ),
  addEllipse: (project, op, context) => {
    const arc = arcOf(op)
    return addNode(project, op, context, (id) =>
      createEllipse({
        id,
        ...common(op, { x: n(op, 'cx'), y: n(op, 'cy') }),
        rx: n(op, 'rx')!,
        ry: n(op, 'ry')!,
        ...arc,
      } as Parameters<typeof createEllipse>[0]),
    )
  },
  addShape: (project, op, context) =>
    addNode(project, op, context, (id) =>
      shapeFromOp(context.shapes, op, id, common(op, { x: n(op, 'x'), y: n(op, 'y') })),
    ),
  addLine: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createLine({
        id,
        ...common(op, { x: n(op, 'x1'), y: n(op, 'y1') }),
        x2: n(op, 'x2')! - n(op, 'x1')!,
        y2: n(op, 'y2')! - n(op, 'y1')!,
      } as Parameters<typeof createLine>[0]),
    ),
  addPolygon: (project, op, context) => {
    const placed = placePoints(op.points as Vec2[])
    const shared = common(op, placed.transform)
    return addNode(project, op, context, (id) =>
      createPolygon({
        id,
        ...shared,
        points: placed.points,
        closed: (op.closed as boolean | undefined) ?? true,
      } as Parameters<typeof createPolygon>[0]),
    )
  },
  addPath: (project, op, context) => {
    checkPathData(s(op, 'd')!)
    return addNode(project, op, context, (id) =>
      createPath({
        id,
        ...common(op, { x: n(op, 'x') ?? 0, y: n(op, 'y') ?? 0 }),
        d: s(op, 'd')!,
      } as Parameters<typeof createPath>[0]),
    )
  },
  addText: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createText({
        id,
        ...common(op, { x: n(op, 'x'), y: n(op, 'y') }),
        text: s(op, 'text')!,
        ...defined({
          fontSize: n(op, 'fontSize'),
          fontFamily: s(op, 'fontFamily'),
          fontWeight: n(op, 'fontWeight'),
          textAnchor: op.align as 'start' | 'middle' | 'end' | undefined,
        }),
      } as Parameters<typeof createText>[0]),
    ),
  addImage: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createImage({
        id,
        ...common(op, { x: n(op, 'x'), y: n(op, 'y') }),
        href: s(op, 'href')!,
        width: n(op, 'width')!,
        height: n(op, 'height')!,
      } as Parameters<typeof createImage>[0]),
    ),
  addGroup: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createGroup({
        id,
        ...common(op, { x: n(op, 'x') ?? 0, y: n(op, 'y') ?? 0 }),
      } as Parameters<typeof createGroup>[0]),
    ),
  update(project, op, context) {
    const node = nodeOf(project, s(op, 'id')!)
    const allowed = UPDATE_FIELDS[node.type]
    const given = Object.keys(op).filter((key) => key !== 'op' && key !== 'id')
    if (!given.length) throw new OpError('give a field to change')
    const wrong = given.filter((key) => !allowed.includes(key))
    if (wrong.length)
      throw new OpError(
        `${wrong.join(', ')} ${wrong.length === 1 ? 'does' : 'do'} not apply to a ${node.type}${
          allowed.length
            ? ` (its fields: ${allowed.join(', ')})`
            : node.type === 'path'
              ? ' (use setPath)'
              : ''
        }`,
      )
    if (node.type === 'shape') return updateShape(context.shapes, project, node, op)
    const patch: NodePropsPatch = defined({
      width: n(op, 'width'),
      height: n(op, 'height'),
      rx: n(op, 'rx'),
      ry: n(op, 'ry'),
      text: s(op, 'text'),
      fontSize: n(op, 'fontSize'),
      fontFamily: s(op, 'fontFamily'),
      fontWeight: n(op, 'fontWeight'),
      textAnchor: op.align as 'start' | 'middle' | 'end' | undefined,
      href: s(op, 'href'),
      closed: op.closed as boolean | undefined,
    })
    if (node.type === 'ellipse') Object.assign(patch, arcOf(op, node))
    // an ry equal to rx is left out, as the file leaves it out; an absent ry follows rx
    if (node.type === 'rect' && (patch.rx !== undefined || patch.ry !== undefined)) {
      const rx = patch.rx ?? node.rx
      Object.assign(patch, roundedCorners(rx, patch.ry ?? node.ry ?? rx))
    }
    if (node.type === 'line') {
      const x = n(op, 'x1') ?? node.transform.x
      const y = n(op, 'y1') ?? node.transform.y
      patch.transform = { x, y }
      patch.x2 = (n(op, 'x2') ?? node.transform.x + node.x2) - x
      patch.y2 = (n(op, 'y2') ?? node.transform.y + node.y2) - y
    }
    if (node.type === 'polygon' && op.points) {
      // the points are in the parent's space: keep the layer where it is, move its points
      patch.points = (op.points as Vec2[]).map((p) => ({
        x: p.x - node.transform.x,
        y: p.y - node.transform.y,
      }))
    }
    return SetNodePropsCommand([node.id], forAll(patch)).apply(project)
  },
  remove(project, op) {
    nodesOf(project, ids(op))
    return RemoveNodesCommand(ids(op)).apply(project)
  },
  duplicate(project, op, context) {
    const node = nodeOf(project, s(op, 'id')!)
    const id = freshId(project, op.newId, node.type)
    const parentId = findParentId(project, node.id)
    const cloned = cloneSnapshot(
      {
        roots: [node.id],
        nodes: collectSubtrees(project, [node.id]),
        parents: { [node.id]: parentId },
      },
      0,
    )
    const oldRoot = cloned.roots[0]!
    const root = cloned.nodes[oldRoot]!
    const { [oldRoot]: _replaced, ...rest } = cloned.nodes
    const nodes = {
      ...rest,
      [id]: {
        ...root,
        id,
        transform: {
          ...root.transform,
          x: root.transform.x + (n(op, 'dx') ?? 10),
          y: root.transform.y + (n(op, 'dy') ?? 10),
        },
      },
    }
    context.created.push(id)
    return AddSnapshotCommand(
      { roots: [id], nodes, parents: { [id]: parentId } },
      new Map([[id, { parentId, afterId: node.id }]]),
    ).apply(project)
  },
  rename(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    return SetNodePropsCommand([node.id], forAll({ name: s(op, 'name')! })).apply(project)
  },
  setHidden(project, op) {
    nodesOf(project, ids(op))
    return SetNodePropsCommand(ids(op), forAll({ visible: !op.hidden })).apply(project)
  },
  setLocked(project, op) {
    nodesOf(project, ids(op))
    return SetNodePropsCommand(ids(op), forAll({ locked: !!op.locked })).apply(project)
  },
  reorder(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    const to = s(op, 'to')
    const at = n(op, 'index')
    if ((to === undefined) === (at === undefined)) throw new OpError('give either to or index')
    const parentId = findParentId(project, node.id)
    const siblings = parentId
      ? (project.nodes[parentId] as { children: NodeId[] }).children
      : project.rootIds
    const current = siblings.indexOf(node.id)
    const index =
      at ??
      (to === 'front'
        ? siblings.length - 1
        : to === 'back'
          ? 0
          : to === 'forward'
            ? Math.min(siblings.length - 1, current + 1)
            : Math.max(0, current - 1))
    return ReorderCommand(node.id, parentId, index).apply(project)
  },
  group(project, op, context) {
    nodesOf(project, ids(op))
    const id = freshId(project, op.id, 'group')
    const next = GroupCommand(
      ids(op),
      // as the editor's own Group command makes it
      createGroup({ id, name: s(op, 'name') ?? 'Group' }),
    ).apply(project)
    context.created.push(id)
    return unchanged(project, next, 'these layers cannot be grouped (a group with its own layer?)')
  },
  clip(project, op, context) {
    nodesOf(project, ids(op))
    const refusal = clipRefusal(project, ids(op))
    if (refusal) throw new OpError(refusal)
    const id = freshId(project, op.id, 'clip')
    const next = MakeClipCommand(
      ids(op),
      createGroup({ id, name: s(op, 'name') ?? 'Clip group' }),
    ).apply(project)
    context.created.push(id)
    return unchanged(project, next, 'these layers cannot be grouped (a group with its own layer?)')
  },
  releaseClip(project, op) {
    const group = groupOf(project, s(op, 'id')!)
    if (!group.clip) throw new OpError(`"${group.id}" is no clipping group`)
    return ReleaseClipCommand(group.id).apply(project)
  },
  ungroup(project, op) {
    const group = groupOf(project, s(op, 'id')!)
    return UngroupCommand(group.id).apply(project)
  },
  moveInto(project, op) {
    const parent = op.parent as string | null
    if (parent !== null) groupOf(project, parent)
    let next = project
    let index = n(op, 'index')
    for (const node of nodesOf(project, ids(op))) {
      if (parent !== null && Object.hasOwn(collectSubtrees(next, [node.id]), parent))
        throw new OpError(`"${node.id}" cannot go inside itself`)
      next = ReorderCommand(node.id, parent, index ?? Number.POSITIVE_INFINITY).apply(next)
      if (index !== undefined) index += 1
    }
    return next
  },
  setStyle(project, op) {
    if (
      ['fill', 'stroke', 'opacity', 'blur', 'shadow', 'blend', 'markerStart', 'markerEnd'].every(
        (key) => op[key] === undefined,
      )
    )
      throw new OpError('give fill, stroke, opacity, blur, shadow, blend or a marker')
    let next = project
    for (const node of nodesOf(project, ids(op))) {
      const patch: NodePropsPatch = defined({
        opacity: n(op, 'opacity'),
        ...(op.fill !== undefined ? { fill: paintOf(op.fill) } : {}),
        ...(op.stroke !== undefined ? { stroke: strokeOf(op.stroke, node.stroke) } : {}),
      })
      for (const key of ['markerStart', 'markerEnd'] as const) {
        if (op[key] === undefined) continue
        if (!takesMarkers(node))
          throw new OpError(
            `"${node.id}" is a ${node.type}; markers go on lines, paths and polygons`,
          )
        patch[key] = op[key] === 'none' ? undefined : (op[key] as MarkerKind)
      }
      if (op.blend !== undefined)
        patch.blend = op.blend === 'normal' ? undefined : (op.blend as BlendMode)
      if (op.blur !== undefined) patch.blur = clampBlur(n(op, 'blur')!) || undefined
      if (op.shadow !== undefined)
        patch.shadow =
          op.shadow === 'none'
            ? undefined
            : normalizeShadow(op.shadow as Partial<DropShadow>, node.shadow ?? DEFAULT_SHADOW)
      next = SetNodePropsCommand([node.id], forAll(patch)).apply(next)
    }
    return next
  },
  transform(project, op) {
    let next = project
    for (const node of nodesOf(project, ids(op))) {
      // a keyed property shows its keys, never the base value: refuse rather than change nothing
      for (const [field, property] of TRANSFORM_FIELDS)
        if (op[field] !== undefined && trackOf(project, node.id, property)?.keyframes.length)
          throw new OpError(
            `"${node.id}" has ${property} keys, so a transform would not show; change them with setKeys {node:"${node.id}", property:"${property}", keys:[…]} (or removeTrack, then transform)`,
          )
      // the anchor first, moved as the Properties panel moves it: the layer stays in place
      const t = compensateTransformForAnchor(
        node.transform,
        n(op, 'ax') ?? node.transform.anchorX,
        n(op, 'ay') ?? node.transform.anchorY,
      )
      const patch: Partial<Transform> = defined({
        x: (n(op, 'x') ?? t.x) + (n(op, 'dx') ?? 0),
        y: (n(op, 'y') ?? t.y) + (n(op, 'dy') ?? 0),
        rotation: n(op, 'rotation'),
        scaleX: n(op, 'scaleX'),
        scaleY: n(op, 'scaleY'),
        anchorX: t.anchorX,
        anchorY: t.anchorY,
      })
      next = SetNodePropsCommand([node.id], forAll({ transform: patch })).apply(next)
    }
    return next
  },
  align(project, op) {
    nodesOf(project, ids(op))
    return alignNodes(project, ids(op), op.to as AlignMode)
  },
  distribute(project, op) {
    nodesOf(project, ids(op))
    return distributeNodes(project, ids(op), op.axis as 'horizontal' | 'vertical')
  },
  setPath(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    if (node.type !== 'path')
      throw new OpError(`"${node.id}" is a ${node.type}; turn it into a path with toPath first`)
    checkPathData(s(op, 'd')!)
    return SetNodePropsCommand([node.id], forAll({ d: s(op, 'd')! })).apply(project)
  },
  toPath(project, op) {
    const wrong = nodesOf(project, ids(op)).filter((node) => !isConvertibleToPath(node))
    if (wrong.length)
      throw new OpError(
        `only rectangles, ellipses, lines, polygons and gallery shapes become paths; ${wrong
          .map((node) => `"${node.id}" is a ${node.type}`)
          .join(', ')}`,
      )
    return ConvertToPathCommand(project, ids(op))!.apply(project)
  },
  reversePath: (project, op) => reversePathsOp(project, ids(op)),
  simplifyPath: (project, op) => simplifyPathsOp(project, ids(op), n(op, 'tolerance')),
  breakPath: (project, op) =>
    breakPathOp(project, s(op, 'id')!, op as unknown as { subpath: number; index: number }),
  joinPath: (project, op) =>
    joinPathOp(project, s(op, 'id')!, op.from as AnchorRef, op.to as AnchorRef),
  offsetPath(project, op, context) {
    if (!context.clip) throw new OpError('offsetPath needs the async batch runner')
    return offsetPaths(project, ids(op), n(op, 'distance')!, context.clip)
  },
  traceImage: traceImageOp,
  boolean(project, op, context) {
    nodesOf(project, ids(op))
    if (new Set(ids(op)).size !== ids(op).length) throw new OpError('ids repeat a shape')
    if (!context.clip) throw new OpError('the boolean op needs the async batch runner')
    const id = freshId(project, op.id, 'path')
    context.created.push(id)
    return booleanShapes(
      project,
      ids(op),
      op.mode as (typeof BOOLEAN_MODES)[number],
      context.clip,
      {
        id,
        ...defined({ name: s(op, 'name') }),
      },
    )
  },
  setTiming(project, op) {
    if (op.duration === undefined && op.fps === undefined && op.loop === undefined)
      throw new OpError('give duration, fps or loop')
    return SetProjectTimingCommand(
      defined({
        duration: n(op, 'duration'),
        fps: n(op, 'fps'),
        loop: op.loop as boolean | undefined,
      }),
    ).apply(project)
  },
  setKeys(project, op, context) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const chain =
      typeof target !== 'string' && prop === 'rotation'
        ? validIk(project).find((constraint) => constraint.boneIds.includes(target.boneId))
        : undefined
    if (chain) {
      const goal = project.bones![chain.targetId]!
      context.warnings.push({
        code: 'ik_ignores_keys',
        message: `the IK "${chain.id}" solves ${chain.boneIds.join(' and ')}, so these rotation keys are ignored while it is on: move the limb by keying its target "${goal.id}".${tryOp({ op: 'setKeys', bone: goal.id, property: 'x', keys: [{ time: 0, value: Math.round(goal.x * 100) / 100 }] })}`,
      })
    }
    let next = project
    for (const key of op.keys as { time: number; value: unknown; easing?: unknown }[]) {
      if (key.time > project.duration)
        throw new OpError(
          `a key at ${key.time} ms is past the duration (${project.duration} ms); lengthen it with setTiming first.${tryOp({ op: 'setTiming', duration: Math.ceil((op.keys as { time: number }[]).reduce((most, k) => Math.max(most, k.time), 0)) })}`,
          'out_of_range',
          { valid_range: [0, project.duration] },
        )
      const value = keyValue(next, target, prop, key.value)
      next = SetKeyframeCommand(target, prop, key.time, value).apply(next)
      const keyframe = keyAt(next, target, prop, key.time)
      next = SetKeyframeEasingCommand([keyframe.id], easingOf(key.easing)).apply(next)
    }
    return next
  },
  moveKey(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const key = keyAt(project, target, prop, n(op, 'time')!)
    const to = n(op, 'to')!
    if (to > project.duration)
      throw new OpError(`${to} ms is past the duration (${project.duration} ms)`, 'out_of_range', {
        valid_range: [0, project.duration],
      })
    return MoveKeyframesCommand([key.id], to - key.time).apply(project)
  },
  removeKeys(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const keys = (op.times as number[]).map((at) => keyAt(project, target, prop, at).id)
    return RemoveKeyframesCommand(keys).apply(project)
  },
  removeTrack(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const track = trackOf(project, target, prop)
    if (!track) throw new OpError(`no ${prop} track to remove`, 'target_not_found')
    return { ...project, tracks: project.tracks.filter((candidate) => candidate !== track) }
  },
  addBone(project, op, context) {
    const parent = s(op, 'parent')
    if (parent !== undefined) boneOf(project, parent)
    const id = freshId(project, op.id, 'bone')
    const from = op.from as Vec2
    const to = (op.to as Vec2 | undefined) ?? from
    const count = Object.keys(project.bones ?? {}).length
    context.created.push(id)
    return addBone(project, {
      id,
      name: s(op, 'name') ?? `Bone ${count + 1}`,
      parentId: parent ?? null,
      from: { x: from.x, y: from.y },
      to: { x: to.x, y: to.y },
    })
  },
  setBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    let next = project
    if (op.name !== undefined) next = renameBone(next, bone.id, s(op, 'name')!)
    const patch = defined({
      x: n(op, 'x'),
      y: n(op, 'y'),
      rotation: n(op, 'rotation'),
      length: n(op, 'length'),
    })
    if (Object.keys(patch).length)
      next = setBoneSetup(next, bone.id, patch, { carry: op.carry !== false })
    return next
  },
  removeBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    return removeBone(project, bone.id)
  },
  reparentBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    const parent = op.parent as BoneId | null
    if (parent !== null) {
      boneOf(project, parent)
      if (parent === bone.id || isBoneDescendant(project, parent, bone.id))
        throw new OpError(
          `"${parent}" is "${bone.id}" or under it; a bone cannot go under itself.${tryOp({ op: 'reparentBone', id: bone.id, parent: null })}`,
        )
    }
    return reparentBone(project, bone.id, parent)
  },
  attach(project, op) {
    nodesOf(project, ids(op))
    const bone = boneOf(project, s(op, 'bone')!)
    return attachNodes(project, ids(op), bone.id)
  },
  detach(project, op) {
    nodesOf(project, ids(op))
    return detachNodes(project, ids(op))
  },
  addIk(project, op, context) {
    const bone = boneOf(project, s(op, 'bone')!)
    const taken = usedIds(project)
    const id = freshId(project, op.id, 'ik', taken)
    taken.add(id)
    const targetId = freshId(project, op.target, 'target', taken)
    const next = addIk(project, {
      id,
      targetId,
      boneId: bone.id,
      ...(op.oneBone === true ? { oneBone: true } : {}),
    })
    if (next === project) {
      const parentId = op.oneBone === true ? null : bone.parentId
      const existing = (project.ik ?? []).find((constraint) =>
        constraint.boneIds.some((id) => id === bone.id || id === parentId),
      )
      throw new OpError(
        `"${bone.id}" or its parent already has IK${existing ? ` ("${existing.id}", target "${existing.targetId}": key that target to move the limb)` : ''}; remove that constraint first.${tryOp({ op: 'removeIk', id: existing?.id ?? 'ik' })}`,
      )
    }
    context.created.push(id, targetId)
    const chain = next.ik!.find((constraint) => constraint.id === id)!.boneIds
    const ignored = chain.filter(
      (boneId) => trackOf(next, { boneId }, 'rotation')?.keyframes.length,
    )
    if (ignored.length)
      context.warnings.push({
        code: 'ik_ignores_keys',
        message: `the IK solves ${chain.join(' and ')}, so their rotation keys are ignored while it is on: ${ignored.map((b) => `${b} rotation`).join(', ')} (kept; removeIk brings them back, removeTrack drops them)`,
      })
    return next
  },
  removeIk(project, op) {
    return removeIk(project, ikOf(project, s(op, 'id')!).id)
  },
  flipBend(project, op) {
    const ik = ikOf(project, s(op, 'id')!)
    if (ik.boneIds.length !== 2) throw new OpError('only a two-bone limb has a bend to flip')
    return flipIkBend(project, ik.id)
  },
  setArtboard(project, op) {
    if (op.width === undefined && op.height === undefined && op.background === undefined)
      throw new OpError('give width, height or background')
    return {
      ...project,
      ...defined({
        width: n(op, 'width'),
        height: n(op, 'height'),
        background: s(op, 'background')?.toLowerCase(),
      }),
    }
  },
  setDocumentInfo: (project, op) => setInfo(project, op),
  importLottie: importLottieOp,
  ...ASSET_APPLY,
}
