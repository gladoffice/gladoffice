// SPDX-License-Identifier: Apache-2.0
// The standard humanoid rig for a drawing whose layers are named for its bones
// (docs/spec/svg-bones.md, Rig by layer names): the joints are read off the parts' boxes and
// `rigAsset` builds the bones, attachments and IK as it does for an opened library asset.
// Pure.
import { getNodeWorldBBox, parentIndex, unionBBoxes, type BBox } from '../model/geometry'
import type { NodeId, Project, Vec2 } from '../model/types'
import type { Command } from '../store/commands'
import { rigAsset, type AssetMetadata } from './asset-import'
import { RIGS } from './index'

const RIG = 'humanoid-v1'

/** a forearm drawn with its hand is common, and no motion plants a hand */
const OPTIONAL = new Set(['hand-l', 'hand-r'])

/** The parts a drawing must have, in the rig's order. */
const NEEDED = Object.entries(RIGS[RIG]!.bones)
  .filter(([id, bone]) => bone.parts && !OPTIONAL.has(id))
  .map(([id]) => id)

/** `Upper Arm_Left`, `upper-arm.L` and `upper-arm-l` are one bone. */
function boneNamed(name: string): string | null {
  const id = name
    .trim()
    .toLowerCase()
    .replace(/[\s_.-]+/g, '-')
    .replace(/-(left|right)$/, (_, side: string) => `-${side[0]}`)
  return Object.hasOwn(RIGS[RIG]!.bones, id) && id !== 'root' ? id : null
}

/**
 * The layers of each bone. A named group that holds another bone's layers (a forearm inside
 * its upper arm) is not attached itself: the inner ones would move twice. Its other children
 * are, so the draw order stays.
 */
function namedParts(project: Project): Map<string, NodeId[]> {
  const parts = new Map<string, NodeId[]>()
  const holdsOther = (id: NodeId, bone: string | null): boolean => {
    const node = project.nodes[id]
    return (
      node?.type === 'group' &&
      node.children.some((child) => {
        const named = boneNamed(project.nodes[child]?.name ?? '')
        return (named !== null && named !== bone) || holdsOther(child, bone)
      })
    )
  }
  const visit = (id: NodeId, outer: string | null) => {
    const node = project.nodes[id]
    if (!node) return
    const bone = boneNamed(node.name) ?? outer
    if (node.type === 'group' && holdsOther(id, bone))
      for (const child of node.children) visit(child, bone)
    else if (bone) parts.set(bone, [...(parts.get(bone) ?? []), id])
  }
  for (const id of project.rootIds) visit(id, null)
  return parts
}

/** The bones the drawing's layers name and the needed ones they miss. */
export function autoRigNames(project: Project): { found: string[]; missing: string[] } {
  const parts = namedParts(project)
  return { found: [...parts.keys()], missing: NEEDED.filter((id) => !parts.has(id)) }
}

const centre = (box: BBox): Vec2 => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** The middle of where two parts overlap, or of the gap between them. */
function joint(a: BBox, b: BBox): Vec2 {
  const middle = (from: number, size: number, from2: number, size2: number) =>
    (Math.max(from, from2) + Math.min(from + size, from2 + size2)) / 2
  return {
    x: middle(a.x, a.width, b.x, b.width),
    y: middle(a.y, a.height, b.y, b.height),
  }
}

/** The other end of a part whose one end is at `end`. */
const across = (box: BBox, end: Vec2): Vec2 => {
  const middle = centre(box)
  return { x: 2 * middle.x - end.x, y: 2 * middle.y - end.y }
}

const between = (a: Vec2, b: Vec2, share: number): Vec2 => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share,
})

/** Off the line by less than this share of its length, a knee is straight: boxes tell no more. */
const STRAIGHT = 0.12

/** Enough off the line for `rigAsset` to read the bend from the joints. */
const HINT = 0.015

/**
 * An elbow or knee bent the wrong way by less than the boxes can tell goes onto the limb's
 * line, so the rig chooses its bend, or `hint` past it where the rig would choose the other;
 * one drawn clearly bent stays.
 */
