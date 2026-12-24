// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { displayProjectAt, sampledProjectAt } from '../engine/apply'
import { exportAnimatedSvg } from '../io/animated-svg-export'
import { type Layer, playerNode, readBoneCss, svgWorldMatrix } from '../io/export-testing'
import { exportLottie } from '../io/lottie-export'
import { createLine, createPath } from '../model/factories'
import {
  applyMatrix,
  getNodeOwnBBox,
  getNodeWorldMatrix,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimTrack, Vec2 } from '../model/types'
import {
  boneAnimation,
  boneChain,
  groupConjugation,
  PART_ERROR,
  thinSamples,
  unbindMatrix,
} from './bake'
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
function largestPartError(
  project: BoneProject,
  fps: number,
  durationMs: number,
  corners: (shown: BoneProject, id: string) => Vec2[] = ownCorners,
): number {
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
          // the box as drawn at this time (an animated shape or child)
          corners(shown, part.id),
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

  it('a mixed chain is baked as the sampler poses it', () => {
    const base = leg()
    const project = withParts(
      {
        ...base,
        // half IK, half the thigh's own rotation keys; the mix keyed to let go at the end
        ik: [{ ...base.ik![0]!, mix: 0.5 }],
        tracks: [
          ...base.tracks,
          boneTrack('shin', 'ikMix', [
            [0, 1],
            [1000, 0],
          ]),
        ],
      },
      { thighPart: 'thigh', shinPart: 'shin' },
    )
    for (const id of ['thigh', 'shin'])
      expect(boneAnimation(project, id, { fps: 30, durationMs: 1000 }).kind).toBe('baked')
    const thigh = boneAnimation(project, 'thigh', { fps: 30, durationMs: 1000 })
    if (thigh.kind !== 'baked') throw new Error('not baked')
    // at the end the mix is 0: the thigh's own key (45°)
    expect(thigh.samples.at(-1)!.rotation).toBeCloseTo(45, 6)
    expect(largestPartError(project, 30, 1000)).toBeLessThanOrEqual(PART_ERROR + 1e-9)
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

  describe('the kept samples are verified against the drawing at every frame (review 2026-12-04)', () => {
    const FPS = 30
    const DURATION = 2000 / FPS
    const node = (
      id: string,
      x: number,
      y: number,
      property: 'x' | 'y',
      values: [number, number, number],
    ): AnimTrack => ({
      id: `${id}-${property}`,
      nodeId: id,
      property,
      keyframes: values.map((value, index) => ({
        id: `${id}-${property}-${index}`,
        time: (index * 1000) / FPS,
        value: property === 'x' ? x + value : y + value,
        easing: { kind: 'linear' },
      })),
    })
    const aimAt = (values: [number, number][]) =>
      [
        boneTrack(
          'aim',
          'x',
          values.map(([x], index) => [(index * 1000) / FPS, x]),
        ),
        boneTrack(
          'aim',
          'y',
          values.map(([, y], index) => [(index * 1000) / FPS, y]),
        ),
      ] as BoneTrack[]
    const timed = (project: BoneProject) => ({ ...project, fps: FPS, duration: DURATION })
    const holds = (project: BoneProject) =>
      expect(largestPartError(project, FPS, DURATION)).toBeLessThanOrEqual(PART_ERROR + 1e-9)

    it('a bone applied twice whose two turns nearly cancel', () => {
      // A turns 0°, 90°, 0°; a group on B and its tiny child on C (both children of A)
      const tiny = { ...rect('tiny', { x: 100 }, 'c'), width: 0.02, height: 0.02 }
      holds(
        timed(
          makeProject({
            bones: [
              bone('a', null, 0, 0, 0, 100),
              bone('b', 'a', 0, 0),
              bone('c', 'a', 0, 0),
              bone('aim', null, 100, 0),
            ],
            nodes: [group('box', ['tiny'], {}, 'b'), tiny as ReturnType<typeof rect>],
            tracks: [
              ...aimAt([
                [100, 0],
                [0, 100],
                [100, 0],
              ]),
              boneTrack('b', 'x', [[0, -100]]),
              boneTrack('c', 'x', [
                [0, -50],
                [1000 / FPS, -100],
                [DURATION, -50],
              ]),
              boneTrack('c', 'y', [
                [0, 0],
                [1000 / FPS, -50],
                [DURATION, 0],
              ]),
            ],
            ik: [{ id: 'ik', name: 'a', boneIds: ['a'], targetId: 'aim', bend: 1 }],
          }),
        ),
      )
    })

    it('a sample put back for one part is checked again for the other parts on its bone (review 2026-12-05)', () => {
      // a group on A and its child, 1000 px out, on B: at the middle frame A turns +0.03°
      // and B −0.03°; the child passes while both are dropped, the group alone needs A back
      const lift = 100 * Math.tan((0.03 * Math.PI) / 180)
      const target = (id: string, y: number) =>
        boneTrack(id, 'y', [
          [0, 0],
          [1000 / FPS, y],
          [DURATION, 0],
        ])
      const child = { ...rect('child', { x: 1000 }, 'b'), width: 0.02, height: 0.02 }
      holds(
        timed(
          makeProject({
            bones: [
              bone('a', null, 0, 0, 0, 100),
              bone('b', null, 0, 0, 0, 100),
              bone('ta', null, 100, 0),
              bone('tb', null, 100, 0),
            ],
            nodes: [group('box', ['child'], {}, 'a'), child as ReturnType<typeof rect>],
            tracks: [target('ta', lift), target('tb', -lift)],
            ik: [
              { id: 'ika', name: 'a', boneIds: ['a'], targetId: 'ta', bend: 1 },
              { id: 'ikb', name: 'b', boneIds: ['b'], targetId: 'tb', bend: 1 },
            ],
          }),
        ),
      )
    })

    it('a stroked line, its painted outline within the part error (review 2026-12-05)', () => {
      // a 10 px line with a 1000 px butt-ended stroke turns 0.04° at the middle frame: its
      // centre line moves 0.007 px, its painted corners 500 px out about 0.35 px
      const line = {
        ...createLine({
          id: 'bar',
          name: 'bar',
          x2: 10,
          y2: 0,
          stroke: {
            paint: { kind: 'solid', color: '#000000' },
            width: 1000,
            cap: 'butt',
            join: 'miter',
            dash: [],
            dashOffset: 0,
          },
        }),
        boneId: 'arm',
      }
      const project = timed(
        makeProject({
          bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
          nodes: [line as ReturnType<typeof rect>],
          tracks: aimAt([
            [100, 0],
            [100, 100 * Math.tan((0.04 * Math.PI) / 180)],
            [100, 0],
          ]),
          ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
        }),
      )
      const painted = [
        { x: 0, y: -500 },
        { x: 10, y: -500 },
        { x: 0, y: 500 },
        { x: 10, y: 500 },
      ]
      expect(largestPartError(project, FPS, DURATION, () => painted)).toBeLessThanOrEqual(
        PART_ERROR + 1e-9,
      )
    })

    it('a group of 150,000 children on an IK bone bakes (no argument spread) (review 2026-12-06)', () => {
      const ids = Array.from({ length: 150_000 }, (_, i) => `r${i}`)
      const project = timed(
        makeProject({
          bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
          nodes: [group('box', ids, {}, 'arm'), ...ids.map((id) => rect(id, {}))],
          rootIds: ['box'],
          tracks: aimAt([
            [100, 0],
            [100, 1],
            [100, 0],
          ]),
          ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
        }),
      )
      project.tracks.push(node('r0', 0, 0, 'x', [0, 1, 0]))
      expect(boneAnimation(project, 'arm', { fps: FPS, durationMs: DURATION }).kind).toBe('baked')
    })

    it('an attached group whose unattached child is animated far out', () => {
      const child = { ...rect('child', { x: 0 }), width: 1, height: 1 } as ReturnType<typeof rect>
      const project = timed(
        makeProject({
          bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
          nodes: [group('box', ['child'], {}, 'arm'), child],
          tracks: [
            ...aimAt([
              [100, 0],
              [100, 1],
              [100, 0],
            ]),
          ],
          ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
        }),
      )
      project.tracks.push(node('child', 0, 0, 'x', [0, 1000, 0]))
      holds(project)
    })

    it('an attached path whose shape grows during the animation', () => {
      const path = {
        ...createPath({ id: 'grow', name: 'grow', d: 'M 0 0 L 1 0 L 1 1 Z' }),
        boneId: 'arm',
      }
      const project = timed(
        makeProject({
          bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
          nodes: [path as ReturnType<typeof rect>],
          tracks: aimAt([
            [100, 0],
            [100, 1],
            [100, 0],
          ]),
          ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
        }),
      )
      project.tracks.push({
        id: 'grow-d',
        nodeId: 'grow',
        property: 'pathD',
        keyframes: ['M 0 0 L 1 0 L 1 1 Z', 'M 0 0 L 1000 0 L 1000 1 Z', 'M 0 0 L 1 0 L 1 1 Z'].map(
          (value, index) => ({
            id: `g${index}`,
            time: (index * 1000) / FPS,
            value,
            easing: { kind: 'linear' },
          }),
        ),
      })
      holds(project)
    })

    it('a large arc, its box as SVG draws it (large-arc and sweep flags)', () => {
      // from (-1, 0) to (1, 0) the long way round a 100 px circle: its top is near y -200
      const arc = {
        ...createPath({ id: 'arc', name: 'arc', d: 'M -1 0 A 100 100 0 1 1 1 0' }),
        boneId: 'arm',
      }
      expect(
        getNodeOwnBBox(
          timed(makeProject({ bones: [], nodes: [arc as ReturnType<typeof rect>] })),
          'arc',
        ).y,
      ).toBeLessThan(-199.99)
      holds(
        timed(
          makeProject({
            bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
            nodes: [arc as ReturnType<typeof rect>],
            tracks: aimAt([
              [100, 0],
              [100, 0.13],
              [100, 0],
            ]),
            ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
          }),
        ),
      )
    })

    it('baking 32 IK limbs beside 128 other bones costs at most 1.5 times sampling them', () => {
      const limbs = 32
      const bones: Bone[] = []
      const nodes: ReturnType<typeof rect>[] = []
      const tracks: BoneTrack[] = []
      const ik: IkConstraint[] = []
      for (let i = 0; i < limbs; i += 1) {
        bones.push(bone(`l${i}`, null, 0, i * 10, 0, 100), bone(`t${i}`, null, 100, i * 10))
        nodes.push(rect(`p${i}`, { x: 50, y: i * 10 }, `l${i}`))
        tracks.push(
          boneTrack(`t${i}`, 'y', [
            [0, i * 10],
            [5000, i * 10 + 40 + i],
            [10_000, i * 10],
          ]),
        )
        ik.push({ id: `ik${i}`, name: `l${i}`, boneIds: [`l${i}`], targetId: `t${i}`, bend: 1 })
      }
      for (let i = 0; i < 128; i += 1) {
        bones.push(bone(`u${i}`, i === 0 ? null : `u${i - 1}`, 1, 0, 1, 1))
        tracks.push(
          boneTrack(`u${i}`, 'rotation', [
            [0, 0],
            [10_000, 30],
          ]),
        )
      }
      const make = () => ({
        ...makeProject({ bones, nodes, tracks, ik }),
        fps: 30,
        duration: 10_000,
      })
      const timed = (run: () => void) => {
        const started = performance.now()
        run()
        return performance.now() - started
      }
      // the two are timed in turns: on GitHub's runner, busy with the other test workers, a
      // slow stretch fell on the baking rounds alone (1.66 times, ci.yml burn-ins, 2026-12-20)
      let sampling = Infinity
      let baking = Infinity
      for (let round = 0; round < 3; round += 1) {
        // the sampling pass every bake makes (the base revision's bake was this and a thinning)
        const sampled = timed(() => {
          const project = make()
          for (let frame = 0; frame <= 300; frame += 1) poseAt(project, (frame * 1000) / 30)
        })
        const baked = timed(() => {
          const project = make()
          boneAnimation(project, 'l0', { fps: 30, durationMs: 10_000 })
        })
        sampling = Math.min(sampling, sampled)
        baking = Math.min(baking, baked)
      }
      expect(baking).toBeLessThanOrEqual(sampling * 1.5)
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

describe('thinning baked samples', () => {
  it('a long run on one line is thinned in one pass, keeping the same samples', () => {
    // a 10-minute bake at 30 fps (Codex svg-blend2-r1, P2): every frame of a run was checked
    // again from the run's first sample
    const samples: BoneSample[] = Array.from({ length: 18_000 }, (_, i) => ({
      timeMs: (i * 1000) / 30,
      x: i * 0.01,
      y: 5,
      rotation: i < 9000 ? 0 : 90,
    }))
    let reads = 0
    const counted = new Proxy(samples, {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) reads += 1
        return Reflect.get(target, property, receiver)
      },
    })
    const kept = thinSamples(counted, { rotation: 0.05, position: 0.05 })
    expect(kept.map((sample) => samples.indexOf(sample))).toEqual([0, 8999, 9000, 17_999])
    expect(reads).toBeLessThan(10 * samples.length)
  })
})
