// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyMatrix,
  getNodeParentWorldMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import {
  boneWorldMatrices,
  fkPoseAt,
  ikBoneIds,
  ikChainBoneIds,
  ikSettingsAt,
  partMatrices,
  partMatrix,
  poseAt,
  setupPose,
  stretchedMatrices,
} from './pose'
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
  it('a stretched bone stretches its own parts along its axis; a child moves with the tip, unstretched', () => {
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 90, 50), bone('hand', 'arm', 50, 4, 0, 20)],
      nodes: [rect('sleeve', { x: 90, y: 100 }, 'arm'), rect('glove', { x: 90, y: 150 }, 'hand')],
      tracks: [boneTrack('arm', 'scaleX', [[0, 2]])],
    })
    const at = (id: string, x: number, y: number) =>
      applyMatrix(
        multiplyMatrices(
          partMatrix(project, id, poseAt(project, 0)),
          matrixForTransform(project.nodes[id]!.transform),
        ),
        { x, y },
      )
    // down the arm twice as far from its pivot, as wide across it
    expectPoint(at('sleeve', 0, 0), { x: 90, y: 100 })
    expectPoint(at('sleeve', 40, 20), { x: 130, y: 140 })
    // the hand's pivot was 50 down the arm; its part keeps its size
    expectPoint(at('glove', 0, 0), { x: 90, y: 200 })
    expectPoint(at('glove', 40, 20), { x: 130, y: 220 })
    // Design mode shows the setup pose
    expectIdentity(partMatrix(project, 'sleeve', poseAt(project, null)))
  })

  it('IK solves a limb with its stretched lengths', () => {
    const project = makeProject({
      bones: [
        bone('thigh', null, 0, 0, 0, 50),
        bone('shin', 'thigh', 50, 0, 0, 50),
        bone('foot', null, 0, 130),
      ],
      ik: [{ id: 'leg', name: 'leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
      tracks: [boneTrack('thigh', 'scaleX', [[0, 1.4]]), boneTrack('shin', 'scaleX', [[0, 1.4]])],
    })
    const pose = poseAt(project, 0)
    const shin = stretchedMatrices(boneWorldMatrices(project, pose), pose).get('shin')!
    expectPoint(applyMatrix(shin, { x: 50, y: 0 }), { x: 0, y: 130 })
  })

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

  describe('IK mix and keyed settings', () => {
    const leg: IkConstraint = {
      id: 'leg',
      name: 'leg',
      boneIds: ['thigh', 'shin'],
      targetId: 'foot',
      bend: 1,
    }
    const bones = [
      bone('thigh', null, 100, 100, 0, 50),
      bone('shin', 'thigh', 50, 0, 0, 50),
      bone('foot', null, 100, 180),
    ]
    const thighKeys = boneTrack('thigh', 'rotation', [
      [0, 0],
      [1000, 40],
    ])

    it('mix 0 is the FK pose, mix 1 the IK pose, and between blends the joint angles the short way', () => {
      const at = (mix: number) => poseAt(makeProject({ bones, ik: [{ ...leg, mix }] }), null)
      const solved = poseAt(makeProject({ bones, ik: [leg] }), null)
      expect(at(0).thigh.rotation).toBe(0)
      expect(at(0).shin.rotation).toBe(0)
      expect(at(1)).toEqual(solved)
      const half = at(0.5)
      expect(half.thigh.rotation).toBeCloseTo(solved.thigh.rotation / 2, 9)
      expect(half.shin.rotation).toBeCloseTo(solved.shin.rotation / 2, 9)
      expect(Math.abs(solved.thigh.rotation)).toBeLessThan(180)
    })

    it("with mix below 1 or keyed the chain's rotation tracks are the FK pose", () => {
      const mixed = makeProject({ bones, tracks: [thighKeys], ik: [{ ...leg, mix: 0 }] })
      expect(ikBoneIds(mixed).size).toBe(0)
      expect(ikChainBoneIds(mixed)).toEqual(new Set(['thigh', 'shin']))
      expect(poseAt(mixed, 1000).thigh.rotation).toBe(40)
      expect(fkPoseAt(mixed, 1000).thigh.rotation).toBe(40)

      const keyed = makeProject({
        bones,
        tracks: [thighKeys, boneTrack('shin', 'ikMix', [[0, 1]])],
        ik: [leg],
      })
      expect(ikBoneIds(keyed).size).toBe(0)
      expect(fkPoseAt(keyed, 1000).thigh.rotation).toBe(40)
    })

    it('keyed mix and bend drive the constraint over time; bend holds until the next key', () => {
      const project = makeProject({
        bones,
        tracks: [
          boneTrack('shin', 'ikMix', [
            [0, 1],
            [1000, 0],
          ]),
          boneTrack('shin', 'ikBend', [
            [200, 1],
            [600, 1],
            [600, -1],
            [900, -1],
          ]),
        ],
        ik: [{ ...leg, mix: 0.2 }],
      })
      const constraint = project.ik![0]
      expect(ikSettingsAt(project, constraint, null)).toEqual({ mix: 0.2, softness: 0, bend: 1 })
      expect(ikSettingsAt(project, constraint, 0)).toEqual({ mix: 1, softness: 0, bend: 1 })
      expect(ikSettingsAt(project, constraint, 500).mix).toBeCloseTo(0.5, 9)
      expect(ikSettingsAt(project, constraint, 599).bend).toBe(1)
      expect(ikSettingsAt(project, constraint, 600).bend).toBe(-1)
      expect(ikSettingsAt(project, constraint, 1000)).toEqual({ mix: 0, softness: 0, bend: -1 })
      // at 0 the solved pose; at 1000 the setup (FK) pose
      expect(poseAt(project, 0).thigh.rotation).not.toBeCloseTo(0, 3)
      expect(poseAt(project, 1000).thigh.rotation).toBe(0)
      // the bend key flips the knee
      const flipped = poseAt(project, 700)
      const unflipped = poseAt({ ...project, tracks: [project.tracks[0]!] }, 700)
      expect(Math.sign(flipped.shin.rotation)).toBe(-Math.sign(unflipped.shin.rotation))
    })
  })
})
