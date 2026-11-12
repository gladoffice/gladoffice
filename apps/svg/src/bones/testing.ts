// SPDX-License-Identifier: Apache-2.0
// Small builders shared by the bone tests.
import { expect } from 'vitest'
import { createBlankProject, createGroup, createRect } from '../model/factories'
import type { AnimatableProperty, NodeId, Transform, Vec2 } from '../model/types'
import type { Bone, BoneId, BoneNode, BoneProject, BoneTrack, IkConstraint } from './types'

export function bone(
  id: BoneId,
  parentId: BoneId | null,
  x: number,
  y: number,
  rotation = 0,
  length = 0,
): Bone {
  return { id, name: id, parentId, x, y, rotation, length }
}

export function rect(id: NodeId, transform: Partial<Transform>, boneId?: BoneId): BoneNode {
  const node: BoneNode = createRect({ id, name: id, width: 40, height: 20, transform })
  return boneId ? { ...node, boneId } : node
}

export function group(
  id: NodeId,
  children: NodeId[],
  transform: Partial<Transform>,
  boneId?: BoneId,
): BoneNode {
  const node: BoneNode = createGroup({ id, name: id, children, transform })
  return boneId ? { ...node, boneId } : node
}

export function boneTrack(
  boneId: BoneId,
  property: AnimatableProperty,
  keys: [number, number][],
): BoneTrack {
  return {
    id: `${boneId}-${property}`,
    nodeId: '',
    boneId,
    property,
    keyframes: keys.map(([time, value], index) => ({
      id: `${boneId}-${property}-${index}`,
      time,
      value,
      easing: { kind: 'linear' },
    })),
  }
}

export function makeProject(options: {
  bones: Bone[]
  nodes?: BoneNode[]
  rootIds?: NodeId[]
  tracks?: BoneTrack[]
  ik?: IkConstraint[]
}): BoneProject {
  const nodes = options.nodes ?? []
  const children = new Set(nodes.flatMap((node) => (node.type === 'group' ? node.children : [])))
  return {
    ...createBlankProject(),
    fps: 30,
    duration: 1000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: options.rootIds ?? nodes.map((node) => node.id).filter((id) => !children.has(id)),
    tracks: options.tracks ?? [],
    bones: Object.fromEntries(options.bones.map((item) => [item.id, item])),
    boneOrder: options.bones.map((item) => item.id),
    ik: options.ik ?? [],
  }
}

export function expectPoint(actual: Vec2, expected: Vec2, digits = 6): void {
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
}

/** `point` turned by `degrees` (clockwise as SVG) about `pivot`. */
export function rotateAbout(point: Vec2, pivot: Vec2, degrees: number): Vec2 {
  const radians = (degrees * Math.PI) / 180
  const dx = point.x - pivot.x
  const dy = point.y - pivot.y
  return {
    x: pivot.x + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: pivot.y + dx * Math.sin(radians) + dy * Math.cos(radians),
  }
}
