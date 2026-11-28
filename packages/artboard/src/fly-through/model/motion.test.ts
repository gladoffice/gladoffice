// SPDX-License-Identifier: Apache-2.0
// The 3D object's pose between stops (docs/spec/fly-through.md, 3.2).
import { describe, expect, it } from 'vitest'
import type { ModelPose, ModelFlyThrough, FlyThroughStop } from '../../types-fly-through'
import { jumpTrack, flyThroughTrack } from '../track'
import { kind } from './index'
import { burstTurns, defaultPose, poseAt, quatOfPose } from './motion'

const frame = { width: 1600, height: 900 }
const model = (stops: Record<string, FlyThroughStop>): ModelFlyThrough => ({
  kind: 'model',
  src: 'data:model/gltf-binary;base64,AAAA',
  bounds: { center: [0, 0, 0], radius: 1 },
  stops,
})
const pose = (p: Partial<ModelPose>): ModelPose => ({
  x: 800,
  y: 450,
  size: 400,
  rx: 0,
  ry: 0,
  rz: 0,
  ...p,
})
const track = (stops: Record<string, FlyThroughStop>, ids = Object.keys(stops)) =>
  flyThroughTrack(
    model(stops),
    ids.map((id) => ({ id })),
    frame,
  )

/** the angle between two orientations, degrees */
const angleBetween = (a: ModelPose, b: ModelPose) => {
  const [qa, qb] = [quatOfPose(a), quatOfPose(b)]
  const dot = Math.abs(qa.reduce((s, v, i) => s + v * qb[i]!, 0))
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI
}

