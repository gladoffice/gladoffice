// SPDX-License-Identifier: Apache-2.0
/**
 * `describeSvg` (docs/spec/svg-editor.md, AI: Reading): a compact outline of a drawing for
 * a model, as JSON with the same field names the ops take: the artboard, the layer tree,
 * bones, IK and the tracks, with the selection and playhead in the app. Numbers are
 * rounded to 2 decimals, defaults (a new layer's name too) are left out, and long path data
 * is cut (its length stated) unless the layer is asked for by id.
 */
import { didYouMean } from '@gladoffice/platform/op-catalog'
import { orderedBoneIds, poseAt, stretchOf, validIk } from '../bones/pose'
import { displayProjectAt } from '../engine/apply'
import { autoRigNames } from '../library/auto-rig'
import { motionsFor } from '../library/motion'
import { isPartialEllipse } from '../model/arc'
import { artboardsOf } from '../model/artboards'
import { CHECKS_LISTED, checkAnimation, easingOp } from './animation-check'
import {
  WEB_ADDRESS,
  type KeyframeValue,
  type NodeId,
  type Paint,
  type Project,
  type SceneNode,
  type Stroke,
} from '../model/types'

export interface DescribeOptions {
  /** only these layers (with their contents) and their tracks, path data in full */
  ids?: string[]
  /** the values at this time (ms) instead of the base values */
  time?: number
  /** the app's selection: layers, or one bone */
  selection?: { layers: string[]; bone: string | null }
  /** the app's playhead (ms) */
  playhead?: number
}

/** Path data longer than this is cut unless its layer is asked for by id. */
export const PATH_CHARS = 120
/** Picture data is always cut to this (a model cannot use it). */
const HREF_CHARS = 48

type Json = Record<string, unknown>

const r = (value: number) => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

function paintOut(paint: Paint): unknown {
  if (paint.kind === 'none') return 'none'
  if (paint.kind === 'solid') return paint.color
  const point = (p: { x: number; y: number }) => ({ x: r(p.x), y: r(p.y) })
  const stops = paint.stops.map((stop) => ({
    offset: r(stop.offset),
    color: stop.color,
    ...(stop.opacity === 1 ? {} : { opacity: r(stop.opacity) }),
  }))
  if (paint.kind === 'radial-gradient')
    return {
      type: 'radial',
      center: point(paint.center),
      radius: r(paint.radius),
      ...(paint.focal ? { focal: point(paint.focal) } : {}),
      stops,
    }
  return { from: point(paint.from), to: point(paint.to), stops }
}

function strokeOut(stroke: Stroke): Json {
  return {
    paint: paintOut(stroke.paint),
    width: r(stroke.width),
    ...(stroke.cap === 'butt' ? {} : { cap: stroke.cap }),
    ...(stroke.join === 'miter' ? {} : { join: stroke.join }),
    ...(stroke.dash.length ? { dash: stroke.dash.map(r) } : {}),
    ...(stroke.dashOffset ? { dashOffset: r(stroke.dashOffset) } : {}),
  }
}

/** Kept attributes that change how a layer draws, which the model does not hold. */
const KEPT_ATTRIBUTES = ['filter', 'clip-path', 'mask']

/** Blur and shadow (docs/spec/svg-effects.md), and the kept filter, clip and mask. */
function effectsOut(node: SceneNode): Json {
  const kept = KEPT_ATTRIBUTES.filter((name) => node.attrs?.[name] !== undefined)
  const shadow = node.shadow
  return {
    ...(node.blur ? { blur: r(node.blur) } : {}),
    ...(shadow
      ? {
          shadow: {
            x: r(shadow.x),
            y: r(shadow.y),
            blur: r(shadow.blur),
            color: shadow.color,
            opacity: r(shadow.opacity),
          },
        }
      : {}),
    ...(node.blend ? { blend: node.blend } : {}),
    ...(node.markerStart ? { markerStart: node.markerStart } : {}),
    ...(node.markerEnd ? { markerEnd: node.markerEnd } : {}),
    ...(kept.length ? { kept } : {}),
  }
}

/** Long text cut to `limit` characters with its full length stated beside it. */
function cut(key: string, value: string, limit: number): Json {
  return value.length > limit
    ? { [key]: `${value.slice(0, limit)}…`, [`${key}Length`]: value.length }
    : { [key]: value }
}

