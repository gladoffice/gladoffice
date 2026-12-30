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

/**
 * An arm whose bones stretch with their own easings: `fore` at the tip of `upper`, `hand` with a
 * keyed `x` on the stretched `fore` (baked by the exports), a part on each.
 */
export function stretchedArm(): BoneProject {
  const ease = (track: BoneTrack, easing: BoneTrack['keyframes'][number]['easing']) => {
    for (const key of track.keyframes) key.easing = easing
    return track
  }
  return makeProject({
    bones: [
      bone('upper', null, 100, 100, 30, 80),
      bone('fore', 'upper', 80, 0, 40, 60),
      bone('hand', 'fore', 60, 5, -20, 20),
    ],
    nodes: [
      rect('sleeve', { x: 100, y: 90, rotation: 12 }, 'upper'),
      rect('cuff', { x: 170, y: 150 }, 'fore'),
      rect('glove', { x: 190, y: 200 }, 'hand'),
    ],
    tracks: [
      ease(
        boneTrack('upper', 'scaleX', [
          [0, 1],
          [400, 1.6],
          [1000, 0.7],
        ]),
        { kind: 'preset', name: 'easeInOutCubic' },
      ),
      boneTrack('fore', 'rotation', [
        [0, 40],
        [1000, 100],
      ]),
      ease(
        boneTrack('fore', 'scaleX', [
          [0, 0.8],
          [1000, 1.5],
        ]),
        { kind: 'bezier', p1: { x: 0.3, y: 0 }, p2: { x: 0.2, y: 1 } },
      ),
      boneTrack('hand', 'x', [
        [0, 60],
        [700, 90],
      ]),
    ],
  })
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
