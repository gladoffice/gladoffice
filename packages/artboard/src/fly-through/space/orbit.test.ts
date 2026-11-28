// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../../types-fly-through'
import { orbitPoints } from './orbit'

const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(...a.map((v, k) => v - b[k]!))

describe('orbits', () => {
  it('an orbit is a circle about the Sun through the body, in the plane nearest the horizontal', () => {
    const sun: Vec3 = [100, 50, -200]
    const at: Vec3 = [4100, 350, -3200]
    const points = orbitPoints(sun, at, 64)
    expect(points).toHaveLength(64)
    const r = dist(at, sun)
    for (const p of points) expect(dist(p, sun)).toBeCloseTo(r, 6)
    // it passes through the body
    expect(Math.min(...points.map((p) => dist(p, at)))).toBeLessThan(1e-6)
    // the plane holds the Sun–body line and a horizontal line across it
    const n = [0, 1, 2].map((k) => points[16]![k]! - sun[k]!)
    const u = [0, 1, 2].map((k) => at[k]! - sun[k]!)
    const normal = [
      u[1]! * n[2]! - u[2]! * n[1]!,
      u[2]! * n[0]! - u[0]! * n[2]!,
      u[0]! * n[1]! - u[1]! * n[0]!,
    ]
    const across = [-u[2]!, 0, u[0]!] // horizontal, across the Sun–body line
    const dot = normal[0]! * across[0]! + normal[1]! * across[1]! + normal[2]! * across[2]!
    expect(Math.abs(dot) / Math.hypot(...normal) / Math.hypot(...across)).toBeLessThan(1e-9)
    // a body level with the Sun orbits in the horizontal plane
    for (const p of orbitPoints(sun, [600, 50, -200], 12)) expect(p[1]).toBeCloseTo(50, 9)
  })

  it('a body straight above the Sun still gets a circle', () => {
    const points = orbitPoints([0, 0, 0], [0, 500, 0], 8)
    for (const p of points) expect(Math.hypot(...p)).toBeCloseTo(500, 6)
  })
})
