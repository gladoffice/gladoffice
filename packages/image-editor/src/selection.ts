// SPDX-License-Identifier: Apache-2.0
// Selections (docs/spec/image-editor.md, Document and Tools): a 0–255 mask a pixel.
import type { Pixels } from './pixels'

/** the largest RGB distance, √(3 · 255²), as Remove Background's By color measures it */
const MAX_DISTANCE = 441.68

/**
 * The pixels within `tolerance` (0–100 % of the largest colour distance) of the colour at
 * (x, y): those connected to it when `contiguous`, else all. Transparent pixels match each
 * other whatever their colour.
 */
export function selectByColor(
  p: Pixels,
  x: number,
  y: number,
  tolerance: number,
  contiguous = true,
): Uint8Array {
  const { width, height, data } = p
  const mask = new Uint8Array(width * height)
  x = Math.floor(x)
  y = Math.floor(y)
  if (x < 0 || y < 0 || x >= width || y >= height) return mask
  const seed = (y * width + x) * 4
  const ref = [data[seed]!, data[seed + 1]!, data[seed + 2]!, data[seed + 3]!]
  const max = (Math.max(0, Math.min(100, tolerance)) / 100) * MAX_DISTANCE
  const near = (q: number) => {
    const i = q * 4
    const a = data[i + 3]!
    if (a === 0 && ref[3] === 0) return true
    return (
      Math.hypot(data[i]! - ref[0]!, data[i + 1]! - ref[1]!, data[i + 2]! - ref[2]!, a - ref[3]!) <=
      max
    )
  }
  if (!contiguous) {
    for (let q = 0; q < width * height; q++) if (near(q)) mask[q] = 255
    return mask
  }
  const stack = [y * width + x]
  mask[stack[0]!] = 255
  while (stack.length) {
    const q = stack.pop()!
    const qx = q % width
    const visit = (n: number) => {
      if (!mask[n] && near(n)) {
        mask[n] = 255
        stack.push(n)
      }
    }
    if (qx > 0) visit(q - 1)
    if (qx < width - 1) visit(q + 1)
    if (q >= width) visit(q - width)
    if (q < width * (height - 1)) visit(q + width)
  }
  return mask
}

/** the opaque pixels within `tolerance` % of a colour, wherever they are (the agent's selectColor) */
export function nearColor(p: Pixels, rgb: readonly number[], tolerance: number): Uint8Array {
  const max = (tolerance / 100) * MAX_DISTANCE
  const mask = new Uint8Array(p.width * p.height)
  for (let q = 0; q < mask.length; q++) {
    const i = q * 4
    if (
      p.data[i + 3] &&
      Math.hypot(p.data[i]! - rgb[0]!, p.data[i + 1]! - rgb[1]!, p.data[i + 2]! - rgb[2]!) <= max
    )
      mask[q] = 255
  }
  return mask
}

export type SelectMode = 'replace' | 'add' | 'subtract'

/** how a new selection meets the current one: Shift adds, Alt subtracts */
export function selectMode(e: { shiftKey: boolean; altKey: boolean }): SelectMode {
  return e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace'
}

/** the rectangle between two corners, in any order, rounded to whole pixels and clipped */
export function rectMask(
  width: number,
  height: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) {
  const mask = new Uint8Array(width * height)
  const clip = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)))
  const x0 = clip(Math.min(ax, bx), width)
  const x1 = clip(Math.max(ax, bx), width)
  const y0 = clip(Math.min(ay, by), height)
  const y1 = clip(Math.max(ay, by), height)
  if (x0 < x1) for (let y = y0; y < y1; y++) mask.fill(255, y * width + x0, y * width + x1)
  return mask
}

/**
 * The inside of a freehand outline, closed by a straight line back to its start: non-zero
 * fill, with the edge antialiased (four scanlines a pixel row, exact cover along each).
 */
