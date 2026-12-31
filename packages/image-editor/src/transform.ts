// SPDX-License-Identifier: Apache-2.0
// Selection transforms (docs/spec/image-editor.md, Tools › Transform): the selection's
// box maps onto a quadrilateral through one homography, sampled bilinearly, so flip,
// rotate, scale and four-corner warp are the same function with different corners.
import { resting, sample, type Pixels } from './pixels'

export type Point = [number, number]
/** corners in order: top-left, top-right, bottom-right, bottom-left */
export type Quad = [Point, Point, Point, Point]
export type Box = [number, number, number, number]
type Matrix = number[] // 3 × 3, row-major

/** the box round a layer's content (its pixels that are not wholly transparent), or null */
export function contentBox(p: Pixels): Box | null {
  const r = resting.get(p)
  if (r) {
    const box = contentBox(r.pixels)
    return box && [box[0] + r.x, box[1] + r.y, box[2] + r.x, box[3] + r.y]
  }
  let [x0, y0, x1, y1] = [p.width, p.height, 0, 0]
  for (let y = 0; y < p.height; y++)
    for (let x = 0, i = y * p.width * 4 + 3; x < p.width; x++, i += 4)
      if (p.data[i]) {
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        if (y >= y1) y1 = y + 1
      }
  return x1 > x0 ? [x0, y0, x1, y1] : null
}

export function boxQuad([x0, y0, x1, y1]: Box): Quad {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]
}

/** the unit square onto `q` (Heckbert's closed form) */
function squareToQuad(q: Quad): Matrix {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const sx = x0 - x1 + x2 - x3
  const sy = y0 - y1 + y2 - y3
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9)
    return [x1 - x0, x2 - x1, x0, y1 - y0, y2 - y1, y0, 0, 0, 1]
  const dx1 = x1 - x2
  const dx2 = x3 - x2
  const dy1 = y1 - y2
  const dy2 = y3 - y2
  const den = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / den
  const h = (dx1 * sy - sx * dy1) / den
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
}

function multiply(a: Matrix, b: Matrix): Matrix {
  const out: number[] = []
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out.push(a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!)
  return out
}

function inverse(m: Matrix): Matrix {
  const [a, b, c, d, e, f, g, h, i] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ]
}

/** the homography taking `box` onto `quad` */
export function homography(box: Box, quad: Quad): Matrix {
  const [x0, y0, x1, y1] = box
  const toSquare = [1 / (x1 - x0), 0, -x0 / (x1 - x0), 0, 1 / (y1 - y0), -y0 / (y1 - y0), 0, 0, 1]
  return multiply(squareToQuad(quad), toSquare)
}

export function apply(m: Matrix, x: number, y: number): Point {
  const w = m[6]! * x + m[7]! * y + m[8]!
  return [(m[0]! * x + m[1]! * y + m[2]!) / w, (m[3]! * x + m[4]! * y + m[5]!) / w]
}

export const flipH = (q: Quad): Quad => [q[1], q[0], q[3], q[2]]
export const flipV = (q: Quad): Quad => [q[3], q[2], q[1], q[0]]

