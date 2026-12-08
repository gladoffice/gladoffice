// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { displayProjectAt } from '../engine/apply'
import { applyMatrix, getNodeWorldMatrix } from '../model/geometry'
import type { AnimTrack, Vec2 } from '../model/types'
import {
  addBone,
  addIk,
  attachNodes,
  boneTip,
  detachNodes,
  flipIkBend,
  moveBoneTo,
  removeBone,
  removeIk,
  renameBone,
  reparentBone,
  setBoneSetup,
  setIk,
} from './edit'
import { boneWorldMatrices, poseAt, setupPose } from './pose'
import { bone, boneTrack, expectPoint, group, makeProject, rect, rotateAbout } from './testing'
import type { BoneId, BoneProject } from './types'

const origin = { x: 0, y: 0 }
const corners: Vec2[] = [origin, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }]

function boneWorld(project: BoneProject, id: BoneId, point: Vec2 = origin): Vec2 {
  return applyMatrix(boneWorldMatrices(project, setupPose(project)).get(id)!, point)
}

function nodeWorld(project: BoneProject, id: string, point: Vec2): Vec2 {
  return applyMatrix(getNodeWorldMatrix(project, id), point)
}

function rig(): BoneProject {
  return makeProject({
    bones: [
      bone('arm', null, 50, 50, 0, 40),
      bone('forearm', 'arm', 40, 0, 0, 30),
      bone('hand', 'forearm', 30, 0),
      bone('grip', null, 120, 50),
    ],
    nodes: [
      rect('upper', { x: 50, y: 40 }, 'arm'),
      group('lowerGroup', ['lower'], { x: 10, y: 5, rotation: 20, scaleX: 1.5, scaleY: 0.5 }),
      rect('lower', { x: 60, y: 70, rotation: -20, anchorX: 20, anchorY: 10 }, 'forearm'),
      group('handGroup', ['palm'], { x: 0, y: 0 }, 'hand'),
      rect('palm', { x: 120, y: 45 }, 'hand'),
      rect('free', { x: 0, y: 0 }),
    ],
    tracks: [
      boneTrack('forearm', 'rotation', [
        [0, 0],
        [1000, 30],
      ]),
      boneTrack('arm', 'x', [
        [0, 50],
        [1000, 60],
      ]),
    ],
    ik: [{ id: 'ik', name: 'ik', boneIds: ['arm', 'forearm'], targetId: 'grip', bend: 1 }],
  })
}

