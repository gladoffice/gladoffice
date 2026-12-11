// SPDX-License-Identifier: Apache-2.0
// Douglas–Peucker: the data tool on degrees, the map builder on pixels.

/** the points of a line that stay within `tolerance` of it, its ends kept */
export function simplify<P extends readonly [number, number]>(points: P[], tolerance: number): P[] {
  if (points.length < 4) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = points[a]!
    const [bx, by] = points[b]!
    const len = Math.hypot(bx - ax, by - ay)
    let far = -1
    let farD = tolerance
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i]!
      const d = len
        ? Math.abs((by - ay) * (x - ax) - (bx - ax) * (y - ay)) / len
        : Math.hypot(x - ax, y - ay)
      if (d > farD) {
        far = i
        farD = d
      }
    }
    if (far > 0) {
      keep[far] = 1
      stack.push([a, far], [far, b])
    }
  }
  return points.filter((_, i) => keep[i])
}
