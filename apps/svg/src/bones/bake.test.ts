// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyMatrix, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { boneAnimation, boneChain, groupConjugation, unbindMatrix } from './bake'
import type { BoneSample } from './bake'
import { boneLocalMatrix, IDENTITY, partMatrix, poseAt } from './pose'
import { bone, boneTrack, expectPoint, group, makeProject, rect } from './testing'

function lerp(samples: BoneSample[], time: number, key: 'x' | 'y' | 'rotation'): number {
  const right = samples.findIndex((sample) => sample.timeMs >= time)
  if (right <= 0) return samples[Math.max(0, right)][key]
  const left = samples[right - 1]
  const progress = (time - left.timeMs) / (samples[right].timeMs - left.timeMs)
  return left[key] + (samples[right][key] - left[key]) * progress
}

function turnDifference(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180)
}

describe('bones bake', () => {
  const leg = () => {
    const target = boneTrack('foot', 'x', [
      [0, 40],
      [1000, 160],
    ])
    target.keyframes[0].easing = { kind: 'preset', name: 'easeInOutCubic' }
    return makeProject({
      bones: [
        bone('hip', null, 100, 100, 0, 0),
        bone('thigh', 'hip', 0, 0, 90, 50),
        bone('shin', 'thigh', 50, 0, 0, 50),
        bone('foot', null, 40, 170),
        bone('arm', 'hip', 10, 0, 0, 30),
      ],
      tracks: [
        target,
        boneTrack('hip', 'rotation', [
          [0, 0],
          [500, 10],
        ]),
        boneTrack('thigh', 'rotation', [
          [0, 0],
          [1000, 45],
        ]),
      ],
      ik: [{ id: 'ik', name: 'leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: -1 }],
    })
  }

  it('lists a bone chain root first', () => {
    const project = leg()
    expect(boneChain(project, 'shin')).toEqual(['hip', 'thigh', 'shin'])
    expect(boneChain(project, 'missing')).toEqual([])
    const looped = makeProject({ bones: [bone('a', 'b', 0, 0), bone('b', 'a', 0, 0)] })
    expect(boneChain(looped, 'a')).toEqual(['b', 'a'])
  })

  it('keeps tracks as they are and static bones static', () => {
    const project = leg()
    expect(boneAnimation(project, 'arm', { fps: 30, durationMs: 1000 })).toEqual({
      kind: 'static',
      x: 10,
      y: 0,
      rotation: 0,
    })
    const hip = boneAnimation(project, 'hip', { fps: 30, durationMs: 1000 })
    expect(hip).toEqual({
      kind: 'keyframes',
      base: { x: 100, y: 100, rotation: 0 },
      rotation: project.tracks[1].keyframes,
    })
    const foot = boneAnimation(project, 'foot', { fps: 30, durationMs: 1000 })
    expect(foot.kind === 'keyframes' && foot.x?.[0].easing).toEqual({
      kind: 'preset',
      name: 'easeInOutCubic',
    })
  })

  it('IK rotations are baked per frame and thinned within tolerance', () => {
    const project = leg()
    const fps = 30
    const durationMs = 1000
    for (const id of ['thigh', 'shin']) {
      const animation = boneAnimation(project, id, { fps, durationMs })
      if (animation.kind !== 'baked') throw new Error(`${id} is not baked`)
      const { samples } = animation
      expect(samples[0].timeMs).toBe(0)
      expect(samples.at(-1)!.timeMs).toBe(durationMs)
      expect(samples.length).toBeGreaterThan(2)
      expect(samples.length).toBeLessThan(31)
      for (let frame = 0; frame <= 30; frame += 1) {
        const time = (frame * 1000) / fps
        const pose = poseAt(project, time)[id]
        expect(turnDifference(lerp(samples, time, 'rotation'), pose.rotation)).toBeLessThanOrEqual(
          0.05 + 1e-9,
        )
        expect(Math.abs(lerp(samples, time, 'x') - pose.x)).toBeLessThanOrEqual(0.01 + 1e-9)
        expect(Math.abs(lerp(samples, time, 'y') - pose.y)).toBeLessThanOrEqual(0.01 + 1e-9)
      }
      // Consecutive kept samples never jump by more than half a turn.
      for (let index = 1; index < samples.length; index += 1) {
        expect(Math.abs(samples[index].rotation - samples[index - 1].rotation)).toBeLessThan(180)
      }
    }
  })

  it('the wrapper matrices reproduce the sampler', () => {
    const project = leg()
    const withPart = {
      ...project,
      ...makeProject({
        bones: Object.values(project.bones!),
        nodes: [
          group('body', ['shinPart'], { x: 30, y: -20, rotation: 15, scaleX: 1.2, scaleY: 0.8 }),
          rect('shinPart', { x: 140, y: 140 }, 'shin'),
          rect('top', { x: 1, y: 1 }, 'hip'),
        ],
      }),
      tracks: project.tracks,
      ik: project.ik,
    }
    expect(groupConjugation(withPart, 'top')).toBeNull()
    const conjugation = groupConjugation(withPart, 'shinPart')!
    expect(conjugation).not.toBeNull()

    // A bone's unbind matrix maps its setup tip to (length, 0).
    const tip = applyMatrix(unbindMatrix(withPart, 'thigh'), { x: 100, y: 150 })
    expectPoint(tip, { x: 50, y: 0 })

    for (const time of [0, 250, 600, 1000]) {
      const pose = poseAt(withPart, time)
      const chain = boneChain(withPart, 'shin').reduce<Matrix>(
        (matrix, id) => multiplyMatrices(matrix, boneLocalMatrix(pose[id])),
        IDENTITY,
      )
      const wrapped = [
        conjugation.before,
        chain,
        unbindMatrix(withPart, 'shin'),
        conjugation.after,
      ].reduce((matrix, next) => multiplyMatrices(matrix, next), IDENTITY)
      const expected = partMatrix(withPart, 'shinPart', pose)
      for (const point of [
        { x: 0, y: 0 },
        { x: 13, y: -7 },
        { x: 200, y: 90 },
      ]) {
        expectPoint(applyMatrix(wrapped, point), applyMatrix(expected, point))
      }
    }
  })
})