describe('bones edit', () => {
  it('the bone tool makes a root bone, a child at the tip and a zero-length bone', () => {
    let project = makeProject({ bones: [] })
    project = addBone(project, {
      id: 'root',
      name: 'Root',
      parentId: null,
      from: { x: 10, y: 10 },
      to: { x: 10, y: 60 },
    })
    expect(project.bones!.root).toMatchObject({ parentId: null, x: 10, y: 10, length: 50 })
    expect(project.bones!.root.rotation).toBeCloseTo(90, 9)
    expectPoint(boneTip(project, 'root')!, { x: 10, y: 60 })

    project = addBone(project, {
      id: 'child',
      name: 'Child',
      parentId: 'root',
      from: boneTip(project, 'root')!,
      to: { x: 60, y: 60 },
    })
    const child = project.bones!.child
    expect(child.parentId).toBe('root')
    expect(child.x).toBeCloseTo(50, 9)
    expect(child.y).toBeCloseTo(0, 9)
    expect(child.rotation).toBeCloseTo(-90, 9)
    expect(child.length).toBeCloseTo(50, 9)
    expectPoint(boneTip(project, 'child')!, { x: 60, y: 60 })

    project = addBone(project, {
      id: 'pin',
      name: 'Pin',
      parentId: null,
      from: { x: 5, y: 6 },
      to: { x: 5, y: 6 },
    })
    expect(project.bones!.pin).toMatchObject({ x: 5, y: 6, rotation: 0, length: 0 })
    expect(project.boneOrder).toEqual(['root', 'child', 'pin'])
    expect(renameBone(project, 'pin', 'Target').bones!.pin.name).toBe('Target')
  })

  it('rotating a bone in Design mode carries its parts and children', () => {
    const project = rig()
    const moved = setBoneSetup(project, 'arm', { rotation: 90 }, { carry: true })
    const pivot = { x: 50, y: 50 }
    expect(moved.bones!.arm.rotation).toBe(90)
    expect(moved.bones!.forearm).toEqual(project.bones!.forearm)
    expectPoint(boneWorld(moved, 'hand'), rotateAbout(boneWorld(project, 'hand'), pivot, 90))
    for (const id of ['upper', 'lower', 'palm']) {
      for (const corner of corners) {
        expectPoint(
          nodeWorld(moved, id, corner),
          rotateAbout(nodeWorld(project, id, corner), pivot, 90),
        )
      }
    }
    // The part's anchor is kept; untouched nodes are the same objects.
    expect(moved.nodes.lower.transform.anchorX).toBe(20)
    expect(moved.nodes.free).toBe(project.nodes.free)
    expect(moved.nodes.lowerGroup).toBe(project.nodes.lowerGroup)
    // The parts stay bound: in the new setup pose nothing is displaced.
    const translated = setBoneSetup(project, 'forearm', { x: 50, y: 10 }, { carry: true })
    expectPoint(nodeWorld(translated, 'lower', origin), {
      x: nodeWorld(project, 'lower', origin).x + 10,
      y: nodeWorld(project, 'lower', origin).y + 10,
    })
    expect(translated.nodes.upper).toBe(project.nodes.upper)
    // A length change moves nothing.
    expect(setBoneSetup(project, 'arm', { length: 10 }, { carry: true }).nodes).toBe(project.nodes)
  })

  it('Alt-dragging a bone in Design mode leaves parts and children in place', () => {
    const project = rig()
    const moved = setBoneSetup(project, 'arm', { rotation: 90, x: 45 }, { carry: false })
    expect(moved.bones!.arm).toMatchObject({ rotation: 90, x: 45 })
    expect(moved.nodes).toBe(project.nodes)
    for (const id of ['forearm', 'hand']) {
      expectPoint(boneWorld(moved, id), boneWorld(project, id))
      expectPoint(boneWorld(moved, id, { x: 10, y: 0 }), boneWorld(project, id, { x: 10, y: 0 }))
    }
    // Moving a joint to a point in artboard space.
    const joint = moveBoneTo(project, 'forearm', { x: 100, y: 80 }, { carry: false })
    expectPoint(boneWorld(joint, 'forearm'), { x: 100, y: 80 })
    expectPoint(boneWorld(joint, 'hand'), boneWorld(project, 'hand'))
  })

  it('deleting a bone reparents its children, detaches its parts and removes its tracks and IK', () => {
    const project = rig()
    const removed = removeBone(project, 'forearm')
    expect(removed.bones!.forearm).toBeUndefined()
    expect(removed.boneOrder).toEqual(['arm', 'hand', 'grip'])
    expect(removed.bones!.hand.parentId).toBe('arm')
    expectPoint(boneWorld(removed, 'hand'), boneWorld(project, 'hand'))
    expect(removed.nodes.lower.boneId).toBeUndefined()
    expect(removed.nodes.lower.transform).toEqual(project.nodes.lower.transform)
    expect(removed.nodes.upper).toBe(project.nodes.upper)
    expect(removed.tracks.map((track) => track.boneId)).toEqual(['arm'])
    expect(removed.ik).toEqual([])

    const root = removeBone(project, 'arm')
    expect(root.bones!.forearm.parentId).toBeNull()
    expectPoint(boneWorld(root, 'hand', { x: 5, y: 0 }), boneWorld(project, 'hand', { x: 5, y: 0 }))
    expect(removeBone(project, 'missing')).toBe(project)
  })

  it('reparenting a bone keeps its world place and refuses its own descendant', () => {
    const project = makeProject({
      bones: [
        bone('arm', null, 50, 50, 30, 40),
        bone('forearm', 'arm', 40, 0, 45, 30),
        bone('hand', 'forearm', 30, 0),
        bone('other', null, 200, 10, -60),
      ],
    })
    const moved = reparentBone(project, 'forearm', 'other')
    expect(moved.bones!.forearm.parentId).toBe('other')
    for (const id of ['forearm', 'hand'])
      expectPoint(boneWorld(moved, id, { x: 7, y: 3 }), boneWorld(project, id, { x: 7, y: 3 }))
    const root = reparentBone(project, 'forearm', null)
    expect(root.bones!.forearm.parentId).toBeNull()
    expectPoint(
      boneWorld(root, 'forearm', { x: 7, y: 3 }),
      boneWorld(project, 'forearm', { x: 7, y: 3 }),
    )

    expect(reparentBone(project, 'arm', 'hand')).toBe(project)
    expect(reparentBone(project, 'arm', 'arm')).toBe(project)
    expect(reparentBone(project, 'arm', 'missing')).toBe(project)
  })

  it('attaching, detaching and IK constraints', () => {
    const plain = makeProject({
      bones: [bone('thigh', null, 100, 100, 60, 50), bone('shin', 'thigh', 50, 0, 50, 40)],
      nodes: [rect('leg', {}), rect('foot', {})],
    })
    const attached = attachNodes(plain, ['leg', 'foot', 'missing'], 'shin')
    expect(attached.nodes.leg.boneId).toBe('shin')
    expect(attachNodes(plain, ['leg'], 'missing')).toBe(plain)
    const detached = detachNodes(attached, ['leg'])
    expect('boneId' in detached.nodes.leg).toBe(false)
    expect(detached.nodes.foot.boneId).toBe('shin')

    for (const project of [
      plain,
      { ...plain, bones: { ...plain.bones!, shin: { ...plain.bones!.shin, rotation: -50 } } },
    ]) {
      const withIk = addIk(project, { id: 'ik', targetId: 'target', boneId: 'shin' })
      expect(withIk.ik).toHaveLength(1)
      expect(withIk.ik![0]).toMatchObject({ boneIds: ['thigh', 'shin'], targetId: 'target' })
      expect(withIk.bones!.target).toMatchObject({
        name: 'shin target',
        parentId: null,
        rotation: 0,
        length: 0,
      })
      expectPoint(boneWorld(withIk, 'target'), boneTip(project, 'shin')!)
      // The bend matches the limb as drawn, so adding IK moves nothing.
      const pose = poseAt(withIk, 0)
      expect(pose.thigh.rotation).toBeCloseTo(project.bones!.thigh.rotation, 6)
      expect(pose.shin.rotation).toBeCloseTo(project.bones!.shin.rotation, 6)

      const flipped = flipIkBend(withIk, 'ik')
      expect(flipped.ik![0].bend).toBe(-withIk.ik![0].bend)
      expect(removeIk(flipped, 'ik').ik).toEqual([])
      // A bone already in a chain gets no second constraint.
      expect(addIk(withIk, { id: 'again', targetId: 'target2', boneId: 'shin' })).toBe(withIk)
    }

    const one = addIk(plain, { id: 'aim', targetId: 'target', boneId: 'shin', oneBone: true })
    expect(one.ik![0].boneIds).toEqual(['shin'])
    const root = addIk(plain, { id: 'aim', targetId: 'target', boneId: 'thigh' })
    expect(root.ik![0].boneIds).toEqual(['thigh'])
  })

  it('addIk and setIk take mix and softness, written only when set', () => {
    const plain = makeProject({
      bones: [bone('thigh', null, 100, 100, 60, 50), bone('shin', 'thigh', 50, 0, 50, 40)],
    })
    const soft = addIk(plain, {
      id: 'ik',
      targetId: 'target',
      boneId: 'shin',
      mix: 0.5,
      softness: 6,
    })
    expect(soft.ik![0]).toMatchObject({ mix: 0.5, softness: 6 })
    const plainIk = addIk(plain, { id: 'ik', targetId: 'target', boneId: 'shin', mix: 1 })
    expect('mix' in plainIk.ik![0] || 'softness' in plainIk.ik![0]).toBe(false)

    const reset = setIk(soft, 'ik', { mix: 1, softness: 0 })
    expect(reset.ik![0]).toEqual(plainIk.ik![0])
    expect(setIk(soft, 'ik', { mix: 0.5 })).toBe(soft)
    expect(setIk(soft, 'missing', { mix: 0 })).toBe(soft)
    // out of range is clamped
    expect(setIk(soft, 'ik', { mix: 3, softness: -2 }).ik![0]).toEqual(plainIk.ik![0])
    expect(setIk(soft, 'ik', { bend: -1 }).ik![0].bend).toBe(-1)
  })

  it('removing a constraint or its bone removes its ikMix and ikBend tracks', () => {
    const tracks = [
      boneTrack('shin', 'ikMix', [[0, 0.5]]),
      boneTrack('shin', 'ikBend', [[0, -1]]),
      boneTrack('shin', 'x', [[0, 50]]),
    ]
    const project = makeProject({
      bones: [
        bone('thigh', null, 100, 100, 60, 50),
        bone('shin', 'thigh', 50, 0, 50, 40),
        bone('target', null, 0, 0),
      ],
      tracks,
      ik: [{ id: 'ik', name: 'ik', boneIds: ['thigh', 'shin'], targetId: 'target', bend: 1 }],
    })
    const properties = (next: BoneProject) => next.tracks.map((track) => track.property)
    expect(properties(removeIk(project, 'ik'))).toEqual(['x'])
    expect(properties(removeBone(project, 'target'))).toEqual(['x'])
    expect(properties(removeBone(project, 'thigh'))).toEqual(['x'])
  })

  it('attaching at the playhead keeps a part in an animated group where it is shown', () => {
    // review 2026-12-03: the group is at x 0 in its setup and at x 100 at the playhead; the
    // bone is turned 90° there; the child at the group's origin must not jump
    const project = makeProject({
      bones: [bone('arm', null, 0, 0, 0, 50)],
      nodes: [group('box', ['child'], {}), rect('child', {})],
      rootIds: ['box'],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 0],
          [1000, 90],
        ]),
        {
          id: 'box-x',
          nodeId: 'box',
          property: 'x',
          keyframes: [
            { id: 'b0', time: 0, value: 0, easing: { kind: 'linear' } },
            { id: 'b1', time: 1000, value: 100, easing: { kind: 'linear' } },
          ],
        },
      ],
    })
    const view = { time: 1000, setupPose: false }
    const shown = (doc: BoneProject, id: string) =>
      getNodeWorldMatrix(displayProjectAt(doc, view.time), id)
    const attached = attachNodes(project, ['child'], 'arm', view)
    expectPoint(
      applyMatrix(shown(attached, 'child'), origin),
      applyMatrix(shown(project, 'child'), origin),
    )
    expectPoint(
      applyMatrix(shown(attached, 'child'), { x: 40, y: 20 }),
      applyMatrix(shown(project, 'child'), { x: 40, y: 20 }),
    )
  })

  it('attaching in a scaled group keeps a part with keyed scales or a skew where it is shown (review 2026-12-04)', () => {
    const turned = (degrees: number, child: ReturnType<typeof rect>, tracks: AnimTrack[] = []) =>
      makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: [group('box', ['child'], { scaleX: 2, scaleY: 1 }), child],
        rootIds: ['box'],
        tracks: [
          boneTrack('arm', 'rotation', [
            [0, 0],
            [1000, degrees],
          ]),
          ...tracks,
        ],
      })
    const scaleKeys = (property: 'scaleX' | 'scaleY'): AnimTrack => ({
      id: `child-${property}`,
      nodeId: 'child',
      property,
      keyframes: [
        { id: `${property}0`, time: 0, value: 1, easing: { kind: 'linear' } },
        { id: `${property}1`, time: 1000, value: 1, easing: { kind: 'linear' } },
      ],
    })
    const skewed = {
      ...rect('child', {}),
      transform: { ...rect('child', {}).transform, skewX: (Math.atan(0.3) * 180) / Math.PI },
    }
    const view = { time: 1000, setupPose: false }
    // review 2026-12-05: a setup scale of 0, the keys showing 1
    const flat = { ...rect('child', {}), transform: { ...rect('child', {}).transform, scaleX: 0 } }
    for (const project of [
      turned(90, rect('child', {}), [scaleKeys('scaleX'), scaleKeys('scaleY')]),
      turned(45, skewed as ReturnType<typeof rect>),
      turned(90, flat as ReturnType<typeof rect>, [scaleKeys('scaleX'), scaleKeys('scaleY')]),
    ]) {
      const shown = (doc: BoneProject, point: Vec2) =>
        applyMatrix(getNodeWorldMatrix(displayProjectAt(doc, view.time), 'child'), point)
      for (const doc of [
        attachNodes(project, ['child'], 'arm', view),
        detachNodes(attachNodes(project, ['child'], 'arm', view), ['child'], view),
      ])
        for (const point of [origin, { x: 40, y: 20 }, { x: 0, y: 20 }])
          expectPoint(shown(doc, point), shown(project, point))
    }
  })

  it('deleting an IK target keeps the part it detaches where it is shown, inside a group on the chain', () => {
    // review 2026-12-03: a group on a bone that IK aims up; its child on the target. Deleting
    // the target drops the IK (the group turns back), and the child must stay where it was.
    const project = makeProject({
      bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
      nodes: [group('box', ['child'], {}, 'arm'), rect('child', { x: 100, y: 0 }, 'aim')],
      rootIds: ['box'],
      tracks: [boneTrack('aim', 'y', [[0, 0]])],
      ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
    })
    // aim straight up in the setup: the target's setup place moves, the arm turns 90°
    project.bones!.aim = { ...project.bones!.aim, x: 0, y: 100 }
    const shown = (doc: BoneProject) =>
      getNodeWorldMatrix(displayProjectAt(doc, 0, undefined, { setupPose: true }), 'child')
    const removed = removeBone(project, 'aim')
    expect(removed.bones!.aim).toBeUndefined()
    for (const point of corners)
      expectPoint(applyMatrix(shown(removed), point), applyMatrix(shown(project), point))
  })
})
