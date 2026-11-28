// SPDX-License-Identifier: Apache-2.0
// A body's orbit line (docs/spec/fly-through.md, 9.5): a circle about the Sun through the
// body, in the plane through the Sun–body line that is nearest the horizontal. Pure.
import type { Vec3 } from '../../types-fly-through'

/** `count` points of the circle about `sun` through `at`, the first at `at` */
export function orbitPoints(sun: Vec3, at: Vec3, count = 256): Vec3[] {
  const u = [at[0] - sun[0], at[1] - sun[1], at[2] - sun[2]] as const
  const r = Math.hypot(...u)
  // across the line, horizontal: up × u (any horizontal line when the body is straight above)
  let v: Vec3 = [-u[2], 0, u[0]]
  const h = Math.hypot(...v)
  v = h > 1e-9 * r ? (v.map((c) => (c / h) * r) as Vec3) : [r, 0, 0]
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count
    const c = Math.cos(a)
    const s = Math.sin(a)
    return [0, 1, 2].map((k) => sun[k]! + u[k]! * c + v[k]! * s) as Vec3
  })
}
