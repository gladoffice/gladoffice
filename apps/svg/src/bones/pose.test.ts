// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyMatrix,
  getNodeParentWorldMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { boneWorldMatrices, ikBoneIds, partMatrices, partMatrix, poseAt, setupPose } from './pose'
import { bone, boneTrack, expectPoint, group, makeProject, rect, rotateAbout } from './testing'
import type { IkConstraint } from './types'

const origin = { x: 0, y: 0 }

function expectIdentity(matrix: Matrix) {
  expect(matrix.a).toBeCloseTo(1, 9)
  expect(matrix.b).toBeCloseTo(0, 9)
  expect(matrix.c).toBeCloseTo(0, 9)
  expect(matrix.d).toBeCloseTo(1, 9)
  expect(matrix.e).toBeCloseTo(0, 9)
  expect(matrix.f).toBeCloseTo(0, 9)
}

describe('bones pose', () => {
  it("a child bone's world matrix is its parents' chain", () => {
    const project = makeProject({
      bones: [
        bone('tip', 'child', 20, 0),
        bone('child', 'root', 40, 0, 30, 20),
        bone('root', null, 100, 50, 90, 40),
      ],
    })
    const world = boneWorldMatrices(project, setupPose(project))
    expect([...world.keys()]).toEqual(['root', 'child', 'tip'])
    expectPoint(applyMatrix(world.get('root')!, { x: 40, y: 0 }), { x: 100, y: 90 })
    expectPoint(applyMatrix(world.get('child')!, origin), { x: 100, y: 90 })
    const angle = (120 * Math.PI) / 180
    expectPoint(applyMatrix(world.get('tip')!, origin), {
      x: 100 + 20 * Math.cos(angle),
      y: 90 + 20 * Math.sin(angle),
    })
    expectPoint(applyMatrix(world.get('tip')!, { x: 10, y: 0 }), {
      x: 100 + 30 * Math.cos(angle),
      y: 90 + 30 * Math.sin(angle),
    })

    // A missing parent makes a root; a cycle never loops.
    const broken = makeProject({
      bones: [bone('lost', 'nowhere', 5, 6), bone('a', 'b', 10, 0), bone('b', 'a', 0, 10)],
    })
    const brokenWorld = boneWorldMatrices(broken, setupPose(broken))
    expectPoint(applyMatrix(brokenWorld.get('lost')!, origin), { x: 5, y: 6 })
    expect(brokenWorld.size).toBe(3)
    for (const matrix of brokenWorld.values())
      expect(Number.isFinite(matrix.e + matrix.f)).toBe(true)
  })

  it("a part attached in the setup pose does not move, and follows its bone's rotation about the pivot", () => {
    const project = makeProject({
      bones: [bone('arm', null, 50, 50, 0, 40)],
      nodes: [rect('part', { x: 50, y: 40 }, 'arm'), rect('free', { x: 0, y: 0 })],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 0],
          [1000, 90],
        ]),
      ],
    })
    expectIdentity(partMatrix(project, 'part', setupPose(project)))
    expect(partMatrices(project, 0).size).toBe(0)

    const pose = poseAt(project, 1000)
    expect(pose.arm.rotation).toBe(90)
    const matrix = partMatrix(project, 'part', pose)
    expectPoint(applyMatrix(matrix, { x: 50, y: 50 }), { x: 50, y: 50 })
    expectPoint(applyMatrix(matrix, { x: 90, y: 50 }), { x: 50, y: 90 })
    expectIdentity(partMatrix(project, 'free', pose))

    const all = partMatrices(project, 500)
    expect([...all.keys()]).toEqual(['part'])
    expectPoint(
      applyMatrix(all.get('part')!, { x: 90, y: 50 }),
      rotateAbout({ x: 90, y: 50 }, { x: 50, y: 50 }, 45),
    )
  })

  it('a part inside a group follows its bone in artboard space', () => {
    const project = makeProject({
      bones: [bone('arm', null, 50, 50, 0, 40)],
      nodes: [
        group('outer', ['inner'], { x: 200, y: 10, rotation: 30, scaleX: 2, scaleY: 2 }),
        rect('inner', { x: 5, y: 7, rotation: 10 }, 'arm'),
      ],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 0],
          [1000, 90],
        ]),
      ],
    })
    const parent = getNodeParentWorldMatrix(project, 'inner')
    const own = matrixForTransform(project.nodes.inner.transform)
    const extra = partMatrix(project, 'inner', poseAt(project, 1000))
    for (const corner of [origin, { x: 40, y: 0 }, { x: 40, y: 20 }]) {
      const before = applyMatrix(multiplyMatrices(parent, own), corner)
      const after = applyMatrix(multiplyMatrices(multiplyMatrices(parent, extra), own), corner)
      expectPoint(after, rotateAbout(before, { x: 50, y: 50 }, 90))
    }
  })

  it("an IK chain ignores its bones' rotation tracks", () => {
    const ik: IkConstraint = {
      id: 'leg',
      name: 'leg',
      boneIds: ['thigh', 'shin'],
      targetId: 'foot',
      bend: 1,
    }
    const bones = [
      bone('thigh', null, 100, 100, 90, 50),
      bone('shin', 'thigh', 50, 0, 0, 50),
      bone('foot', null, 100, 200),
    ]
    const tracks = [
      boneTrack('thigh', 'rotation', [
        [0, 0],
        [1000, 45],
      ]),
      boneTrack('foot', 'x', [
        [0, 100],
        [1000, 160],
      ]),
      boneTrack('foot', 'y', [
        [0, 200],
        [1000, 160],
      ]),
    ]
    const project = makeProject({ bones, tracks, ik: [ik] })
    expect([...ikBoneIds(project)].sort()).toEqual(['shin', 'thigh'])

    for (const time of [0, 300, 1000]) {
      const pose = poseAt(project, time)
      const world = boneWorldMatrices(project, pose)
      const tip = applyMatrix(world.get('shin')!, { x: 50, y: 0 })
      expectPoint(tip, applyMatrix(world.get('foot')!, origin))
      for (const value of Object.values(pose)) expect(Number.isFinite(value.rotation)).toBe(true)
    }
    // At 0 ms the track says 0°, but the straight leg points down at the target: 90°.
    expect(poseAt(project, 0).thigh.rotation).toBeCloseTo(90, 9)

    // Without the constraint the track drives the bone again.
    const free = { ...project, ik: [] }
    expect(ikBoneIds(free).size).toBe(0)
    expect(poseAt(free, 1000).thigh.rotation).toBe(45)
  })
})
