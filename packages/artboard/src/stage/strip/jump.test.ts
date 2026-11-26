// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  coinPop,
  feetAt,
  heroPose,
  jumpArcs,
  walkFrame,
  walkPhase,
  type Obstacle,
} from './jump'

const H = 200
const block = (left: number, w: number, h: number, role: Obstacle['role'] = 'block'): Obstacle => ({
  role,
  left,
  right: left + w,
  bottom: 0,
  top: h,
})

/** the lowest the feet go over [a, b], sampled every px */
const lowest = (arcs: ReturnType<typeof jumpArcs>, obstacles: Obstacle[], a: number, b: number) => {
  let min = Infinity
  for (let x = a; x <= b; x++) min = Math.min(min, feetAt(arcs, obstacles, x))
  return min
}

describe('the platformer hero', () => {
  it("the hero's feet never slide: the walk phase is the distance over the stride", () => {
    const stride = 0.9 * H
    // one stride walked is one cycle, wherever it starts and however fast it is walked
    for (const x of [0, 37, 410, 1234.5]) {
      expect(walkPhase(x + stride, H)).toBeCloseTo(walkPhase(x, H), 9)
      expect(walkPhase(x + stride / 4, H)).toBeCloseTo((walkPhase(x, H) + 0.25) % 1, 9)
    }
    // the phase depends on the distance only: a fast and a slow move pass the same frames
    const frames = (step: number) => {
      const seen: number[] = []
      for (let x = 0; x <= stride; x += step) seen.push(walkFrame(x, H, 8))
      return [...new Set(seen)]
    }
    expect(frames(1)).toEqual(frames(7))
    expect(frames(1)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    // going back walks the cycle backwards
    expect(walkFrame(stride - 1, H, 8)).toBe(7)
  })

  it('the hero jumps each block, hazard and gap with the clearance and lands past it', () => {
    for (const obstacle of [
      block(1000, 64, 64),
      block(1000, 300, 90),
      block(1000, 80, 40, 'hazard'),
      { ...block(1000, 240, 0, 'gap') },
    ]) {
      const obstacles = [obstacle]
      const arcs = jumpArcs(obstacles, H)
      expect(arcs).toHaveLength(1)
      const arc = arcs[0]!
      // takes off 0.6 H before and lands 0.6 H past it, back on the ground
      expect(arc.x0).toBeCloseTo(obstacle.left - 0.6 * H)
      expect(arc.x1).toBeCloseTo(obstacle.right + 0.6 * H)
      expect(feetAt(arcs, obstacles, arc.x0 - 1)).toBe(0)
      expect(feetAt(arcs, obstacles, arc.x1 + 1)).toBe(0)
      // over it, the feet clear its top by the clearance everywhere
      expect(lowest(arcs, obstacles, obstacle.left, obstacle.right)).toBeGreaterThanOrEqual(
        obstacle.top + 0.25 * H - 1e-6,
      )
      // the poses: crouch, rise, fall, land
      expect(heroPose(arcs, obstacles, arc.x0 + 2, H, 1)).toBe('jump-crouch')
      expect(heroPose(arcs, obstacles, arc.x0 + 0.3 * (arc.x1 - arc.x0), H, 1)).toBe('jump-up')
      expect(heroPose(arcs, obstacles, arc.x0 + 0.7 * (arc.x1 - arc.x0), H, 1)).toBe('jump-down')
      expect(heroPose(arcs, obstacles, arc.x1 + 5, H, 1)).toBe('land')
      expect(heroPose(arcs, obstacles, arc.x1 + H, H, 1)).toBe('walk')
      expect(heroPose(arcs, obstacles, arc.x1 + H, H, 0)).toBe('idle')
    }
  })

  it('a step makes the hero jump up onto it and down off it', () => {
    const step: Obstacle = { role: 'step', left: 1000, right: 1800, bottom: 0, top: 80 }
    const arcs = jumpArcs([step], H)
    expect(arcs).toHaveLength(2)
    const [up, down] = arcs
    // up: from the ground onto the step, landing 0.6 H in, clearing its edge
    expect(up!.x0).toBeCloseTo(1000 - 0.6 * H)
    expect(up!.x1).toBeCloseTo(1000 + 0.6 * H)
    expect(feetAt(arcs, [step], up!.x1 + 1)).toBe(80)
    expect(feetAt(arcs, [step], 1000)).toBeGreaterThanOrEqual(80 + 0.25 * H - 1e-6)
    // walking along the step's top
    expect(feetAt(arcs, [step], 1400)).toBe(80)
    // down: takes off at its right edge and lands on the ground
    expect(down!.x0).toBeCloseTo(1800)
    expect(feetAt(arcs, [step], down!.x1 + 1)).toBe(0)
    expect(feetAt(arcs, [step], 1800 + 0.2 * H)).toBeGreaterThan(80)
  })

  it('overlapping jumps merge into one arc', () => {
    const obstacles = [block(1000, 64, 64), block(1150, 64, 120, 'hazard')]
    const arcs = jumpArcs(obstacles, H)
    expect(arcs).toHaveLength(1)
    expect(arcs[0]!.x0).toBeCloseTo(1000 - 0.6 * H)
    expect(arcs[0]!.x1).toBeCloseTo(1214 + 0.6 * H)
    // both are cleared, the higher one with the clearance
    expect(lowest(arcs, obstacles, 1150, 1214)).toBeGreaterThanOrEqual(120 + 0.25 * H - 1e-6)
    expect(lowest(arcs, obstacles, 1000, 1064)).toBeGreaterThanOrEqual(64)
    // far apart, two arcs
    expect(jumpArcs([block(1000, 64, 64), block(2000, 64, 64)], H)).toHaveLength(2)
  })

  it('a coin pops when the hero passes it and comes back going back', () => {
    const coin = { left: 1000, right: 1040 }
    // shown until the hero passes its middle
    expect(coinPop(900, coin, H)).toEqual({ scale: 1, opacity: 1 })
    expect(coinPop(1020, coin, H)).toEqual({ scale: 1, opacity: 1 })
    // pops over the next 0.3 H of travel
    const half = coinPop(1020 + 0.15 * H, coin, H)
    expect(half.scale).toBeCloseTo(1.2)
    expect(half.opacity).toBeCloseTo(0.5)
    expect(coinPop(1020 + 0.3 * H, coin, H).opacity).toBe(0)
    expect(coinPop(5000, coin, H).opacity).toBe(0)
    // a function of the hero's x: going back brings it back
    expect(coinPop(1000, coin, H)).toEqual({ scale: 1, opacity: 1 })
    // a coin high above the ground is jumped for: the hero's chest meets its middle
    const high: Obstacle = { role: 'coin', left: 1000, right: 1040, bottom: 200, top: 240 }
    const arcs = jumpArcs([high], H)
    expect(arcs).toHaveLength(1)
    expect(feetAt(arcs, [high], 1020) + 0.6 * H).toBeCloseTo(220, 0)
    // a coin at chest height is walked through
    expect(jumpArcs([{ ...high, bottom: 80, top: 120 }], H)).toHaveLength(0)
  })
})