export function lassoMask(
  width: number,
  height: number,
  points: readonly (readonly [number, number])[],
) {
  const mask = new Uint8Array(width * height)
  const n = points.length
  if (n < 3) return mask
  const S = 4
  const cover = new Float32Array(width)
  let top = Infinity
  let bottom = -Infinity
  for (const [, y] of points) {
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const span = (a: number, b: number) => {
    a = Math.max(0, a)
    b = Math.min(width, b)
    if (b <= a) return
    const ia = Math.floor(a)
    const ib = Math.floor(b)
    if (ia === ib) return void (cover[ia]! += (b - a) / S)
    cover[ia]! += (ia + 1 - a) / S
    for (let i = ia + 1; i < ib; i++) cover[i]! += 1 / S
    if (ib < width) cover[ib]! += (b - ib) / S
  }
  const crossings: [number, number][] = []
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(bottom)); y++) {
    cover.fill(0)
    for (let s = 0; s < S; s++) {
      const sy = y + (s + 0.5) / S
      crossings.length = 0
      for (let i = 0; i < n; i++) {
        const [ax, ay] = points[i]!
        const [bx, by] = points[(i + 1) % n]!
        if (ay <= sy === by <= sy) continue
        crossings.push([ax + ((sy - ay) * (bx - ax)) / (by - ay), ay < by ? 1 : -1])
      }
      crossings.sort((a, b) => a[0] - b[0])
      let winding = 0
      let start = 0
      for (const [x, dir] of crossings) {
        if (!winding) start = x
        winding += dir
        if (!winding) span(start, x)
      }
    }
    for (let x = 0; x < width; x++) mask[y * width + x] = Math.round(Math.min(1, cover[x]!) * 255)
  }
  return mask
}

/** `a` with `b` added (Shift) or taken away (Alt) */
export function combine(a: Uint8Array | null, b: Uint8Array, how: SelectMode) {
  if (how === 'replace' || !a) return how === 'subtract' ? new Uint8Array(b.length) : b
  const out = new Uint8Array(a.length)
  for (let i = 0; i < a.length; i++)
    out[i] = how === 'add' ? Math.max(a[i]!, b[i]!) : Math.max(0, a[i]! - b[i]!)
  return out
}

export function invert(mask: Uint8Array | null, size: number): Uint8Array {
  const out = new Uint8Array(size)
  for (let i = 0; i < size; i++) out[i] = 255 - (mask ? mask[i]! : 255)
  return out
}

