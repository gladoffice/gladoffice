// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { displayProjectAt, sampledProjectAt } from '../engine/apply'
import { exportAnimatedSvg } from '../io/animated-svg-export'
import { type Layer, playerNode, readBoneCss, svgWorldMatrix } from '../io/export-testing'
import { exportLottie } from '../io/lottie-export'
import { createPath } from '../model/factories'
import {
  applyMatrix,
  getNodeOwnBBox,
  getNodeWorldMatrix,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimTrack, Vec2 } from '../model/types'
import { boneAnimation, boneChain, groupConjugation, PART_ERROR, unbindMatrix } from './bake'
import type { BoneSample } from './bake'
import {
  boneLocalMatrix,
  boneWorldMatrices,
  drawnMatrix,
  IDENTITY,
  partMatrix,
  poseAt,
  setupPose,
} from './pose'
import { bone, boneTrack, expectPoint, group, makeProject, rect } from './testing'
import type { Bone, BoneProject, BoneTrack, IkConstraint } from './types'

function lerp(samples: BoneSample[], time: number, key: 'x' | 'y' | 'rotation'): number {
  const right = samples.findIndex((sample) => sample.timeMs >= time)
  if (right <= 0) return samples[Math.max(0, right)][key]
  const left = samples[right - 1]
  const progress = (time - left.timeMs) / (samples[right].timeMs - left.timeMs)
  return left[key] + (samples[right][key] - left[key]) * progress
}

/** The project with a 40 × 20 rectangle attached to each bone, at the bone's setup pivot. */
function withParts(project: BoneProject, parts: Record<string, string>): BoneProject {
  const world = boneWorldMatrices(project, setupPose(project))
  const nodes = { ...project.nodes }
  for (const [id, boneId] of Object.entries(parts)) {
    const pivot = world.get(boneId)!
    nodes[id] = rect(id, { x: pivot.e, y: pivot.f }, boneId)
  }
  return { ...project, nodes, rootIds: [...project.rootIds, ...Object.keys(parts)] }
}

/** The corners of a layer's own box. */
function ownCorners(project: BoneProject, id: string): Vec2[] {
  const box = getNodeOwnBBox(project, id)
  return [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ]
}

/** How far apart two matrices put a part's corners. */
function cornerDistance(a: Matrix, b: Matrix, corners: Vec2[]): number {
  return Math.max(
    ...corners.map((corner) => {
      const p = applyMatrix(a, corner)
      const q = applyMatrix(b, corner)
      return Math.hypot(p.x - q.x, p.y - q.y)
    }),
  )
}

/**
 * The largest distance, over every frame and attached part, between the part drawn in the
 * sampler's pose and in the pose the baked bones' kept samples give by linear interpolation.
 */
