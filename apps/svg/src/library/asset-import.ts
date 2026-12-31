// SPDX-License-Identifier: Apache-2.0
// Opening a library asset rigged (docs/spec/svg-asset-library.md, 11): the bones from its
// metadata in the setup pose, the bone groups attached, the standard rig's IK, the swatches,
// a pixel asset's clips (section 15).
// Pure: the import has already made one group node per bone group (`boneId` set).
import { addBone, addIk } from '../bones/build'
import { readAssetFrames, readAssetView, readSwatches } from '../io/project-file'
import type { AssetFrames, AssetInfo, Project, Swatch, Vec2 } from '../model/types'
import { RIGS, type PoseValues } from './index'

type Point = [number, number]

interface AssetBone {
  pivot: Point
  tip?: Point
  parent?: string | null
}

/** The fields of an asset's metadata the editor reads (section 2). */
export interface AssetMetadata {
  id: string
  name: string
  view: string
  rig: string
  bones: Record<string, AssetBone>
  swatches: Swatch[]
  poses?: Record<string, PoseValues>
  /** a pixel `frames` asset's clips (section 15) */
  frames?: AssetFrames
}

const isPoint = (value: unknown): value is Point =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n))

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The metadata's JSON, or null when it is not an asset the editor can rig. */
export function readAssetMetadata(json: string): AssetMetadata | null {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return null
  }
  if (!isObject(value) || !isObject(value.bones)) return null
  // templates and the documents saved from them hold assets of before the format's name
  const legacy = value.format === 1 && value.schema === undefined
  if (!legacy && (value.format !== 'glad-svg-asset' || value.schema !== 1)) return null
  const bones: Record<string, AssetBone> = {}
  for (const [id, bone] of Object.entries(value.bones)) {
    if (!isObject(bone) || !isPoint(bone.pivot)) continue
    bones[id] = {
      pivot: bone.pivot,
      ...(isPoint(bone.tip) ? { tip: bone.tip } : {}),
      ...(typeof bone.parent === 'string' || bone.parent === null ? { parent: bone.parent } : {}),
    }
  }
  const poses: Record<string, PoseValues> = {}
  if (isObject(value.poses)) {
    for (const [id, pose] of Object.entries(value.poses)) {
      if (!isObject(pose)) continue
      const numbers = Object.entries(pose).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      )
      if (numbers.length) poses[id] = Object.fromEntries(numbers)
    }
  }
  const frames = readAssetFrames(isObject(value.pixel) ? value.pixel.frames : undefined)
  return {
    id: typeof value.id === 'string' ? value.id : '',
    name: typeof value.name === 'string' ? value.name : '',
    view: readAssetView(value.view),
    rig: typeof value.rig === 'string' ? value.rig : 'none',
    bones,
    swatches: readSwatches(value.swatches),
    ...(Object.keys(poses).length ? { poses } : {}),
    ...(frames ? { frames } : {}),
  }
}

/** Each bone's parent: the rig's for a standard bone, the metadata's otherwise. */
function parentOf(meta: AssetMetadata, id: string): string | null {
  const parent = RIGS[meta.rig]?.bones[id]?.parent ?? meta.bones[id].parent ?? null
  return parent && meta.bones[parent] ? parent : null
}

/** Where a bone points: its rig `next` bone's pivot, else its own tip, else its pivot. */
function endOf(meta: AssetMetadata, id: string): Point {
  const next = RIGS[meta.rig]?.bones[id]?.next
  return (next && meta.bones[next]?.pivot) || meta.bones[id].tip || meta.bones[id].pivot
}

/** Bone ids with every parent before its children, otherwise in metadata order. */
function parentsFirst(meta: AssetMetadata): string[] {
  const order: string[] = []
  const placed = new Set<string>()
  const place = (id: string, seen: Set<string>) => {
    if (placed.has(id) || seen.has(id)) return
    seen.add(id)
    const parent = parentOf(meta, id)
    if (parent) place(parent, seen)
    placed.add(id)
    order.push(id)
  }
  for (const id of Object.keys(meta.bones)) place(id, new Set())
  return order
}

/** The editor's bend sign for the rig's bend words, for a side view facing right. */
const BEND: Record<string, 1 | -1> = { 'knee-forward': -1, 'elbow-back': 1 }

/** True when a limb is drawn (nearly) straight, so its bend is the rig's to choose. */
function isStraight(meta: AssetMetadata, [upper, lower]: [string, string]): boolean {
  const [px, py] = meta.bones[upper].pivot
  const [ex, ey] = meta.bones[lower].pivot
  const [tx, ty] = endOf(meta, lower)
  const cross = (tx - px) * (ey - py) - (ty - py) * (ex - px)
  const size = Math.hypot(tx - px, ty - py) * Math.hypot(ex - px, ey - py)
  return size === 0 || Math.abs(cross) / size <= 0.02
}

/**
 * The project of an opened asset: bones in the setup pose, each bone group attached, the
 * standard rig's IK (a limb drawn bent keeps its bend, so opening moves nothing; a straight
 * one bends as the rig says), the swatches, and the asset's name, rig and view.
 */
export function rigAsset(
  project: Project,
  meta: AssetMetadata,
  origin: Vec2 = { x: 0, y: 0 },
): Project {
  // the import moves a viewBox that does not start at 0 0 to the origin; so do the bones
  const at = ([x, y]: Point): Vec2 => ({ x: x - origin.x, y: y - origin.y })
  let next: Project = { ...project, bones: {}, boneOrder: [], ik: [] }
  for (const id of parentsFirst(meta)) {
    next = addBone(next, {
      id,
      name: id,
      parentId: parentOf(meta, id),
      from: at(meta.bones[id].pivot),
      to: at(endOf(meta, id)),
    })
  }
  const rig = RIGS[meta.rig]
  for (const ik of rig?.ik ?? []) {
    const added = addIk(next, { id: ik.id, targetId: ik.target, boneId: ik.bones[1] })
    if (added === next) continue
    const bones = { ...added.bones, [ik.target]: { ...added.bones![ik.target], name: ik.target } }
    const ikList = added.ik!.map((constraint) =>
      constraint.id === ik.id && isStraight(meta, ik.bones)
        ? { ...constraint, bend: BEND[ik.bend] }
        : constraint,
    )
    next = { ...added, bones, ik: ikList }
  }
  const nodes = { ...next.nodes }
  for (const node of Object.values(nodes)) {
    if (node.boneId && !next.bones![node.boneId]) {
      const { boneId: _unused, ...rest } = node
      nodes[node.id] = rest as typeof node
    }
  }
  const asset: AssetInfo = {
    id: meta.id,
    rig: meta.rig,
    view: meta.view,
    ...(meta.poses ? { poses: meta.poses } : {}),
    ...(meta.frames ? { frames: meta.frames } : {}),
  }
  return {
    ...next,
    nodes,
    name: meta.name || next.name,
    swatches: meta.swatches,
    asset,
  }
}