/** a `width` × `height` mask scaled (bilinear) to `toWidth` × `toHeight` */
export function scaleMask(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  toWidth: number,
  toHeight: number,
): Uint8Array {
  if (width === toWidth && height === toHeight) return Uint8Array.from(mask)
  const out = new Uint8Array(toWidth * toHeight)
  const kx = width / toWidth
  const ky = height / toHeight
  for (let y = 0; y < toHeight; y++) {
    const sy = Math.min(height - 1, Math.max(0, (y + 0.5) * ky - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(height - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < toWidth; x++) {
      const sx = Math.min(width - 1, Math.max(0, (x + 0.5) * kx - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(width - 1, x0 + 1)
      const fx = sx - x0
      const top = mask[y0 * width + x0]! * (1 - fx) + mask[y0 * width + x1]! * fx
      const bottom = mask[y1 * width + x0]! * (1 - fx) + mask[y1 * width + x1]! * fx
      out[y * toWidth + x] = Math.round(top * (1 - fy) + bottom * fy)
    }
  }
  return out
}

/** the smallest box holding every selected pixel, [x0, y0, x1, y1), or null when empty */
export function bounds(
  mask: Uint8Array,
  width: number,
  height: number,
): [number, number, number, number] | null {
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (mask[y * width + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1]
}

/** clears the selected pixels (Delete) */
export function clearSelected(p: Pixels, mask: Uint8Array | null): void {
  for (let q = 0; q < p.width * p.height; q++) {
    const m = mask ? mask[q]! : 255
    if (m) p.data[q * 4 + 3] = (p.data[q * 4 + 3]! * (255 - m)) / 255
  }
}

/**
 * Fills the selected pixels (or all) with an opaque colour, each by its mask value, over
 * what is there (Alt+Backspace and Ctrl+Backspace).
 */
export function fillSelected(p: Pixels, mask: Uint8Array | null, rgb: readonly number[]): void {
  const { data } = p
  for (let q = 0; q < p.width * p.height; q++) {
    const a = (mask ? mask[q]! : 255) / 255
    if (!a) continue
    const i = q * 4
    const da = data[i + 3]! / 255
    const oa = a + da * (1 - a)
    for (let c = 0; c < 3; c++) data[i + c] = (rgb[c]! * a + data[i + c]! * da * (1 - a)) / oa
    data[i + 3] = oa * 255
  }
}

/** a copy of the selected pixels, their alpha scaled by the mask (Layer via copy) */
export function copySelected(p: Pixels, mask: Uint8Array | null): Pixels {
  const data = new Uint8ClampedArray(p.data)
  if (mask)
    for (let q = 0; q < mask.length; q++) data[q * 4 + 3] = (data[q * 4 + 3]! * mask[q]!) / 255
  return { width: p.width, height: p.height, data }
}

/** a layer's alpha as a selection (Ctrl/⌘-click on its thumbnail) */
export function alphaMask(p: Pixels): Uint8Array {
  const mask = new Uint8Array(p.width * p.height)
  for (let q = 0; q < mask.length; q++) mask[q] = p.data[q * 4 + 3]!
  return mask
}

/** the mask moved by whole pixels (dx, dy); what leaves the picture is gone */
export function shiftMask(mask: Uint8Array, width: number, height: number, dx: number, dy: number) {
  const out = new Uint8Array(mask.length)
  for (let y = Math.max(0, dy); y < Math.min(height, height + dy); y++) {
    const from = (y - dy) * width
    const x0 = Math.max(0, dx)
    const x1 = Math.min(width, width + dx)
    out.set(mask.subarray(from + x0 - dx, from + x1 - dx), y * width + x0)
  }
  return out
}

/** the selection's outline as horizontal and vertical unit edges, [x0, y0, x1, y1] each */
export function outline(mask: Uint8Array, width: number, height: number): number[] {
  const on = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x]! >= 128
  const edges: number[] = []
  for (let y = 0; y <= height; y++) {
    let start = -1
    for (let x = 0; x <= width; x++) {
      const edge = x < width && on(x, y) !== on(x, y - 1)
      if (edge && start < 0) start = x
      if (!edge && start >= 0) {
        edges.push(start, y, x, y)
        start = -1
      }
    }
  }
  for (let x = 0; x <= width; x++) {
    let start = -1
    for (let y = 0; y <= height; y++) {
      const edge = y < height && on(x, y) !== on(x - 1, y)
      if (edge && start < 0) start = y
      if (!edge && start >= 0) {
        edges.push(x, start, x, y)
        start = -1
      }
    }
  }
  return edges
}

/**
 * The selection's outline as closed polylines, [x0, y0, x1, y1, …] each, ending where it
 * starts: the edges of `outline` joined end to end, so a dash pattern runs along a slanted
 * or curved edge instead of starting again at every pixel step (the marching ants)
 */
export function outlinePaths(mask: Uint8Array, width: number, height: number): number[][] {
  const edges = outline(mask, width, height)
  const count = edges.length / 4
  const key = (x: number, y: number) => y * (width + 1) + x
  // the edges at each corner point
  const at = new Map<number, number[]>()
  for (let i = 0; i < count; i++)
    for (const end of [0, 2]) {
      const k = key(edges[i * 4 + end]!, edges[i * 4 + end + 1]!)
      const list = at.get(k)
      if (list) list.push(i)
      else at.set(k, [i])
    }
  const used = new Uint8Array(count)
  const paths: number[][] = []
  for (let first = 0; first < count; first++) {
    if (used[first]) continue
    used[first] = 1
    const path = [
      edges[first * 4]!,
      edges[first * 4 + 1]!,
      edges[first * 4 + 2]!,
      edges[first * 4 + 3]!,
    ]
    for (;;) {
      const x = path[path.length - 2]!
      const y = path[path.length - 1]!
      const next = at.get(key(x, y))?.find((i) => !used[i])
      if (next === undefined) break
      used[next] = 1
      const e = next * 4
      // the edge's other end
      const far = edges[e] === x && edges[e + 1] === y ? 2 : 0
      path.push(edges[e + far]!, edges[e + far + 1]!)
    }
    paths.push(path)
  }
  return paths
}