/** The names the editor gives new layers, left out of the outline. */
const DEFAULT_NAMES: Record<SceneNode['type'], string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  polygon: 'Polygon',
  path: 'Path',
  shape: 'Shape',
  text: 'Text',
  image: 'Image',
  group: 'Group',
  foreign: 'Foreign',
}

/** Where a layer turns by default: a rectangle's or image's centre, else its origin. */
function defaultAnchor(node: SceneNode): { x: number; y: number } {
  return node.type === 'rect' || node.type === 'image' || node.type === 'shape'
    ? { x: node.width / 2, y: node.height / 2 }
    : { x: 0, y: 0 }
}

function geometry(node: SceneNode, full: boolean): Json {
  const { x, y } = node.transform
  switch (node.type) {
    case 'rect':
      return {
        x: r(x),
        y: r(y),
        width: r(node.width),
        height: r(node.height),
        ...(node.rx ? { rx: r(node.rx) } : {}),
        ...(node.ry !== undefined && node.ry !== node.rx ? { ry: r(node.ry) } : {}),
      }
    case 'image':
      return {
        x: r(x),
        y: r(y),
        width: r(node.width),
        height: r(node.height),
        ...cut('href', node.href || (node.attrs?.[WEB_ADDRESS] ?? ''), HREF_CHARS),
      }
    case 'ellipse':
      return {
        cx: r(x),
        cy: r(y),
        rx: r(node.rx),
        ry: r(node.ry),
        ...(isPartialEllipse(node)
          ? {
              startAngle: r(node.startAngle),
              endAngle: r(node.endAngle),
              arcType: node.arcType ?? 'slice',
            }
          : {}),
      }
    case 'line':
      return { x1: r(x), y1: r(y), x2: r(x + node.x2), y2: r(y + node.y2) }
    case 'polygon':
      return {
        points: node.points.map((p) => ({ x: r(x + p.x), y: r(y + p.y) })),
        ...(node.closed ? {} : { closed: false }),
      }
    case 'path':
      return {
        ...(x || y ? { x: r(x), y: r(y) } : {}),
        ...cut('d', node.d, full ? Infinity : PATH_CHARS),
      }
    case 'text':
      return {
        text: node.text,
        x: r(x),
        y: r(y),
        fontSize: r(node.fontSize),
        fontFamily: node.fontFamily,
        ...(node.fontWeight === 400 ? {} : { fontWeight: node.fontWeight }),
        ...(node.textAnchor === 'start' ? {} : { align: node.textAnchor }),
      }
    case 'shape':
      // a gallery shape: its parameters, not its outline (docs/spec/svg-editor.md, Basic shapes)
      return {
        shapeId: node.shapeId,
        x: r(x),
        y: r(y),
        width: r(node.width),
        height: r(node.height),
        ...(node.adjust ? { adjust: node.adjust } : {}),
      }
    case 'group':
      return x || y ? { x: r(x), y: r(y) } : {}
    case 'foreign':
      return {
        tag: node.tag,
        ...(node.bbox
          ? {
              box: {
                x: r(node.bbox.x),
                y: r(node.bbox.y),
                width: r(node.bbox.width),
                height: r(node.bbox.height),
              },
            }
          : {}),
        ...(x || y ? { x: r(x), y: r(y) } : {}),
      }
  }
}

