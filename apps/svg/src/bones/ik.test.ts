// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyMatrix, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Vec2 } from '../model/types'
import { mixRotation, softDistance, solveOneBone, solveTwoBone } from './ik'
import type { BoneLocal } from './types'

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

function local(bone: BoneLocal): Matrix {
  const radians = (bone.rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { a: cos, b: sin, c: -sin, d: cos, e: bone.x, f: bone.y }
}

function limb(parent: Matrix, a: BoneLocal, b: BoneLocal, lengthB: number) {
  const worldA = multiplyMatrices(parent, local(a))
  const worldB = multiplyMatrices(worldA, local(b))
  return {
    elbow: applyMatrix(worldB, { x: 0, y: 0 }),
    tip: applyMatrix(worldB, { x: lengthB, y: 0 }),
  }
}

function expectPoint(actual: Vec2, expected: Vec2, digits = 6) {
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
}

/** Which side of the line from `from` to `to` the point lies on. */
function side(from: Vec2, to: Vec2, point: Vec2): number {
  return Math.sign((to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x))
}

describe('bones IK', () => {
  // The child's offset is not on the parent's x axis, so its angle must be compensated.
  const a: BoneLocal = { x: 10, y: 20, rotation: 15 }
  const b: BoneLocal = { x: 30, y: 40, rotation: -50 }
  const lengthB = 40
  const parent: Matrix = { a: 0, b: 1, c: -1, d: 0, e: 100, f: 50 } // rotated 90°, moved

  it('two-bone IK reaches a target in range with either bend', () => {
    const pivot = applyMatrix(parent, { x: a.x, y: a.y })
    const target = { x: pivot.x + 30, y: pivot.y + 60 }
    const elbows: Vec2[] = []
    for (const bend of [1, -1] as const) {
      const solved = solveTwoBone(parent, a, b, lengthB, target, bend)
      const result = limb(
        parent,
        { ...a, rotation: solved.a },
        { ...b, rotation: solved.b },
        lengthB,
      )
      expectPoint(result.tip, target)
      expect(Math.hypot(result.elbow.x - pivot.x, result.elbow.y - pivot.y)).toBeCloseTo(50, 6)
      elbows.push(result.elbow)
    }
    expect(side(pivot, target, elbows[0])).toBe(-side(pivot, target, elbows[1]))
    expect(side(pivot, target, elbows[0])).not.toBe(0)
  })

  it('two-bone IK straightens toward a target out of reach and never returns NaN', () => {
    const pivot = applyMatrix(parent, { x: a.x, y: a.y })
    const target = { x: pivot.x + 300, y: pivot.y - 400 }
    const solved = solveTwoBone(parent, a, b, lengthB, target, 1)
    const result = limb(parent, { ...a, rotation: solved.a }, { ...b, rotation: solved.b }, lengthB)
    const direction = { x: 0.6, y: -0.8 }
    expectPoint(result.elbow, { x: pivot.x + 50 * direction.x, y: pivot.y + 50 * direction.y })
    expectPoint(result.tip, { x: pivot.x + 90 * direction.x, y: pivot.y + 90 * direction.y })

    // Too close: the limb folds as far as it can, still aiming at the target.
    const near = solveTwoBone(parent, a, b, lengthB, { x: pivot.x + 1, y: pivot.y }, -1)
    const folded = limb(parent, { ...a, rotation: near.a }, { ...b, rotation: near.b }, lengthB)
    expectPoint(folded.tip, { x: pivot.x + 10, y: pivot.y })

    const cases: [BoneLocal, number, Vec2][] = [
      [b, lengthB, pivot], // target on the pivot
      [{ ...b, x: 0, y: 0 }, lengthB, target], // zero l1
      [b, 0, target], // zero l2
      [{ x: 40, y: 0, rotation: 0 }, 40, pivot], // l1 = l2 and the target on the pivot
    ]
    for (const [child, length, point] of cases) {
      const values = solveTwoBone(parent, a, child, length, point, 1)
      expect(Number.isFinite(values.a)).toBe(true)
      expect(Number.isFinite(values.b)).toBe(true)
    }
    // Zero lengths leave the pose as it is.
    expect(solveTwoBone(parent, a, { ...b, x: 0, y: 0 }, lengthB, target, 1)).toEqual({
      a: a.rotation,
      b: b.rotation,
    })
    expect(solveTwoBone(parent, a, b, 0, target, 1)).toEqual({ a: a.rotation, b: b.rotation })
  })

  describe('softness', () => {
    const pivot = applyMatrix(parent, { x: a.x, y: a.y })
    // l1 = 50, l2 = 40: full reach 90; the target straight to the right at `distance`
    const tipAt = (distance: number, softness: number) => {
      const target = { x: pivot.x + distance, y: pivot.y }
      const solved = solveTwoBone(parent, a, b, lengthB, target, 1, softness)
      const tip = limb(
        parent,
        { ...a, rotation: solved.a },
        { ...b, rotation: solved.b },
        lengthB,
      ).tip
      return Math.hypot(tip.x - pivot.x, tip.y - pivot.y)
    }

    it('softness keeps a two-bone limb bent at full reach and straight at reach plus softness', () => {
      expect(tipAt(80, 10)).toBeCloseTo(80, 6) // below reach − softness: exact
      expect(tipAt(90, 10)).toBeLessThan(90 - 1) // at full reach: still bent
      expect(tipAt(100, 10)).toBeCloseTo(90, 6) // reach + softness: straight
      expect(tipAt(140, 10)).toBeCloseTo(90, 6)
      expect(tipAt(90, 0)).toBeCloseTo(90, 6) // no softness: the hard clamp
      expect(softDistance(95, 90, 10)).toBeCloseTo(80 + 10 * (1 - 0.25 * 0.25), 9)
    })

    it('softness is continuous across the reach boundary', () => {
      const h = 1e-4
      for (const at of [80, 100]) {
        const slopeBelow = (softDistance(at, 90, 10) - softDistance(at - h, 90, 10)) / h
        const slopeAbove = (softDistance(at + h, 90, 10) - softDistance(at, 90, 10)) / h
        expect(Math.abs(softDistance(at + h, 90, 10) - softDistance(at - h, 90, 10))).toBeLessThan(
          3 * h,
        )
        expect(slopeAbove).toBeCloseTo(slopeBelow, 2)
      }
      // a softness larger than the reach never returns NaN
      for (const distance of [0, 5, 90, 300])
        expect(Number.isFinite(tipAt(distance, 500))).toBe(true)
    })
  })

  it('mix blends the joint angles the short way', () => {
    expect(mixRotation(10, 50, 0)).toBe(10)
    expect(mixRotation(10, 50, 1)).toBe(50)
    expect(mixRotation(10, 50, 0.25)).toBe(20)
    // the solved turn is the one nearest the FK rotation, so the blend never spins
    expect(mixRotation(170, -170 + 360, 0.5)).toBe(180)
  })

  it('one-bone IK points at the target', () => {
    const rotation = solveOneBone(parent, a, { x: 0, y: 0 })
    const world = multiplyMatrices(parent, local({ ...a, rotation }))
    const pivot = applyMatrix(world, { x: 0, y: 0 })
    const along = applyMatrix(world, { x: 1, y: 0 })
    const distance = Math.hypot(pivot.x, pivot.y)
    expectPoint(
      { x: along.x - pivot.x, y: along.y - pivot.y },
      { x: -pivot.x / distance, y: -pivot.y / distance },
    )
    // A target on the pivot leaves the rotation as it is.
    expect(solveOneBone(parent, a, pivot)).toBe(a.rotation)
    // The answer stays within half a turn of the current rotation.
    expect(
      Math.abs(solveOneBone(IDENTITY, { x: 0, y: 0, rotation: 710 }, { x: -1, y: -0.01 }) - 710),
    ).toBeLessThanOrEqual(180)
  })
})