function settle(root: Vec2, middle: Vec2, end: Vec2, bend: 1 | -1, hint: number): Vec2 {
  const [dx, dy] = [end.x - root.x, end.y - root.y]
  const size = dx * dx + dy * dy
  if (size === 0) return middle
  const off = (dx * (middle.y - root.y) - dy * (middle.x - root.x)) / size
  if (off * bend >= hint || off * bend < -STRAIGHT) return middle
  const by = off - bend * hint
  return { x: middle.x + by * dy, y: middle.y - by * dx }
}

/**
 * Rigs the drawing by its layers' names; `project` itself when it has bones already or a
 * needed part is missing (`autoRigNames`). Nothing drawn moves.
 */
export function autoRig(project: Project, view?: 'side' | 'front'): Project {
  if (Object.keys(project.bones ?? {}).length > 0) return project
  const parts = namedParts(project)
  if (NEEDED.some((id) => !parts.has(id))) return project
  const parents = parentIndex(project)
  const boxes: Record<string, BBox> = {}
  for (const [bone, ids] of parts)
    boxes[bone] = unionBBoxes(ids.map((id) => getNodeWorldBBox(project, id, parents)))!

  const bones: AssetMetadata['bones'] = {}
  const put = (id: string, pivot: Vec2, tip?: Vec2) => {
    bones[id] = { pivot: [pivot.x, pivot.y], ...(tip ? { tip: [tip.x, tip.y] } : {}) }
  }
  const limb = (upper: string, lower: string, end: string, bend: 1 | -1, hint = 0): Vec2 => {
    const middle = joint(boxes[upper]!, boxes[lower]!)
    const root = across(boxes[upper]!, middle)
    const last = boxes[end] ? joint(boxes[lower]!, boxes[end]) : across(boxes[lower]!, middle)
    put(upper, root)
    put(lower, settle(root, middle, last, bend, hint), last)
    if (boxes[end]) put(end, last, across(boxes[end], last))
    return root
  }
  const seen = view ?? drawnView(boxes)
  const [hipL, hipR] = ['l', 'r'].map((side) => {
    // seen from the front the elbows point away from the body, each to its own side
    // (the rig's own choice is the side view's)
    const outward = seen === 'front' && side === 'l'
    const arm = [`upper-arm-${side}`, `forearm-${side}`, `hand-${side}`] as const
    limb(...arm, outward ? -1 : 1, outward ? HINT : 0)
    return limb(`thigh-${side}`, `shin-${side}`, `foot-${side}`, -1)
  }) as [Vec2, Vec2]

  const hips = between(hipL, hipR, 0.5)
  const skull = joint(boxes.neck ?? boxes.chest!, boxes.head!)
  // the base of the neck: where a drawn neck meets the chest, else a neck's length down
  const nape = boxes.neck ? joint(boxes.chest!, boxes.neck) : between(skull, hips, 0.1)
  put('root', {
    x: hips.x,
    y: Math.max(...['foot-l', 'foot-r'].map((id) => boxes[id]!.y + boxes[id]!.height)),
  })
  put('hips', hips)
  // the waist and the middle of the ribcage, as the library's people have them
  put('spine', between(hips, nape, 0.2))
  put('chest', between(hips, nape, 0.5))
  put('neck', nape)
  put('head', skull, across(boxes.head!, skull))

  const nodes = { ...project.nodes }
  for (const [bone, ids] of parts)
    for (const id of ids) nodes[id] = { ...nodes[id]!, boneId: bone } as (typeof nodes)[NodeId]
  return rigAsset(
    { ...project, nodes },
    {
      id: '',
      name: '',
      view: seen,
      rig: RIG,
      bones,
      swatches: project.swatches ?? [],
    },
  )
}

/** The Bones panel's Rig by layer names, one undo step. */
export function AutoRigCommand(): Command {
  return { label: 'Rig', apply: (project) => autoRig(project), invert: (before) => before }
}

/** Seen from the side both feet point the same way from their shins, else it is a front view. */
function drawnView(boxes: Record<string, BBox>): 'side' | 'front' {
  const points = (side: string) =>
    (centre(boxes[`foot-${side}`]!).x - centre(boxes[`shin-${side}`]!).x) /
    (boxes[`foot-${side}`]!.width || 1)
  const [left, right] = [points('l'), points('r')]
  return Math.min(Math.abs(left), Math.abs(right)) > 0.1 && left * right > 0 ? 'side' : 'front'
}