function nodeOut(project: Project, id: NodeId, full: Set<NodeId>, seen: Set<NodeId>): Json | null {
  const node = project.nodes[id]
  if (!node || seen.has(id)) return null
  seen.add(id)
  const t = node.transform
  const anchor = defaultAnchor(node)
  const style: Json = {}
  // a group's own paint only reaches children that set none, and the editor's set theirs
  if (
    node.type !== 'group' &&
    node.type !== 'foreign' &&
    !(node.type === 'line' && node.fill.kind === 'none')
  )
    style.fill = paintOut(node.fill)
  if (node.stroke) style.stroke = strokeOut(node.stroke)
  const out: Json = {
    id: node.id,
    type: node.type,
    ...(node.name === DEFAULT_NAMES[node.type] ? {} : { name: node.name }),
    ...geometry(node, full.has(id)),
    ...style,
    ...(node.opacity === 1 ? {} : { opacity: r(node.opacity) }),
    ...(t.rotation ? { rotation: r(t.rotation) } : {}),
    ...(t.scaleX === 1 ? {} : { scaleX: r(t.scaleX) }),
    ...(t.scaleY === 1 ? {} : { scaleY: r(t.scaleY) }),
    ...(t.skewX ? { skewX: r(t.skewX) } : {}),
    ...(Math.abs(t.anchorX - anchor.x) > 1e-6 || Math.abs(t.anchorY - anchor.y) > 1e-6
      ? { ax: r(t.anchorX), ay: r(t.anchorY) }
      : {}),
    ...(node.visible ? {} : { hidden: true }),
    ...(node.locked ? { locked: true } : {}),
    ...(node.boneId ? { bone: node.boneId } : {}),
    ...(node.type === 'path' && node.bendBoneIds ? { bendWith: node.bendBoneIds } : {}),
    ...effectsOut(node),
    ...(node.type === 'group' && node.clip ? { clip: true } : {}),
    ...(node.type === 'group' && node.mask ? { mask: node.mask } : {}),
  }
  if (node.type === 'group') {
    const children = node.children
      .map((child) => nodeOut(project, child, full, seen))
      .filter((child): child is Json => child !== null)
    if (children.length) out.children = children
  }
  return out
}

function valueOut(value: KeyframeValue, full: boolean): unknown {
  if (typeof value === 'number') return r(value)
  return value.length > PATH_CHARS && !full
    ? `${value.slice(0, PATH_CHARS)}… (${value.length} chars)`
    : value
}

/** The layers' ids under (and including) `ids`. */
function subtree(project: Project, ids: NodeId[]): Set<NodeId> {
  const out = new Set<NodeId>()
  const visit = (id: NodeId) => {
    const node = project.nodes[id]
    if (!node || out.has(id)) return
    out.add(id)
    if (node.type === 'group') node.children.forEach(visit)
  }
  ids.forEach(visit)
  return out
}

/**
 * The next step of a half-made rig (svg-bones.md, Checks for agents): layers named for the
 * standard rig, bones with no part
 * attached, or IK whose targets have no keys. Null otherwise.
 */
function rigHint(project: Project): string | null {
  const bones = orderedBoneIds(project)
  if (bones.length === 0)
    return autoRigNames(project).missing.length === 0
      ? 'the layers are named for the standard rig: {"op":"autoRig"} makes its bones and IK, then applyMotion walks it'
      : null
  if (!Object.values(project.nodes).some((node) => node.boneId)) {
    const layer = project.rootIds.find((id) => project.nodes[id]) ?? 'layer'
    const bone = bones.find((id) => project.bones![id]!.length > 0) ?? bones[0]
    return `no layer is attached to a bone yet, so the bones move nothing: attach the parts, e.g. ${JSON.stringify({ op: 'attach', ids: [layer], bone })}`
  }
  const chains = validIk(project)
  const keyed = new Set(project.tracks.filter((t) => t.keyframes.length).map((t) => t.boneId))
  if (chains.length === 0 || chains.some((constraint) => keyed.has(constraint.targetId)))
    return null
  const target = project.bones![chains[0]!.targetId]!
  const keys = [
    { time: 0, value: r(target.x) },
    { time: Math.min(500, project.duration), value: r(target.x + 40) },
  ]
  return `the IK targets have no keys: key a target to move its limb, e.g. ${JSON.stringify({ op: 'setKeys', bone: target.id, property: 'x', keys })}`
}

/** Thrown for an id the document does not have; the message names the nearest one. */
export class UnknownIdError extends Error {}

