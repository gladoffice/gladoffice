// SPDX-License-Identifier: Apache-2.0
// Column-major 4 × 4 matrices as plain number arrays (three.js Matrix4.fromArray order, and
// CSS matrix3d's). Pure: no three.js, no DOM, so a light runtime can use it.

export type Mat4 = number[]
export type Vec3 = [number, number, number]

export const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** a · b (b applies first) */
export function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!
  return out
}

export const translate = ([x, y, z]: Vec3): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
export const scale = ([x, y, z]: Vec3): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]

/** a turn of `deg` degrees about axis 0 (x), 1 (y) or 2 (z) */
export function rotation(axis: 0 | 1 | 2, deg: number): Mat4 {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  if (axis === 0) return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]
  if (axis === 1) return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}

/** the inverse of an affine matrix (a turn, scale and move; the last row 0 0 0 1) */
export function invertAffine(m: Mat4): Mat4 {
  // the 3 × 3 part by row and column: a(r, c) = m[c * 4 + r]
  const a = (r: number, c: number) => m[c * 4 + r]!
  const cof = (r: number, c: number) => {
    const r1 = (r + 1) % 3
    const r2 = (r + 2) % 3
    const c1 = (c + 1) % 3
    const c2 = (c + 2) % 3
    return a(r1, c1) * a(r2, c2) - a(r1, c2) * a(r2, c1)
  }
  const det = a(0, 0) * cof(0, 0) + a(0, 1) * cof(0, 1) + a(0, 2) * cof(0, 2)
  if (!det) return [...IDENTITY]
  const out = [...IDENTITY]
  // the inverse's (r, c) is the cofactor of (c, r) over the determinant
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[c * 4 + r] = cof(c, r) / det
  const [tx, ty, tz] = apply(out, [m[12]!, m[13]!, m[14]!])
  out[12] = -tx
  out[13] = -ty
  out[14] = -tz
  return out
}

/** the point p moved by m */
export function apply(m: Mat4, [x, y, z]: Vec3): Vec3 {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ]
}
