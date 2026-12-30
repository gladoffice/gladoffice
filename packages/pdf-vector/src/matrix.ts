// SPDX-License-Identifier: Apache-2.0

/** a b c d e f, as PDF and SVG write it: x′ = ax + cy + e, y′ = bx + dy + f */
export type Matrix = readonly [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

/** `outer ∘ inner`: a point goes through `inner` first */
export function compose(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer
  const [a2, b2, c2, d2, e2, f2] = inner
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f,
  ]
}

export const num = (value: number, precision = 1000): string => {
  const rounded = Math.round(value * precision) / precision
  return Object.is(rounded, -0) ? '0' : String(rounded)
}
export const matrixText = (m: Matrix, precision?: number): string =>
  `matrix(${m.map((v) => num(v, precision)).join(' ')})`

/** null for a matrix that flattens the plane */
export function invert(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  if (!det || !Number.isFinite(1 / det)) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** how much lengths grow, on average */
export const scaleOf = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

/** whether a circle stays a circle (within 1 %) */
export function keepsCircles(m: Matrix): boolean {
  const [a, b, c, d] = m
  const area = Math.abs(a * d - b * c)
  return (
    Math.abs(a * a + b * b - c * c - d * d) <= 0.02 * area && Math.abs(a * c + b * d) <= 0.01 * area
  )
}