/** The outline as a JSON object (see `describeSvg` for its text). */
export function describeSvgObject(project: Project, options: DescribeOptions = {}): Json {
  const asked = options.ids
  if (asked) {
    for (const id of asked)
      if (!project.nodes[id]) {
        const guess = didYouMean(id, Object.keys(project.nodes))
        throw new UnknownIdError(`no layer "${id}"${guess ? ` (did you mean "${guess}"?)` : ''}`)
      }
  }
  const shown = options.time === undefined ? project : displayProjectAt(project, options.time)
  const full = new Set(asked ?? [])
  const inside = asked ? subtree(project, asked) : null
  const seen = new Set<NodeId>()
  // asked layers that sit inside another asked layer come with it
  const roots = asked
    ? asked.filter(
        (id) =>
          ![
            ...subtree(
              project,
              asked.filter((other) => other !== id),
            ),
          ].includes(id),
      )
    : project.rootIds
  const layers = roots
    .map((id) => nodeOut(shown, id, full, seen))
    .filter((node): node is Json => node !== null)

  const boards = artboardsOf(shown)
  const out: Json = {
    artboard: {
      width: r(project.width),
      height: r(project.height),
      background: project.background,
      fps: project.fps,
      duration: r(project.duration),
      ...(project.loop === false ? { loop: false } : {}),
    },
    ...(options.time === undefined ? {} : { at: r(options.time) }),
    layers,
    // each exports as a file of its own (svg-editor.md, Artboards)
    ...(boards.length && !asked
      ? {
          artboards: boards.map(({ id, name, x, y, width, height }) => ({
            id,
            name,
            x: r(x),
            y: r(y),
            width: r(width),
            height: r(height),
          })),
        }
      : {}),
    // the drawing's Info (svg-editor.md, File format, Info)
    ...(project.info ? { info: project.info as Json } : {}),
  }

  const bones = project.bones ?? {}
  if (Object.keys(bones).length) {
    const pose = options.time === undefined ? null : poseAt(project, options.time)
    const order = orderedBoneIds(project)
    const boneOut = (id: string): Json => {
      const bone = bones[id]!
      const local = pose?.[id] ?? bone
      const stretch = stretchOf(pose?.[id])
      const children = order.filter((child) => bones[child]!.parentId === id)
      return {
        id,
        name: bone.name,
        x: r(local.x),
        y: r(local.y),
        ...(local.rotation ? { rotation: r(local.rotation) } : {}),
        ...(stretch === 1 ? {} : { scaleX: r(stretch) }),
        ...(bone.length ? { length: r(bone.length) } : {}),
        ...(children.length ? { children: children.map(boneOut) } : {}),
      }
    }
    out.bones = order.filter((id) => !bones[bones[id]!.parentId ?? '']).map(boneOut)
  }
  // what applyMotion and setSwatch take, from an opened library asset
  const motions = motionsFor(project)
  if (motions.length) out.motions = motions.map((entry) => entry.id)
  if (project.swatches?.length) out.swatches = project.swatches
  if (project.ik?.length)
    out.ik = project.ik.map((constraint) => ({
      id: constraint.id,
      name: constraint.name,
      bones: constraint.boneIds,
      target: constraint.targetId,
      ...(constraint.boneIds.length === 2 ? { bend: constraint.bend } : {}),
      ...(constraint.mix === undefined ? {} : { mix: constraint.mix }),
      ...(constraint.softness === undefined ? {} : { softness: constraint.softness }),
    }))

  const tracks = project.tracks
    .filter((track) => track.keyframes.length)
    .filter((track) => !inside || (track.boneId === undefined && inside.has(track.nodeId)))
    .map((track) => ({
      ...(track.boneId === undefined ? { node: track.nodeId } : { bone: track.boneId }),
      property: track.property,
      keys: track.keyframes.map((key) => {
        const easing = easingOp(key.easing)
        const value = valueOut(key.value, full.has(track.nodeId))
        return easing === undefined ? [r(key.time), value] : [r(key.time), value, easing]
      }),
    }))
  if (tracks.length) out.tracks = tracks

  if (!asked) {
    const checks = checkAnimation(project)
    if (checks.length) out.checks = checks.slice(0, CHECKS_LISTED)
    if (checks.length > CHECKS_LISTED) out.checksMore = checks.length - CHECKS_LISTED
    const hint = rigHint(project)
    if (hint) out.hint = hint
  }

  if (options.selection) {
    const { layers: selected, bone } = options.selection
    if (bone) out.selection = { bone }
    else if (selected.length) out.selection = { layers: selected }
  }
  if (options.playhead !== undefined) out.playhead = r(options.playhead)
  return out
}

/**
 * The outline as compact JSON text. Keys of a track are `[time, value, easing?]` (no
 * easing: linear). Throws `UnknownIdError` for an id the document does not have.
 */
export function describeSvg(project: Project, options: DescribeOptions = {}): string {
  return JSON.stringify(describeSvgObject(project, options))
}