/** the corners turned by `degrees` (clockwise on screen) about their centre, or about `about` */
export function rotate(q: Quad, degrees: number, about?: Point): Quad {
  const [cx, cy] = about ?? [
    (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4,
    (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4,
  ]
  const r = (degrees * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  return q.map(([x, y]) => [
    cx + (x - cx) * cos - (y - cy) * sin,
    cy + (x - cx) * sin + (y - cy) * cos,
  ]) as Quad
}

/** the corners scaled by `k` about the point `about` */
export function scale(q: Quad, kx: number, ky: number, about: Point): Quad {
  return q.map(([x, y]) => [about[0] + (x - about[0]) * kx, about[1] + (y - about[1]) * ky]) as Quad
}

/**
 * the corners on whole pixels (Snap to pixels): each rounded after a millionth's rounding, so
 * corners that differ only by floating-point error (a quarter turn's half pixels) snap alike
 */
export const snapQuad = (q: Quad): Quad =>
  q.map((c) => c.map((v) => Math.round(Math.round(v * 1e6) / 1e6)) as Point) as Quad

/** whether the picture point (x, y) is inside the quadrilateral (crossings of a ray to its right) */
export function insideQuad(q: Quad, x: number, y: number): boolean {
  let inside = false
  q.forEach(([ax, ay], i) => {
    const [bx, by] = q[(i + 1) % 4]!
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside
  })
  return inside
}

/** the middles of the frame's sides (top, right, bottom, left): the edge handles */
export const edgeHandles = (q: Quad): Point[] =>
  q.map(([x, y], i) => [(x + q[(i + 1) % 4]![0]) / 2, (y + q[(i + 1) % 4]![1]) / 2])

/**
 * Moves the selected pixels of `p` (all of them without a mask) from `box` onto `quad`,
 * in place (`copy`: a copy of them, the pixels staying where they were); returns the moved
 * mask (the selection follows its pixels), null without one.
 */
export function transformPixels(
  p: Pixels,
  mask: Uint8Array | null,
  box: Box,
  quad: Quad,
  copy = false,
  /** sampled nearest-neighbour (Pixel art's Snap to pixels): no new colours */
  nearest = false,
): Uint8Array | null {
  const { lifted, liftedMask } = liftPixels(p, mask, box, copy)
  return placePixels(p, lifted, quad, liftedMask, undefined, nearest)
}

/**
 * Lifts the selected pixels of `p` (all of `box` without a mask) out of it into a picture
 * the size of `box` (`copy`: they stay in `p` too), with a mask's part in `liftedMask`.
 */
export function liftPixels(p: Pixels, mask: Uint8Array | null, box: Box, copy = false) {
  const { width, data } = p
  const [bx0, by0, bx1, by1] = box
  const bw = bx1 - bx0
  const bh = by1 - by0
  const lifted: Pixels = { width: bw, height: bh, data: new Uint8ClampedArray(bw * bh * 4) }
  if (!mask) {
    for (let y = 0; y < bh; y++) {
      const row = data.subarray(((y + by0) * width + bx0) * 4, ((y + by0) * width + bx1) * 4)
      lifted.data.set(row, y * bw * 4)
      if (!copy) for (let i = 3; i < row.length; i += 4) row[i] = 0
    }
    return { lifted }
  }
  const liftedMask: Pixels = { width: bw, height: bh, data: new Uint8ClampedArray(bw * bh * 4) }
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const q = (y + by0) * width + x + bx0
      const m = mask[q]!
      const i = (y * bw + x) * 4
      for (let c = 0; c < 3; c++) lifted.data[i + c] = data[q * 4 + c]!
      lifted.data[i + 3] = (data[q * 4 + 3]! * m) / 255
      if (!copy) data[q * 4 + 3] = (data[q * 4 + 3]! * (255 - m)) / 255
      liftedMask.data[i] = 255
      liftedMask.data[i + 3] = m
    }
  return { lifted, liftedMask }
}

/**
 * Draws `lifted` mapped from its own box onto `quad` over `p` (source-over), inside `clip`
 * (the whole picture by default); with `liftedMask`, returns the moved mask.
 */
export function placePixels(
  p: Pixels,
  lifted: Pixels,
  quad: Quad,
  liftedMask?: Pixels,
  clip: Box = [0, 0, p.width, p.height],
  /** sampled nearest-neighbour (Pixel art's Snap to pixels): no new colours */
  nearest = false,
): Uint8Array | null {
  const { width, height, data } = p
  const { width: bw, height: bh, data: from } = lifted
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = inverse(homography([0, 0, bw, bh], quad)) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  // Whole-pixel moves and flips need no interpolation.
  const [[mx, my], [x1, y1], [ex, ey], [x3, y3]] = quad
  const whole =
    Number.isInteger(mx) &&
    Number.isInteger(my) &&
    Math.abs(ex - mx) === bw &&
    Math.abs(ey - my) === bh &&
    x1 === ex &&
    y1 === my &&
    x3 === mx &&
    y3 === ey
  const xs = quad.map((c) => c[0])
  const ys = quad.map((c) => c[1])
  const dx0 = Math.max(0, clip[0], Math.floor(Math.min(...xs)))
  const dy0 = Math.max(0, clip[1], Math.floor(Math.min(...ys)))
  const dx1 = Math.min(width, clip[2], Math.ceil(Math.max(...xs)))
  const dy1 = Math.min(height, clip[3], Math.ceil(Math.max(...ys)))
  const moved = liftedMask ? new Uint8Array(width * height) : null
  for (let y = dy0; y < dy1; y++)
    for (let x = dx0; x < dx1; x++) {
      const q = y * width + x
      let r: number
      let g: number
      let b: number
      let a: number
      if (whole) {
        const k = ((ey < my ? my - y - 1 : y - my) * bw + (ex < mx ? mx - x - 1 : x - mx)) * 4
        if (moved) moved[q] = liftedMask!.data[k + 3]!
        r = from[k]!
        g = from[k + 1]!
        b = from[k + 2]!
        a = from[k + 3]!
      } else {
        // `apply` and `sample` written out: they made an array a pixel, seconds on a layer of
        // 50 megapixels
        const w = m6 * (x + 0.5) + m7 * (y + 0.5) + m8
        const sx = (m0 * (x + 0.5) + m1 * (y + 0.5) + m2) / w
        const sy = (m3 * (x + 0.5) + m4 * (y + 0.5) + m5) / w
        if (sx < 0 || sy < 0 || sx > bw || sy > bh) continue
        // clamped to the box, so the moved pixels keep crisp outer edges
        const cx = Math.min(bw - 1, Math.max(0, nearest ? Math.floor(sx) : sx - 0.5))
        const cy = Math.min(bh - 1, Math.max(0, nearest ? Math.floor(sy) : sy - 0.5))
        if (moved) moved[q] = sample(liftedMask!, cx, cy)[3]!
        const left = Math.floor(cx)
        const top = Math.floor(cy)
        const fx = cx - left
        const fy = cy - top
        r = g = b = a = 0
        let sum = 0
        for (let j = 0; j < 2; j++) {
          const wy = j ? fy : 1 - fy
          if (wy === 0) continue
          for (let i = 0; i < 2; i++) {
            const wx = i ? fx : 1 - fx
            if (wx === 0) continue
            const share = wx * wy
            sum += share
            const k = ((top + j) * bw + left + i) * 4
            const alpha = from[k + 3]! * share
            r += from[k]! * alpha
            g += from[k + 1]! * alpha
            b += from[k + 2]! * alpha
            a += alpha
          }
        }
        if (a > 0) {
          r /= a
          g /= a
          b /= a
          a /= sum
        }
      }
      // NaN too, on a warp's horizon
      if (!(a > 0)) continue
      const sa = a / 255
      const i = q * 4
      const da = data[i + 3]! / 255
      const oa = sa + da * (1 - sa)
      data[i] = (r * sa + data[i]! * da * (1 - sa)) / oa
      data[i + 1] = (g * sa + data[i + 1]! * da * (1 - sa)) / oa
      data[i + 2] = (b * sa + data[i + 2]! * da * (1 - sa)) / oa
      data[i + 3] = oa * 255
    }
  return moved
}
