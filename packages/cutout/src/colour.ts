// SPDX-License-Identifier: Apache-2.0
// Remove Background › By color (docs/spec/editors.md, Remove Background): pixels close to
// a colour become transparent, those connected to the picture's edges or all.

export interface Pixels {
  width: number
  height: number
  /** RGBA, 4 bytes a pixel */
  data: Uint8ClampedArray
}

/**
 * A copy of `p` whose fully transparent pixels hold no colour, for every file written: Remove
 * background keeps the colours under alpha 0 while editing, and a file must not carry them
 * (docs/spec/image-editor.md, Formats, Hidden colours). `p` itself when nothing is hidden.
 */
export function withoutHiddenColour(p: Pixels): Pixels {
  const d = p.data
  let out: Uint8ClampedArray | undefined
  for (let i = 0; i < d.length; i += 4)
    if (d[i + 3] === 0 && (d[i] || d[i + 1] || d[i + 2])) {
      out ??= new Uint8ClampedArray(d)
      out[i] = out[i + 1] = out[i + 2] = 0
    }
  return out ? { width: p.width, height: p.height, data: out } : p
}

/** the picture's background colour: the most common of its four corners */
export function cornerColor({ width, height, data }: Pixels): [number, number, number] {
  const at = (x: number, y: number) => {
    const i = (y * width + x) * 4
    return [data[i]!, data[i + 1]!, data[i + 2]!] as [number, number, number]
  }
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)]
  const key = (c: number[]) => c.join(',')
  const count = new Map<string, number>()
  for (const c of corners) count.set(key(c), (count.get(key(c)) ?? 0) + 1)
  return corners.reduce((best, c) => (count.get(key(c))! > count.get(key(best))! ? c : best))
}

/**
 * Make transparent every pixel within `tolerance` (0–100: % of the largest colour
 * distance) of `color`: only the ones reached from the edges through such pixels when
 * `fromEdges` (a subject in the same colour keeps its inside), else all of them. Edge
 * pixels half as close fade, so cut lines are not jagged. Returns how many it cleared.
 */
export function removeBackground(
  pixels: Pixels,
  color: [number, number, number],
  tolerance: number,
  fromEdges = true,
): number {
  const { width, height, data } = pixels
  const max = (tolerance / 100) * 441.68 // √(3 · 255²)
  const distance = (p: number) =>
    Math.hypot(data[p * 4]! - color[0], data[p * 4 + 1]! - color[1], data[p * 4 + 2]! - color[2])
  const near = (p: number) => distance(p) <= max
  const clear = new Uint8Array(width * height)
  if (fromEdges) {
    const stack: number[] = []
    const push = (p: number) => {
      if (!clear[p] && near(p)) {
        clear[p] = 1
        stack.push(p)
      }
    }
    for (let x = 0; x < width; x++) {
      push(x)
      push((height - 1) * width + x)
    }
    for (let y = 0; y < height; y++) {
      push(y * width)
      push(y * width + width - 1)
    }
    while (stack.length) {
      const p = stack.pop()!
      const x = p % width
      if (x > 0) push(p - 1)
      if (x < width - 1) push(p + 1)
      if (p >= width) push(p - width)
      if (p < width * (height - 1)) push(p + width)
    }
  } else for (let p = 0; p < width * height; p++) if (near(p)) clear[p] = 1
  let cleared = 0
  for (let p = 0; p < width * height; p++) {
    if (clear[p]) {
      data[p * 4 + 3] = 0
      cleared++
      continue
    }
    // a soft edge: pixels beside a cleared one, a little farther than the tolerance
    const x = p % width
    const beside =
      (x > 0 && clear[p - 1]) ||
      (x < width - 1 && clear[p + 1]) ||
      (p >= width && clear[p - width]) ||
      (p < width * (height - 1) && clear[p + width])
    if (beside && max > 0) {
      const d = distance(p)
      if (d < max * 1.5) data[p * 4 + 3] = Math.round((data[p * 4 + 3]! * (d - max)) / (max * 0.5))
    }
  }
  return cleared
}
