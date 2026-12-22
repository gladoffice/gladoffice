// SPDX-License-Identifier: Apache-2.0
// The Batch convert map's arrows (docs/spec/conversions.md, 10.8): one route per box that holds
// a target, for the conversion map's core (`mountConvertMap`'s `route` option). Plain
// JavaScript with no imports, like the core; the Help site's maps draw per chip and never
// load it.

/** the routing grid's cell, in CSS pixels */
const CELL = 4
/** a turn costs as much as this many cells, so routes keep to few straight runs */
const TURN = 10
/** how far outside a box a route costs more, so it keeps off the border */
const HALO = 6
/** an arrow ends at least this far from a box's corner, so it reads as pointing at the box */
const CORNER = 16

/**
 * One route per target box: from the chosen chip to the nearest edge of each box that holds a
 * target, through the gutters between boxes where it can. A cheapest-path search on a grid of
 * CELL pixels over the map: the gutters and the map's margin cost 1 a cell, a halo of HALO
 * pixels around each box 3, another box's inside 6, the chosen box's own chips 12, and another
 * box's chips and every heading and summary are walls; each turn costs TURN. An arrow ends on
 * an edge, at least CORNER pixels from a corner. A box no route reaches gets a short straight
 * arrow that ends at its nearest edge. Returns each box's SVG path `d` and its length, in map
 * coordinates.
 * @param {HTMLElement} map
 * @param {HTMLElement} src the chosen chip
 * @param {HTMLElement[]} goals the target boxes
 * @param {number} fallback the short arrow's length
 */
