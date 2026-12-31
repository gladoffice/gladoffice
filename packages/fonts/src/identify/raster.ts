// SPDX-License-Identifier: Apache-2.0
// Glyph outlines drawn as exact area coverage, the same in the browser and in Node
// (docs/spec/fonts.md, Identify a font).

/** closed polygons, each x, y, x, y, …, in font units, y up */
export type Outline = number[][]
export interface Mask {
  data: Float32Array
  width: number
  height: number
}
export type Box = readonly [number, number, number, number]

/** straight pieces a curve is drawn in: enough at the sizes words are compared at */
const STEPS = 6

/** a glyph's path commands (fontkit's) as polygons, moved by `dx` */
export function outlineOf(
  commands: readonly { command: string; args: number[] }[],
  dx = 0,
  dy = 0,
): Outline {
  const out: Outline = []
  let cur: number[] = []
  const close = () => {
    if (cur.length > 4) out.push(cur)
    cur = []
  }
  for (const { command, args } of commands) {
    if (command === 'closePath') continue
    if (command === 'moveTo') close()
    const p = args.map((v, i) => (i % 2 ? v + dy : v + dx))
    if (command === 'moveTo' || command === 'lineTo') {
      cur.push(p[0]!, p[1]!)
      continue
    }
    const [x0, y0] = [cur.at(-2)!, cur.at(-1)!]
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS
      const u = 1 - t
      if (command === 'quadraticCurveTo')
        cur.push(
          u * u * x0 + 2 * u * t * p[0]! + t * t * p[2]!,
          u * u * y0 + 2 * u * t * p[1]! + t * t * p[3]!,
        )
      else
        cur.push(
          u ** 3 * x0 + 3 * u * u * t * p[0]! + 3 * u * t * t * p[2]! + t ** 3 * p[4]!,
          u ** 3 * y0 + 3 * u * u * t * p[1]! + 3 * u * t * t * p[3]! + t ** 3 * p[5]!,
        )
    }
  }
  close()
  return out
}

/** x0, y0, x1, y1 of an outline, y up */
export function boundsOf(o: Outline): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of o)
    for (let i = 0; i < p.length; i += 2) {
      b[0] = Math.min(b[0], p[i]!)
      b[2] = Math.max(b[2], p[i]!)
      b[1] = Math.min(b[1], p[i + 1]!)
      b[3] = Math.max(b[3], p[i + 1]!)
    }
  return b
}

/** the coverage of `o` stretched so that its bounds fill `to`, in a w × h grid */
export function fill(o: Outline, to: Box, w: number, h: number): Mask {
  const [bx0, by0, bx1, by1] = boundsOf(o)
  const sx = (to[2] - to[0]) / (bx1 - bx0)
  const sy = (to[3] - to[1]) / (by1 - by0)
  const stride = w + 2
  const acc = new Float32Array(stride * h)
  // each edge adds its signed area to the pixels it crosses; the running sum of a row is the
  // coverage
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    if (y0 === y1) return
    const dir = y0 < y1 ? 1 : -1
    if (dir < 0) [x0, y0, x1, y1] = [x1, y1, x0, y0]
    const slope = (x1 - x0) / (y1 - y0)
    let x = y0 < 0 ? x0 - y0 * slope : x0
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
      const dy = Math.min(y + 1, y1) - Math.max(y, y0)
      const next = x + slope * dy
      const a = Math.min(w, Math.max(0, Math.min(x, next)))
      const b = Math.min(w, Math.max(0, Math.max(x, next)))
      const span = b - a
      for (let i = Math.floor(a); i <= Math.floor(b); i++) {
        const lo = Math.max(a, i)
        const hi = Math.min(b, i + 1)
        if (span > 0 && hi <= lo) continue
        const part = dir * dy * (span > 0 ? (hi - lo) / span : 1)
        const mid = (lo + hi) / 2 - i
        acc[y * stride + i]! += part * (1 - mid)
        acc[y * stride + i + 1]! += part * mid
      }
      x = next
    }
  }
  for (const p of o) {
    const at = (i: number): [number, number] => [
      to[0] + (p[i]! - bx0) * sx,
      to[1] + (by1 - p[i + 1]!) * sy,
    ]
    let last = at(p.length - 2)
    for (let i = 0; i < p.length; i += 2) {
      const next = at(i)
      edge(last[0], last[1], next[0], next[1])
      last = next
    }
  }
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0, sum = 0; x < w; x++) {
      sum += acc[y * stride + x]!
      data[y * w + x] = Math.min(1, Math.abs(sum))
    }
  return { data, width: w, height: h }
}