describe('the 3D object between stops', () => {
  it('straight interpolates the position and size and slerps the rotation', () => {
    const tr = track({
      a: { pose: pose({ x: 400, size: 200, ry: 0 }) },
      b: { pose: pose({ x: 1200, size: 600, ry: 90 }) },
    })
    const at = (t: number) => poseAt(tr, t)
    expect(at(0)).toMatchObject({ x: 400, size: 200, burst: 0, sx: 1, sy: 1 })
    expect(at(1)).toMatchObject({ x: 1200, size: 600 })
    const mid = at(0.5)
    expect(mid.x).toBeCloseTo(800)
    expect(mid.size).toBeCloseTo(400)
    expect(mid.ry).toBeCloseTo(45)
    // the turn is the shortest arc at an even pace
    const quarter = at(0.25)
    expect(angleBetween(at(0), quarter)).toBeCloseTo(22.5, 4)
    expect(angleBetween(quarter, mid)).toBeCloseTo(22.5, 4)
    // a turn of two axes is slerped too: the halfway pose is equally far from both ends
    const tilted = track({ a: { pose: pose({ rx: 60 }) }, b: { pose: pose({ ry: 120, rz: 30 }) } })
    const half = poseAt(tilted, 0.5)
    const [from, to] = [poseAt(tilted, 0), poseAt(tilted, 1)]
    expect(angleBetween(from, half)).toBeCloseTo(angleBetween(half, to), 4)
    expect(angleBetween(from, half) * 2).toBeCloseTo(angleBetween(from, to), 4)
  })

  it('a model jump slerps the shortest way from the leaving pose to the arriving one', () => {
    const tr = track({
      a: { pose: pose({ x: 400, ry: 0 }) },
      b: { pose: pose({ x: 1500, ry: 170, rx: 80 }) },
      c: { pose: pose({ x: 100, ry: -120 }) },
      d: { pose: pose({ x: 1200, ry: 60 }) },
    })
    const jump = jumpTrack(tr, 0, 3)
    const mid = poseAt(jump, 1.5)
    // straight from a to d, past nothing between
    expect(mid.x).toBeCloseTo(800)
    expect(mid.ry).toBeCloseTo(30)
    expect(mid.rx).toBeCloseTo(0)
    expect(angleBetween(poseAt(jump, 0), poseAt(jump, 1))).toBeCloseTo(20, 4)
    // back plays the same move
    expect(poseAt(jumpTrack(tr, 3, 0), 1.5).x).toBeCloseTo(800)
    // the slides cross-fade a into d
    expect(kind.planes(jump, 1.5).map((p) => p.index)).toEqual([0, 3])
  })

  it('spin adds one turn, bounce arcs and lands, burst flies apart and comes back', () => {
    const spin = track({ a: { pose: pose({}) }, b: { pose: pose({}), motion: 'spin' } })
    // the same pose at both ends: a quarter of the way it has turned 90° about the vertical
    expect(angleBetween(poseAt(spin, 0), poseAt(spin, 0.25))).toBeCloseTo(90, 4)
    expect(poseAt(spin, 0.25).ry).toBeCloseTo(90, 4)
    expect(angleBetween(poseAt(spin, 0), poseAt(spin, 0.5))).toBeCloseTo(180, 4)
    expect(angleBetween(poseAt(spin, 0), poseAt(spin, 1))).toBeCloseTo(0, 4)

    const bounce = track({
      a: { pose: pose({ y: 600 }) },
      b: { pose: pose({ y: 600 }), motion: 'bounce' },
    })
    // the arc's top is 0.35 of the frame's height above the path
    expect(poseAt(bounce, 0.5).y).toBeCloseTo(600 - 0.35 * 900)
    expect(poseAt(bounce, 0.5)).toMatchObject({ sx: 1, sy: 1 })
    // the squash over the last 12 %: deepest halfway through it, gone at rest
    const squash = poseAt(bounce, 0.94)
    expect(squash.sy).toBeCloseTo(0.9)
    expect(squash.sx).toBeCloseTo(1.05)
    expect(poseAt(bounce, 0.8)).toMatchObject({ sx: 1, sy: 1 })
    expect(poseAt(bounce, 1)).toMatchObject({ y: 600, sx: 1, sy: 1 })

    const burst = track({ a: { pose: pose({}) }, b: { pose: pose({ x: 1000 }), motion: 'burst' } })
    expect(poseAt(burst, 0).burst).toBe(0)
    expect(poseAt(burst, 0.25).burst).toBeGreaterThan(0)
    expect(poseAt(burst, 0.5).burst).toBeCloseTo(1)
    expect(poseAt(burst, 0.75).burst).toBeCloseTo(poseAt(burst, 0.25).burst)
    expect(poseAt(burst, 1).burst).toBe(0)
    expect(poseAt(burst, 0.5).x).toBeCloseTo(900)
    // the light mode plays burst as straight
    expect(poseAt(burst, 0.5, { light: true }).burst).toBe(0)
    // each mesh turns by a seeded amount: the same seed, the same turns
    expect(burstTurns(7, 3)).toEqual(burstTurns(7, 3))
    expect(burstTurns(7, 3)).not.toEqual(burstTurns(8, 3))
    for (const turn of burstTurns(7, 5)) {
      expect(Math.hypot(...turn.axis)).toBeCloseTo(1)
      expect(Math.abs(turn.angle)).toBeGreaterThan(0)
    }
  })

  it("a stop without a pose takes the previous stop's", () => {
    const tr = track({
      a: { pose: pose({ x: 300, rz: 20 }) },
      b: {},
      c: { pose: pose({ x: 900 }) },
    })
    expect(poseAt(tr, 1)).toMatchObject({ x: 300, rz: 20 })
    expect(poseAt(tr, 1.5).x).toBeCloseTo(600)
    // the first stop without a pose takes the default: centred on the frame
    const none = track({ a: {}, b: {} })
    expect(poseAt(none, 0)).toMatchObject(defaultPose(frame))
    expect(defaultPose(frame)).toMatchObject({ x: 800, y: 450 })
    // a fly-through with no stops has the default pose too
    expect(poseAt(track({}, []), 0)).toMatchObject(defaultPose(frame))
  })
})