export function routeToBoxes(map, src, goals, fallback) {
  const area = map.getBoundingClientRect()
  const pad = 4 * CELL
  const W = Math.ceil((area.width + 2 * pad) / CELL)
  const H = Math.ceil((area.height + 2 * pad) / CELL)
  const rect = (el) => {
    const r = el.getBoundingClientRect()
    return {
      l: r.left - area.left + pad,
      t: r.top - area.top + pad,
      r: r.right - area.left + pad,
      b: r.bottom - area.top + pad,
    }
  }
  const cost = new Float32Array(W * H).fill(1)
  const paint = (r, value, grow = 0) => {
    const x0 = Math.max(0, Math.floor((r.l - grow) / CELL))
    const x1 = Math.min(W, Math.ceil((r.r + grow) / CELL))
    const y0 = Math.max(0, Math.floor((r.t - grow) / CELL))
    const y1 = Math.min(H, Math.ceil((r.b + grow) / CELL))
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cost[y * W + x] = value
  }
  const own = src.closest('.cmap-box')
  const shown = (el) => !el.checkVisibility || el.checkVisibility()
  const boxes = [...map.querySelectorAll('.cmap-box')].filter(shown)
  // a halo just outside each box keeps a route off its border, in the middle of the gutter
  for (const b of boxes) paint(rect(b), 3, HALO)
  for (const b of boxes) paint(rect(b), b === own ? 2 : 6)
  for (const b of boxes)
    for (const chip of b.querySelectorAll('.cmap-node'))
      if (chip !== src) paint(rect(chip), b === own ? 12 : Infinity, b === own ? 0 : 2)
  for (const label of map.querySelectorAll('h3, summary'))
    if (shown(label)) paint(rect(label), Infinity, 2)
  const from = rect(src)
  paint(from, Infinity)
  // the goal cells: a ring one cell wide just outside each target box
  const goalOf = new Int16Array(W * H).fill(-1)
  const ends = goals.map(rect)
  ends.forEach((r, i) => {
    for (let y = Math.floor((r.t - CELL) / CELL); y < Math.ceil((r.b + CELL) / CELL); y++)
      for (let x = Math.floor((r.l - CELL) / CELL); x < Math.ceil((r.r + CELL) / CELL); x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue
        const cx = (x + 0.5) * CELL
        const cy = (y + 0.5) * CELL
        const inside = cx > r.l && cx < r.r && cy > r.t && cy < r.b
        // beside an edge, away from the corners
        const alongX = cx > r.l + CORNER && cx < r.r - CORNER
        const alongY = cy > r.t + CORNER && cy < r.b - CORNER
        if (!inside && (alongX || alongY) && cost[y * W + x] !== Infinity) goalOf[y * W + x] = i
      }
  })
  // Dijkstra over (cell, direction); directions: right, down, left, up
  const DX = [1, 0, -1, 0]
  const DY = [0, 1, 0, -1]
  const best = new Float32Array(W * H * 4).fill(Infinity)
  const prev = new Int32Array(W * H * 4).fill(-1)
  const heap = []
  const push = (d, s) => {
    heap.push([d, s])
    for (let i = heap.length - 1; i > 0;) {
      const j = (i - 1) >> 1
      if (heap[j][0] <= heap[i][0]) break
      ;[heap[i], heap[j]] = [heap[j], heap[i]]
      i = j
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length) {
      heap[0] = last
      for (let i = 0; ;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === i) break
        ;[heap[i], heap[m]] = [heap[m], heap[i]]
        i = m
      }
    }
    return top
  }
  // start: the cells around the chosen chip, leaving it outwards
  const sx0 = Math.floor(from.l / CELL)
  const sx1 = Math.ceil(from.r / CELL) - 1
  const sy0 = Math.floor(from.t / CELL)
  const sy1 = Math.ceil(from.b / CELL) - 1
  for (let y = sy0; y <= sy1; y++) {
    for (const [x, d] of [
      [sx0 - 1, 2],
      [sx1 + 1, 0],
    ])
      if (x >= 0 && x < W && cost[y * W + x] !== Infinity) {
        best[(y * W + x) * 4 + d] = 0
        push(0, (y * W + x) * 4 + d)
      }
  }
  for (let x = sx0; x <= sx1; x++)
    for (const [y, d] of [
      [sy0 - 1, 3],
      [sy1 + 1, 1],
    ])
      if (y >= 0 && y < H && cost[y * W + x] !== Infinity) {
        best[(y * W + x) * 4 + d] = 0
        push(0, (y * W + x) * 4 + d)
      }
  const found = new Array(goals.length).fill(-1)
  let left = goals.length
  while (heap.length && left) {
    const [d, s] = pop()
    if (d > best[s]) continue
    const cell = s >> 2
    const dir = s & 3
    const g = goalOf[cell]
    if (g >= 0 && found[g] < 0) {
      found[g] = s
      left--
    }
    const x = cell % W
    const y = (cell - x) / W
    for (let n = 0; n < 4; n++) {
      if (n === (dir + 2) % 4) continue
      const nx = x + DX[n]
      const ny = y + DY[n]
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const c = cost[ny * W + nx]
      if (c === Infinity) continue
      const nd = d + c + (n === dir ? 0 : TURN)
      const ns = (ny * W + nx) * 4 + n
      if (nd < best[ns]) {
        best[ns] = nd
        prev[ns] = s
        push(nd, ns)
      }
    }
  }
  const centre = (s) => {
    const cell = s >> 2
    const x = cell % W
    return [(x + 0.5) * CELL - pad, ((cell - x) / W + 0.5) * CELL - pad]
  }
  const done = (box, points) => ({ box, d: routePath(points), length: routeLength(points) })
  return goals.map((box, i) => {
    const r = ends[i]
    const near = (px, py) => [
      Math.min(Math.max(px, r.l - pad), r.r - pad),
      Math.min(Math.max(py, r.t - pad), r.b - pad),
    ]
    if (found[i] < 0) {
      // no clean route: a short arrow from the chosen chip's side to the box's nearest edge
      const cx = (from.l + from.r) / 2 - pad
      const cy = (from.t + from.b) / 2 - pad
      const [ex, ey] = near(cx, cy)
      const len = Math.hypot(ex - cx, ey - cy) || 1
      const k = Math.min(1, fallback / len)
      const points = [
        [ex - (ex - cx) * k, ey - (ey - cy) * k],
        [ex, ey],
      ]
      // the exact length: rounding must not put it under the caller's minimum, the fallback
      return { box, d: routePath(points), length: Math.min(len, fallback) }
    }
    const cells = []
    for (let s = found[i]; s >= 0; s = prev[s]) cells.push(centre(s))
    cells.reverse()
    // keep the corners only, then end on the box's edge
    const points = [cells[0]]
    for (let k = 1; k < cells.length - 1; k++) {
      const [a, b, c] = [cells[k - 1], cells[k], cells[k + 1]]
      if ((b[0] - a[0]) * (c[1] - b[1]) !== (b[1] - a[1]) * (c[0] - b[0])) points.push(b)
    }
    const last = cells[cells.length - 1]
    points.push(last, near(last[0], last[1]))
    return done(box, points)
  })
}

/** a route's SVG path: straight runs with rounded corners */
function routePath(points) {
  let d = `M${points[0][0]},${points[0][1]}`
  for (let k = 1; k < points.length - 1; k++) {
    const [a, b, c] = [points[k - 1], points[k], points[k + 1]]
    const la = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1
    const r = Math.min(8, la / 2, lc / 2)
    const p = [b[0] - ((b[0] - a[0]) / la) * r, b[1] - ((b[1] - a[1]) / la) * r]
    const q = [b[0] + ((c[0] - b[0]) / lc) * r, b[1] + ((c[1] - b[1]) / lc) * r]
    d += ` L${p[0]},${p[1]} Q${b[0]},${b[1]} ${q[0]},${q[1]}`
  }
  const end = points[points.length - 1]
  return `${d} L${end[0]},${end[1]}`
}

/** a route's length along its runs */
const routeLength = (points) =>
  points
    .slice(1)
    .reduce((sum, p, k) => sum + Math.hypot(p[0] - points[k][0], p[1] - points[k][1]), 0)
