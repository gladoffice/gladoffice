// SPDX-License-Identifier: Apache-2.0
// Filled outlines from polygons by way of a raster: the map outlines (natural-earth.mjs) fill
// the land polygons into a grid, keep the cells they want, and trace the kept area back to rings.
// The trace of a union has no inner borders, which is the point: land is one filled shape.

/**
 * A grid of `width` × `height` cells, each `step` units wide, whose first cell starts at
 * (`x0`, `y0`); `cells` holds one byte per cell, row by row.
 */
export function makeGrid(x0, y0, width, height, step) {
  return { x0, y0, width, height, step, cells: new Uint8Array(width * height) }
}

/**
 * Sets to `value` every cell whose centre lies inside `rings` (even-odd over all of them).
 * `rings` are lists of [x, y] in the grid's units; open rings are closed.
 */
export function fillRings(grid, rings, value = 1) {
  const { x0, y0, width, height, step, cells } = grid
  const rows = Array.from({ length: height }, () => [])
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[(i + 1) % ring.length]
      if (ay === by) continue
      const top = Math.min(ay, by)
      const bottom = Math.max(ay, by)
      // Rows whose centre line y0 + (j + 0.5) step lies in [top, bottom).
      const first = Math.max(0, Math.ceil((top - y0) / step - 0.5))
      const last = Math.min(height - 1, Math.ceil((bottom - y0) / step - 0.5) - 1)
      for (let j = first; j <= last; j++) {
        const y = y0 + (j + 0.5) * step
        rows[j].push(ax + ((y - ay) * (bx - ax)) / (by - ay))
      }
    }
  }
  for (let j = 0; j < height; j++) {
    const xs = rows[j].sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - x0) / step - 0.5))
      const to = Math.min(width - 1, Math.ceil((xs[k + 1] - x0) / step - 0.5) - 1)
      for (let i = from; i <= to; i++) cells[j * width + i] = value
    }
  }
}

/**
 * Gives every cell the nearest non-zero value of `labels` (breadth first, four neighbours), so
 * a cell no labelled area covers takes the label of the closest one. Returns a new array.
 */
export function spreadLabels(grid, labels) {
  const { width, height } = grid
  const out = Uint8Array.from(labels)
  const queue = new Int32Array(width * height)
  let head = 0
  let tail = 0
  for (let c = 0; c < out.length; c++) if (out[c]) queue[tail++] = c
  while (head < tail) {
    const c = queue[head++]
    const x = c % width
    const neighbours = [x > 0 ? c - 1 : -1, x < width - 1 ? c + 1 : -1, c - width, c + width]
    for (const n of neighbours) {
      if (n < 0 || n >= out.length || out[n]) continue
      out[n] = out[c]
      queue[tail++] = n
    }
  }
  return out
}

/**
 * The boundary rings of the set cells, in grid units (cell corners), each clockwise on screen
 * (y down) around its area and the other way round a hole. Corners where two set cells touch
 * only diagonally keep the cells apart. Only the corners where a ring turns are kept.
 */
export function traceCells(grid) {
  const { width, height, cells } = grid
  const set = (x, y) => x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] !== 0
  const stride = width + 1
  // Up to two outgoing edges per corner: a direction 0..3 (+x, +y, −x, −y) plus one, 0 for none.
  const out = new Uint8Array(stride * (height + 1) * 2)
  const add = (x, y, dir) => {
    const v = (y * stride + x) * 2
    out[out[v] ? v + 1 : v] = dir + 1
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!set(x, y)) continue
      if (!set(x, y - 1)) add(x, y, 0)
      if (!set(x + 1, y)) add(x + 1, y, 1)
      if (!set(x, y + 1)) add(x + 1, y + 1, 2)
      if (!set(x - 1, y)) add(x, y + 1, 3)
    }
  const DX = [1, 0, -1, 0]
  const DY = [0, 1, 0, -1]
  const take = (x, y, from) => {
    const v = (y * stride + x) * 2
    const options = [out[v] - 1, out[v + 1] - 1].filter((d) => d >= 0)
    if (!options.length) return -1
    // Turn right first, then straight, then left: a diagonal touch stays two rings.
    const order = from < 0 ? options : [(from + 1) % 4, from, (from + 3) % 4]
    const dir = order.find((d) => options.includes(d)) ?? options[0]
    if (out[v] - 1 === dir) {
      out[v] = out[v + 1]
      out[v + 1] = 0
    } else out[v + 1] = 0
    return dir
  }
  const rings = []
  for (let v = 0; v < out.length; v += 2) {
    while (out[v]) {
      const sx = (v / 2) % stride
      const sy = Math.floor(v / 2 / stride)
      const ring = []
      let [x, y] = [sx, sy]
      let dir = take(x, y, -1)
      let previous = -1
      while (dir >= 0) {
        if (dir !== previous) ring.push([x, y])
        previous = dir
        x += DX[dir]
        y += DY[dir]
        if (x === sx && y === sy) break
        dir = take(x, y, dir)
      }
      rings.push(ring)
    }
  }
  return rings
}

/** The signed area of a ring (positive when clockwise on screen, y down). */
export function ringArea(ring) {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i]
    const [bx, by] = ring[(i + 1) % ring.length]
    sum += ax * by - bx * ay
  }
  return sum / 2
}

/** Douglas-Peucker on a closed ring: the corners that keep it within `tolerance`. */
export function simplifyRing(ring, tolerance) {
  if (ring.length <= 4) return ring
  // Split at the point farthest from the first, so the ring's two halves are open lines.
  let far = 0
  let best = -1
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1])
    if (d > best) [best, far] = [d, i]
  }
  const first = simplifyLine(ring.slice(0, far + 1), tolerance)
  const second = simplifyLine([...ring.slice(far), ring[0]], tolerance)
  return [...first.slice(0, -1), ...second.slice(0, -1)]
}

function simplifyLine(points, tolerance) {
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = points[a]
    const [bx, by] = points[b]
    const length = Math.hypot(bx - ax, by - ay)
    let far = -1
    let best = tolerance
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i]
      const d = length
        ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length
        : Math.hypot(px - ax, py - ay)
      if (d > best) [best, far] = [d, i]
    }
    if (far < 0) continue
    keep[far] = 1
    stack.push([a, far], [far, b])
  }
  return points.filter((_, i) => keep[i])
}

/**
 * Path data for rings in whole units: absolute moves, relative lines, each ring closed. A ring
 * that rounds to fewer than three distinct corners is left out.
 */
export function ringsPath(rings) {
  const parts = []
  for (const ring of rings) {
    const points = []
    for (const [x, y] of ring) {
      const p = [Math.round(x), Math.round(y)]
      const last = points[points.length - 1]
      if (!last || last[0] !== p[0] || last[1] !== p[1]) points.push(p)
    }
    while (
      points.length > 1 &&
      points[0][0] === points[points.length - 1][0] &&
      points[0][1] === points[points.length - 1][1]
    )
      points.pop()
    if (points.length < 3) continue
    let d = `M${points[0][0]} ${points[0][1]}l`
    for (let i = 1; i < points.length; i++) {
      const dx = points[i][0] - points[i - 1][0]
      const dy = points[i][1] - points[i - 1][1]
      d += `${i > 1 && dx >= 0 ? ' ' : ''}${dx}${dy >= 0 ? ' ' : ''}${dy}`
    }
    parts.push(`${d}z`)
  }
  return parts.join('')
}
