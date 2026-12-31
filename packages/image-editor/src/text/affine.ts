// SPDX-License-Identifier: Apache-2.0
// A text's transform (docs/spec/image-editor.md, Tools › Text stays editable: a text keeps a
// transform): an affine matrix `[a, b, c, d, e, f]` in picture pixels, as a canvas's
// `setTransform` and Photoshop's type-layer transform take it (x' = a x + c y + e,
// y' = b x + d y + f). Shared by the text's drawing, its PSD type data and the Move tool's
// free transform, which reaches it through the box-to-quad homography of src/transform.ts.
import { boxQuad, homography, type Box, type Quad } from '../transform'

export type Affine = [number, number, number, number, number, number]

/** `p` after `q` */
export function compose(p: Affine, q: Affine): Affine {
  const [a, b, c, d, e, f] = p
  const [A, B, C, D, E, F] = q
  return [
    a * A + c * B,
    b * A + d * B,
    a * C + c * D,
    b * C + d * D,
    a * E + c * F + e,
    b * E + d * F + f,
  ]
}

/** where `m` takes the point (x, y) */
export const applied = (m: Affine, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

export const translate = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]

/** a `from`-sized picture turned by `degrees` (clockwise) about its centre, which lands on `to`'s centre */
export function turnAbout(degrees: number, from: readonly [number, number], to = from): Affine {
  const a = (degrees * Math.PI) / 180
  const turn: Affine = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]
  return compose(
    translate(to[0] / 2, to[1] / 2),
    compose(turn, translate(-from[0] / 2, -from[1] / 2)),
  )
}

/**
 * the map of `box` onto `quad` as an affine matrix, or null when it is not one (a four-corner
 * warp: the quad is no parallelogram)
 */
export function affineOf(box: Box, quad: Quad): Affine | null {
  const [p0, p1, p2, p3] = quad
  const size = Math.max(1, ...quad.flat().map(Math.abs))
  if (
    Math.abs(p0[0] + p2[0] - p1[0] - p3[0]) > 1e-6 * size ||
    Math.abs(p0[1] + p2[1] - p1[1] - p3[1]) > 1e-6 * size
  )
    return null
  const m = homography(box, quad)
  return [m[0]! / m[8]!, m[3]! / m[8]!, m[1]! / m[8]!, m[4]! / m[8]!, m[2]! / m[8]!, m[5]! / m[8]!]
}

/** true when `quad` is `box` moved, neither scaled, turned, flipped nor warped */
export function isMove(box: Box, quad: Quad): boolean {
  const from = boxQuad(box)
  const [dx, dy] = [quad[0][0] - from[0][0], quad[0][1] - from[0][1]]
  return quad.every(
    ([x, y], i) => Math.abs(x - from[i]![0] - dx) < 1e-6 && Math.abs(y - from[i]![1] - dy) < 1e-6,
  )
}
