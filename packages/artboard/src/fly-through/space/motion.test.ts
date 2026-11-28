// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { SpaceObject, SpaceFlyThrough } from '../../types-fly-through'
import { jumpTrack, flyThroughTrack } from '../track'
import { objectPoseAt } from './motion'

const refs = ['a', 'b', 'c'].map((id) => ({ id }))
const track = flyThroughTrack({ kind: 'space' } as SpaceFlyThrough, refs, {
  width: 1920,
  height: 1080,
})
const object = (over: Partial<SpaceObject> = {}): SpaceObject => ({
  id: 'o',
  body: 'moon',
  pose: { at: [0, 0, 0] },
  poses: { b: { at: [1000, 0, 0], turn: [0, 90, 0], scale: 2 } },
  ...over,
})

describe('space objects', () => {
  it('objects travel to their pose per stop: straight, spin, bounce and burst', () => {
    const straight = objectPoseAt(object(), track, 0.5)
    expect(straight.at[0]).toBeCloseTo(500)
    expect(straight.scale).toBeCloseTo(1.5)
    expect(straight.burst).toBe(0)
    // a stop without a pose keeps the previous one
    expect(objectPoseAt(object(), track, 2).at).toEqual([1000, 0, 0])
    // at rest the stop's own turn: 90° about y
    const q = objectPoseAt(object(), track, 1).quat
    expect(q[1]).toBeCloseTo(Math.SQRT1_2)

    const motion = (m: string) => object({ poses: { b: { at: [1000, 0, 0], motion: m } } })
    // spin: a whole extra turn, so halfway it faces the other way
    expect(Math.abs(objectPoseAt(motion('spin'), track, 0.5).quat[3])).toBeCloseTo(0)
    const bounce = objectPoseAt(motion('bounce'), track, 0.5)
    expect(bounce.at[1]).toBeGreaterThan(300)
    expect(objectPoseAt(motion('bounce'), track, 0.95).sy).toBeLessThan(1)
    expect(objectPoseAt(motion('burst'), track, 0.5).burst).toBeCloseTo(1)
    expect(objectPoseAt(motion('burst'), track, 0.5, { light: true }).burst).toBe(0)
    // an unknown motion travels straight
    expect(objectPoseAt(motion('wobble'), track, 0.5).at[0]).toBeCloseTo(500)
  })

  it('a space jump moves the objects from the leaving pose to the arriving one', () => {
    const four = flyThroughTrack({ kind: 'space' } as SpaceFlyThrough, [...refs, { id: 'd' }], {
      width: 1920,
      height: 1080,
    })
    const o = object({
      poses: { b: { at: [5000, 0, 0] }, c: { at: [-5000, 0, 0] }, d: { at: [2000, 0, 0] } },
    })
    // the driver crosses b and c, the object goes straight from a's pose to d's
    expect(objectPoseAt(o, jumpTrack(four, 0, 3), 1.5).at[0]).toBeCloseTo(1000)
    expect(objectPoseAt(o, four, 1.5).at[0]).toBeCloseTo(0)
  })

  it('an object spins by the driver clock, and stands still for reduced motion', () => {
    const o = object({ poses: undefined, spin: 90 })
    expect(objectPoseAt(o, track, 1).quat[1]).toBeCloseTo(Math.SQRT1_2)
    expect(objectPoseAt(o, track, 1, { still: true }).quat[1]).toBeCloseTo(0)
  })
})