function largestPartError(project: BoneProject, fps: number, durationMs: number): number {
  const setup = boneWorldMatrices(project, setupPose(project))
  const baked = new Map<string, BoneSample[]>()
  for (const id of Object.keys(project.bones ?? {})) {
    const animation = boneAnimation(project, id, { fps, durationMs })
    if (animation.kind === 'baked') baked.set(id, animation.samples)
  }
  const parts = Object.values(project.nodes).filter((node) => node.boneId)
  let largest = 0
  for (let frame = 0; frame <= Math.round((durationMs * fps) / 1000); frame += 1) {
    const time = (frame * 1000) / fps
    // animated groups as drawn at this time
    const shown = sampledProjectAt(project, time)
    const pose = poseAt(project, time)
    const played = { ...pose }
    for (const [id, samples] of baked)
      played[id] = {
        x: lerp(samples, time, 'x'),
        y: lerp(samples, time, 'y'),
        rotation: lerp(samples, time, 'rotation'),
      }
    const exact = { now: boneWorldMatrices(project, pose), setup }
    const thinned = { now: boneWorldMatrices(project, played), setup }
    for (const part of parts)
      largest = Math.max(
        largest,
        cornerDistance(
          drawnMatrix(shown, part.id, thinned),
          drawnMatrix(shown, part.id, exact),
          ownCorners(project, part.id),
        ),
      )
  }
  return largest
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

  it('IK rotations are baked per frame and thinned so every part stays within the part error', () => {
    const project = withParts(leg(), { thighPart: 'thigh', shinPart: 'shin' })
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
      // Consecutive kept samples never jump by more than half a turn.
      for (let index = 1; index < samples.length; index += 1) {
        expect(Math.abs(samples[index].rotation - samples[index - 1].rotation)).toBeLessThan(180)
      }
    }
    expect(largestPartError(project, fps, durationMs)).toBeLessThanOrEqual(PART_ERROR + 1e-9)
  })

  it('a deep chain of IK-driven bones keeps every part within the part error at every frame, in both animated exports', () => {
    // three two-bone IK limbs end to end (six baked bones, 100 px each), each target eased
    const bones: Bone[] = [bone('root', null, 100, 300)]
    const tracks: BoneTrack[] = []
    const ik: IkConstraint[] = []
    let parent = 'root'
    for (let limb = 0; limb < 3; limb += 1) {
      const upper = `u${limb}`
      const lower = `l${limb}`
      const target = `t${limb}`
      bones.push(
        bone(upper, parent, limb === 0 ? 0 : 100, 0, limb === 0 ? -30 : 20, 100),
        bone(lower, upper, 100, 0, 25, 100),
        bone(target, null, 250 + 150 * limb, 250 - 60 * limb),
      )
      const swing = boneTrack(target, 'y', [
        [0, 250 - 60 * limb],
        [600, 150 - 60 * limb],
        [1200, 260 - 60 * limb],
      ])
      swing.keyframes[0]!.easing = { kind: 'preset', name: 'easeInOutCubic' }
      tracks.push(swing)
      ik.push({
        id: `ik${limb}`,
        name: `limb ${limb}`,
        boneIds: [upper, lower],
        targetId: target,
        bend: 1,
      })
      parent = lower
    }
    const project: BoneProject = {
      ...withParts(makeProject({ bones, tracks, ik }), {
        hand: 'l2',
        elbow: 'u1',
        shoulder: 'u0',
      }),
      duration: 1200,
      fps: 30,
    }
    expect(largestPartError(project, 30, 1200)).toBeLessThanOrEqual(PART_ERROR + 1e-9)

    const svg = exportAnimatedSvg(project, { loop: true })
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const css = readBoneCss(svg)
    const layers = exportLottie(project).lottie.layers as Layer[]
    for (let frame = 0; frame <= 36; frame += 1) {
      const time = (frame * 1000) / 30
      const shown = displayProjectAt(project, time)
      for (const id of ['hand', 'elbow', 'shoulder']) {
        const expected = getNodeWorldMatrix(shown, id)
        const element = document.querySelector(`[data-name="${id}"]`)!
        const drawn = [
          svgWorldMatrix(element, css, time / project.duration),
          playerNode(layers, id, frame).matrix,
        ]
        // the bound itself, with room for the numbers each format rounds to
        for (const matrix of drawn)
          expect(
            cornerDistance(matrix, expected, ownCorners(project, id)),
            `${id} at ${time} ms`,
          ).toBeLessThanOrEqual(PART_ERROR + 0.01)
      }
    }
  })

  describe('the part error holds where a part is far from where its box first suggests (review 2026-12-03)', () => {
    // a one-bone IK arm at the origin aimed at (100, 0), (100, 1), (100, 0) over three frames:
    // the middle frame's small turn is what thinning is tempted to drop
    const FPS = 30
    const DURATION = 2000 / FPS
    function aimed(
      nodes: ReturnType<typeof rect>[],
      extra: { bones?: Bone[]; tracks?: AnimTrack[]; lift?: number } = {},
    ) {
      const aim = boneTrack('aim', 'y', [
        [0, 0],
        [1000 / FPS, extra.lift ?? 1],
        [DURATION, 0],
      ])
      return {
        ...makeProject({
          bones: [
            bone('arm', null, 0, 0, 0, 100),
            bone('aim', null, 100, 0),
            ...(extra.bones ?? []),
          ],
          nodes,
          tracks: [aim, ...(extra.tracks ?? [])],
          ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
        }),
        fps: FPS,
        duration: DURATION,
      }
    }
    const holds = (project: BoneProject) =>
      expect(largestPartError(project, FPS, DURATION)).toBeLessThanOrEqual(PART_ERROR + 1e-9)

    /** A 1 px square attached to `boneId`. */
    const dot = (id: string, x: number, boneId?: string) =>
      ({ ...rect(id, { x }, boneId), width: 1, height: 1 }) as ReturnType<typeof rect>

    it('a part moved back towards the pivot by a group on another bone', () => {
      // the child sits 1000 px out on the arm, its group carried back 1000 px by `back`:
      // drawn near the pivot, it still turns as a point 1000 px out
      holds(
        aimed([group('box', ['child'], {}, 'back'), dot('child', 1000, 'arm')], {
          bones: [bone('back', null, 1000, 0)],
          tracks: [boneTrack('back', 'x', [[0, 0]])],
        }),
      )
    })

    it('a bone applied twice, to a group and to its child', () => {
      // a 0.0015 rad turn moves the child 100 px out twice as far as one wrapper would
      holds(aimed([group('box', ['child'], {}, 'arm'), dot('child', 100, 'arm')], { lift: 0.15 }))
    })

    it('a group whose own track carries the part far away', () => {
      const project = aimed([group('box', ['dot'], {}), dot('dot', 0, 'arm')])
      project.tracks.push({
        id: 'box-x',
        nodeId: 'box',
        property: 'x',
        keyframes: [{ id: 'k', time: 0, value: 1000, easing: { kind: 'linear' } }],
      })
      holds(project)
    })

    it('an arc drawn beyond its radii', () => {
      // radii too small for the endpoints are scaled up (SVG): the tip is 100 px up, not 10
      const arc = {
        ...createPath({ id: 'arc', name: 'arc', d: 'M -10 0 A 1 10 0 0 1 10 0 Z' }),
        boneId: 'arm',
      }
      const project = aimed([arc as ReturnType<typeof rect>])
      expect(getNodeOwnBBox(project, 'arc').y).toBeCloseTo(-100, 6)
      holds(project)
    })
  })

  it('a part inside a group attached to an IK limb counts the limb, however far its own bone carries it', () => {
    // long seed 118: a path on a moving bone inside a group on a baked bone
    const project: BoneProject = {
      ...withParts(leg(), { shinPart: 'shin' }),
      duration: 1000,
      fps: 30,
    }
    project.bones = { ...project.bones, drift: bone('drift', null, 0, 0) }
    project.boneOrder = [...project.boneOrder!, 'drift']
    project.tracks = [
      ...project.tracks,
      boneTrack('drift', 'x', [
        [0, 0],
        [1000, 3000],
      ]),
    ]
    project.nodes = {
      ...project.nodes,
      cup: group('cup', ['charm'], {}, 'shin'),
      charm: rect('charm', { x: 150, y: 200 }, 'drift'),
    }
    project.rootIds = [...project.rootIds, 'cup']
    expect(largestPartError(project, 30, 1000)).toBeLessThanOrEqual(PART_ERROR + 1e-9)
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
