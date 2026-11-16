// SPDX-License-Identifier: Apache-2.0
// Which colours name a swatch, and recolouring them (docs/spec/svg-asset-library.md, 12).
// Pure: the recolour rule itself is `recolourSwatch` in @gladoffice/ui/swatches.
import { swatchColor } from '@gladoffice/ui/swatches'
import {
  SWATCH_ATTR,
  type AnimTrack,
  type Paint,
  type Project,
  type SceneNode,
  type Swatch,
} from './types'

/** A reference's colour before and after, lower case. */
interface Change {
  from: string
  to: string
}

const lower = (color: string) => color.toLowerCase()

/** Every reference (`id`, `id.tone`) whose colour differs between the two lists. */
function changedRefs(before: readonly Swatch[], after: readonly Swatch[]): Map<string, Change> {
  const changes = new Map<string, Change>()
  const note = (ref: string, from: string | undefined, to: string | undefined) => {
    if (from && to && lower(from) !== lower(to)) changes.set(ref, { from: lower(from), to })
  }
  for (const next of after) {
    const previous = before.find((swatch) => swatch.id === next.id)
    if (!previous) continue
    note(next.id, previous.color, next.color)
    for (const [tone, color] of Object.entries(next.tones ?? {}))
      note(`${next.id}.${tone}`, previous.tones?.[tone], color)
  }
  return changes
}

/** The colour a solid value takes: the first change whose old colour it shows. */
function follow(color: string, candidates: (Change | undefined)[]): string {
  const match = candidates.find((change) => change && change.from === lower(color))
  return match ? match.to : color
}

function recolourPaint(
  paint: Paint,
  candidates: (Change | undefined)[],
  changes: Map<string, Change>,
): Paint {
  if (paint.kind === 'solid') {
    const color = follow(paint.color, candidates)
    return color === paint.color ? paint : { kind: 'solid', color }
  }
  if (paint.kind !== 'linear-gradient') return paint
  let changed = false
  const stops = paint.stops.map((stop) => {
    const change = stop.swatch ? changes.get(stop.swatch) : undefined
    if (!change) return stop
    changed = true
    return { ...stop, color: change.to }
  })
  return changed ? { ...paint, stops } : paint
}

/** The changes an element's fill and its stroke follow (section 1: a stroke may be the outline). */
function candidatesOf(node: SceneNode, changes: Map<string, Change>) {
  const ref = node.attrs?.[SWATCH_ATTR]
  const own = ref ? changes.get(ref) : undefined
  return {
    fill: [own],
    stroke: [own, ref && ref.split('.')[0] !== 'outline' ? changes.get('outline') : undefined],
  }
}

function recolourNode(node: SceneNode, changes: Map<string, Change>): SceneNode {
  const { fill, stroke } = candidatesOf(node, changes)
  const nextFill = recolourPaint(node.fill, fill, changes)
  const nextStrokePaint = node.stroke ? recolourPaint(node.stroke.paint, stroke, changes) : null
  if (nextFill === node.fill && (!node.stroke || nextStrokePaint === node.stroke.paint)) return node
  return {
    ...node,
    fill: nextFill,
    stroke: node.stroke ? { ...node.stroke, paint: nextStrokePaint! } : null,
  }
}

function recolourTrack(
  track: AnimTrack,
  nodes: Project['nodes'],
  changes: Map<string, Change>,
): AnimTrack {
  const node = nodes[track.nodeId]
  if (!node || (track.property !== 'fillColor' && track.property !== 'strokeColor')) return track
  const candidates = candidatesOf(node, changes)[track.property === 'fillColor' ? 'fill' : 'stroke']
  let changed = false
  const keyframes = track.keyframes.map((keyframe) => {
    if (typeof keyframe.value !== 'string') return keyframe
    const value = follow(keyframe.value, candidates)
    if (value === keyframe.value) return keyframe
    changed = true
    return { ...keyframe, value }
  })
  return changed ? { ...track, keyframes } : track
}

/**
 * The project with `after` as its swatches and every fill, stroke, gradient stop and colour
 * keyframe that names a changed swatch or tone recoloured with it.
 */
export function recolourUses(project: Project, after: Swatch[]): Project {
  const changes = changedRefs(project.swatches ?? [], after)
  if (changes.size === 0) return { ...project, swatches: after }
  let nodesChanged = false
  const nodes = { ...project.nodes }
  for (const node of Object.values(project.nodes)) {
    const next = recolourNode(node, changes)
    if (next === node) continue
    nodes[node.id] = next
    nodesChanged = true
  }
  let tracksChanged = false
  const tracks = project.tracks.map((track) => {
    const next = recolourTrack(track, project.nodes, changes)
    if (next !== track) tracksChanged = true
    return next
  })
  return {
    ...project,
    swatches: after,
    ...(nodesChanged ? { nodes } : {}),
    ...(tracksChanged ? { tracks } : {}),
  }
}

const solidColor = (paint: Paint | undefined) =>
  paint?.kind === 'solid' ? lower(paint.color) : null

/** Gradient stops whose colour no longer equals their swatch lose the reference. */
function checkStops(paint: Paint, swatches: readonly Swatch[]): Paint {
  if (paint.kind !== 'linear-gradient') return paint
  let changed = false
  const stops = paint.stops.map((stop) => {
    if (!stop.swatch) return stop
    const color = swatchColor(swatches, stop.swatch)
    if (color && lower(color) === lower(stop.color)) return stop
    changed = true
    const { swatch: _dropped, ...rest } = stop
    return rest
  })
  return changed ? { ...paint, stops } : paint
}

/**
 * A node after a colour set by hand: the paint that showed its swatch's colour and now shows
 * another drops the node's `data-gladoffice-swatch`; a gradient stop set to another colour
 * drops its own reference (section 12).
 */
export function keepSwatchRefs(
  swatches: readonly Swatch[] | undefined,
  before: SceneNode,
  after: SceneNode,
): SceneNode {
  if (!swatches?.length || before === after) return after
  let node = after
  if (after.fill !== before.fill) node = { ...node, fill: checkStops(after.fill, swatches) }
  if (after.stroke && after.stroke.paint !== before.stroke?.paint)
    node = { ...node, stroke: { ...after.stroke, paint: checkStops(after.stroke.paint, swatches) } }
  const ref = before.attrs?.[SWATCH_ATTR]
  const color = ref ? swatchColor(swatches, ref) : null
  if (!ref || !color || node.attrs?.[SWATCH_ATTR] !== ref) return node
  const leaves = (from: Paint | undefined, to: Paint | undefined) =>
    from !== to &&
    to !== undefined &&
    solidColor(from) === lower(color) &&
    solidColor(to) !== lower(color)
  if (!leaves(before.fill, after.fill) && !leaves(before.stroke?.paint, after.stroke?.paint))
    return node
  const { [SWATCH_ATTR]: _dropped, ...attrs } = node.attrs
  return { ...node, attrs }
}
