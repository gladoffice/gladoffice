// SPDX-License-Identifier: Apache-2.0
/**
 * A road landscape's trackside props and gantries (docs/spec/slides-stage.md, 3.3,
 * Landscapes): rows of pines, tyre walls, armco, grandstands and cones along both sides of
 * the course, seeded per slot so the same prop stands at the same place whoever draws it; the
 * posts under every billboard, the start lights on the first and the chequered finish at the
 * last. Drawn with `destination-over` by the caller's order, nearest first. Pure 2D.
 */
import { mulberry32 } from '../../animation/random'
import { groundAt, mix, project, quad, type View } from './landscape-view'

export type PropKind =
  | 'pine'
  | 'tyres'
  | 'armco'
  | 'grandstand'
  | 'cone'
  | 'floodlight'
  | 'fence'
  | 'flags'
  | 'hut'
  | 'rock'

export interface PropRow {
  kind: PropKind
  /** units between slots along the course */
  spacing: number
  /** units from the course's edge to the row */
  offset: number
  /** rows a side (the light mode draws one); absent 1 */
  rows?: number
  /** a prop's height range, units; absent the kind's */
  height?: [number, number]
  /** the kind's colours (a pine: needles and snow; tyres: rubber and band; …) */
  colors?: string[]
  side?: 'both' | 'left' | 'right'
  /** Place a slot at each stop, or only at the first one, instead of a repeating row. */
  stops?: 'all' | 'first'
  /** A skating rink's padded fence instead of an open mesh panel. */
  padded?: boolean
  /** the share of slots left empty, 0–1; absent 0.18 */
  skip?: number
}

/** props farther than this (units) are not drawn: they have faded into the haze before it */
export const PROP_FAR = 22000

const HEIGHTS: Record<PropKind, [number, number]> = {
  pine: [650, 1150],
  tyres: [150, 150],
  armco: [110, 110],
  grandstand: [700, 900],
  cone: [90, 90],
  floodlight: [540, 540],
  fence: [112, 112],
  flags: [225, 245],
  hut: [300, 330],
  rock: [110, 290],
}

/** one prop to draw: where it stands, its height and its row's slot */
export interface PropSpot {
  row: PropRow
  x: number
  z: number
  height: number
  side: number
  /** the slot's seed, for the prop's own details */
  seed: number
}

/** the props of `row` in view of a camera at `camZ` (slot n at z ≈ −n·spacing) */
export function propSpots(
  row: PropRow,
  opts: {
    half: number
    course: (z: number) => { x: number }
    camZ: number
    stops?: readonly { z: number }[]
    light: boolean
    seed: number
  },
): PropSpot[] {
  const ahead = -opts.camZ
  const first = Math.max(0, Math.floor((ahead - 600) / row.spacing))
  const last = Math.ceil((ahead + PROP_FAR) / row.spacing)
  const rows = opts.light ? 1 : (row.rows ?? 1)
  const sides = row.side === 'left' ? [-1] : row.side === 'right' ? [1] : [-1, 1]
  const [lo, hi] = row.height ?? HEIGHTS[row.kind]
  const out: PropSpot[] = []
  const stops = row.stops === 'first' ? opts.stops?.slice(0, 1) : opts.stops
  for (let n = row.stops ? 0 : first; n <= (row.stops ? (stops?.length ?? 0) - 1 : last); n++)
    for (const side of sides)
      for (let r = 0; r < rows; r++) {
        const seed = opts.seed + n * 977 + (side + 1) * 131 + r * 7919
        const random = mulberry32(seed)
        if (random() < (row.skip ?? 0.18)) continue
        // walls and rails run on: their slots stand in line; the others scatter a little
        const solid = row.kind === 'tyres' || row.kind === 'armco' || row.kind === 'fence'
        const anchored = row.stops ? stops![n]!.z : undefined
        const z = anchored ?? -(n + (solid ? 0 : random() * 0.8)) * row.spacing
        if (anchored !== undefined && (z > opts.camZ + 600 || z < opts.camZ - PROP_FAR)) continue
        const out_ =
          opts.half +
          row.offset +
          r * row.spacing * 0.9 +
          (solid || row.stops ? 0 : random() * row.spacing * 0.7)
        out.push({
          row,
          x: opts.course(z).x + side * out_,
          z,
          height: lo + random() * (hi - lo),
          side,
          seed,
        })
      }
  return out
}

function pine(v: View, p: PropSpot, fade: number) {
  const base = project(v, p.x, groundAt(v, p.z), p.z)
  if (!base) return
  const [sx, sy, depth] = base
  const hpx = (p.height * v.f) / depth
  if (hpx < 1.5) return
  const wpx = hpx * 0.42
  if (sx < -wpx || sx > v.w + wpx) return
  const [needles = '#1f4d3a', snow = '#f7fbff'] = p.row.colors ?? []
  const green = mix(needles, v.haze, fade * 0.85)
  const white = mix(snow, v.haze, fade * 0.6)
  const ctx = v.ctx
  // three tiers, the top one drawn first (it lies over the ones below it)
  for (let tier = 0; tier < 3; tier++) {
    const top = sy - hpx * (1 - tier * 0.27)
    const bottom = sy - hpx * (0.38 - tier * 0.19)
    const half = wpx * (0.42 + tier * 0.29)
    ctx.fillStyle = white
    ctx.beginPath()
    ctx.moveTo(sx, top)
    ctx.lineTo(sx + half * 0.62, top + (bottom - top) * 0.55)
    ctx.lineTo(sx - half * 0.62, top + (bottom - top) * 0.55)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = green
    ctx.beginPath()
    ctx.moveTo(sx, top)
    ctx.lineTo(sx + half, bottom)
    ctx.lineTo(sx - half, bottom)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = mix('#4a3626', v.haze, fade * 0.85)
  ctx.fillRect(sx - wpx * 0.06, sy - hpx * 0.2, wpx * 0.12, hpx * 0.2)
}

/** a wall or rail along the course from the slot to the next, facing the course */
function wall(v: View, p: PropSpot, fade: number, top: string, body: string, band?: string) {
  const z0 = p.z
  const z1 = p.z - p.row.spacing
  const g0 = groundAt(v, z0)
  const g1 = groundAt(v, z1)
  const x0 = p.x
  const x1 = p.x + (v.course(z1).x - v.course(z0).x)
  const h = p.height
  const c = (s: string, k = 0.85) => mix(s, v.haze, fade * k)
  if (band) {
    // the band across the wall's middle, in front of its body
    quad(
      v,
      [
        [x0, g0 + h * 0.45, z0],
        [x1, g1 + h * 0.45, z1],
        [x1, g1 + h * 0.7, z1],
        [x0, g0 + h * 0.7, z0],
      ],
      c(band),
    )
  }
  quad(
    v,
    [
      [x0, g0 + h * 0.85, z0],
      [x1, g1 + h * 0.85, z1],
      [x1, g1 + h, z1],
      [x0, g0 + h, z0],
    ],
    c(top),
  )
  quad(
    v,
    [
      [x0, g0, z0],
      [x1, g1, z1],
      [x1, g1 + h, z1],
      [x0, g0 + h, z0],
    ],
    c(body),
  )
}

function tyres(v: View, p: PropSpot, fade: number) {
  const [rubber = '#1c1d20', band = '#d8d8d8'] = p.row.colors ?? []
  wall(v, p, fade, '#3a3c40', rubber, band)
}

function armco(v: View, p: PropSpot, fade: number) {
  const [steel = '#b9c0c8', post = '#6c737c'] = p.row.colors ?? []
  // the rail in the upper half of its height, on a post at the slot
  const g = groundAt(v, p.z)
  quad(
    v,
    [
      [p.x - 8, g, p.z],
      [p.x + 8, g, p.z],
      [p.x + 8, g + p.height * 0.6, p.z],
      [p.x - 8, g + p.height * 0.6, p.z],
    ],
    mix(post, v.haze, fade * 0.85),
  )
  const z1 = p.z - p.row.spacing
  const g1 = groundAt(v, z1)
  const x1 = p.x + (v.course(z1).x - v.course(p.z).x)
  quad(
    v,
    [
      [p.x, g + p.height * 0.55, p.z],
      [x1, g1 + p.height * 0.55, z1],
      [x1, g1 + p.height, z1],
      [p.x, g + p.height, p.z],
    ],
    mix(steel, v.haze, fade * 0.85),
  )
}

function grandstand(v: View, p: PropSpot, fade: number) {
  const [frame = '#e6e8ec', roof = '#c8312c', ...crowd] = p.row.colors ?? []
  const people = crowd.length
    ? crowd
    : ['#f2c14e', '#e85d75', '#4f86c6', '#ffffff', '#58b368', '#2b2d42']
  const len = p.row.spacing * 0.8
  const z0 = p.z
  const z1 = p.z - len
  const g = groundAt(v, z0)
  const out = 420 * p.side
  const c = (s: string) => mix(s, v.haze, fade * 0.85)
  // the roof over the top row, then the stepped face with the crowd, then the side wall
  quad(
    v,
    [
      [p.x + out, g + p.height + 60, z0],
      [p.x + out, g + p.height + 60, z1],
      [p.x + out * 0.3, g + p.height + 120, z1],
      [p.x + out * 0.3, g + p.height + 120, z0],
    ],
    c(roof),
  )
  if (!v.light && fade < 0.7) {
    const random = mulberry32(p.seed ^ 0x9e37)
    for (let row = 0; row < 6; row++)
      for (let i = 0; i < 14; i++) {
        const s = (row + 0.5) / 6
        const z = z0 - (i + 0.5) * (len / 14)
        const pt = project(v, p.x + out * s, g + p.height * s + 30, z)
        if (!pt) continue
        const r = (36 * v.f) / pt[2]
        if (r < 0.6) continue
        v.ctx.fillStyle = c(people[Math.floor(random() * people.length)]!)
        v.ctx.beginPath()
        v.ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2)
        v.ctx.fill()
      }
  }
  quad(
    v,
    [
      [p.x, g, z0],
      [p.x, g, z1],
      [p.x + out, g + p.height, z1],
      [p.x + out, g + p.height, z0],
    ],
    c(frame),
  )
  quad(
    v,
    [
      [p.x, g, z0],
      [p.x + out, g + p.height, z0],
      [p.x + out, g, z0],
    ],
    c('#9aa0a8'),
  )
}

function cone(v: View, p: PropSpot, fade: number) {
  const base = project(v, p.x, groundAt(v, p.z), p.z)
  if (!base) return
  const [sx, sy, depth] = base
  const hpx = (p.height * v.f) / depth
  if (hpx < 1) return
  const [body = '#ff7a1a', band = '#ffffff'] = p.row.colors ?? []
  const ctx = v.ctx
  ctx.fillStyle = mix(band, v.haze, fade * 0.8)
  ctx.fillRect(sx - hpx * 0.2, sy - hpx * 0.6, hpx * 0.4, hpx * 0.16)
  ctx.fillStyle = mix(body, v.haze, fade * 0.8)
  ctx.beginPath()
  ctx.moveTo(sx, sy - hpx)
  ctx.lineTo(sx + hpx * 0.32, sy)
  ctx.lineTo(sx - hpx * 0.32, sy)
  ctx.closePath()
  ctx.fill()
}

/** Low mesh panels along the course, or two-tone pads around the skating oval. */
function fence(v: View, p: PropSpot, fade: number) {
  const [rails = '#66849c', mesh = '#c3d5e3'] = p.row.colors ?? []
  if (p.row.padded) {
    wall(v, p, fade, mesh, rails, mesh)
    return
  }
  const z1 = p.z - p.row.spacing
  const x1 = p.x + v.course(z1).x - v.course(p.z).x
  const foot = project(v, p.x, groundAt(v, p.z), p.z)
  const head = project(v, p.x, groundAt(v, p.z) + p.height, p.z)
  const end = project(v, x1, groundAt(v, z1), z1)
  const top = project(v, x1, groundAt(v, z1) + p.height, z1)
  if (!foot || !head || !end || !top) return
  const ctx = v.ctx
  const line = (a: number[], b: number[]) => {
    ctx.moveTo(a[0]!, a[1]!)
    ctx.lineTo(b[0]!, b[1]!)
  }
  ctx.beginPath()
  ctx.strokeStyle = mix(rails, v.haze, fade * 0.85)
  ctx.lineWidth = Math.max(0.55 * v.k, (9 * v.f) / foot[2])
  line(foot, head)
  line(head, top)
  ctx.stroke()
  if (!v.light) {
    ctx.beginPath()
    ctx.strokeStyle = mix(mesh, v.haze, fade * 0.8)
    ctx.lineWidth = Math.max(0.4 * v.k, (3 * v.f) / foot[2])
    line(foot, top)
    line(head, end)
    ctx.stroke()
  }
}

/** Trackside silhouettes in prop-height coordinates; positive u faces towards the course. */
function iceProp(v: View, p: PropSpot, fade: number) {
  const at = project(v, p.x, groundAt(v, p.z), p.z)
  if (!at) return
  const [x, y, d] = at
  const h = (p.height * v.f) / d
  if (h < 1 || x + h * 2.5 < 0 || x - h * 2.5 > v.w) return
  const ctx = v.ctx
  const tone = (c: string) => mix(c, v.haze, fade * 0.88)
  const [base = '#536b82', accent = '#e7f2fa'] = p.row.colors ?? []
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(-p.side * h, h)
  if (p.row.kind === 'floodlight') {
    // Tilt the lamp into the course. At night, a translucent cone ends in a pool on the ice.
    ctx.fillStyle = tone(v.glow ?? accent)
    ctx.fillRect(0.03, -0.985, 0.16, 0.035)
    ctx.fillStyle = tone(base)
    ctx.fillRect(-0.018, -1, 0.036, 1)
    ctx.fillRect(-0.055, -1.035, 0.27, 0.065)
    if (v.glow) {
      ctx.fillStyle = v.glow
      ctx.globalAlpha = 0.19 * (1 - fade)
      ctx.beginPath()
      ctx.ellipse(0.87, -0.015, 0.65, 0.09, 0, 0, 2 * Math.PI)
      ctx.fill()
      if (!v.light) {
        ctx.globalAlpha = 0.075 * (1 - fade)
        ctx.beginPath()
        ctx.moveTo(0.04, -0.95)
        ctx.lineTo(0.18, -0.95)
        ctx.lineTo(1.5, -0.015)
        ctx.lineTo(0.22, -0.015)
        ctx.closePath()
        ctx.fill()
      }
    }
  } else if (p.row.kind === 'flags') {
    for (let i = 0; i < 3; i++) {
      const u = i * -0.28
      const top = -1 + i * 0.075
      ctx.fillStyle = tone(i === 1 ? accent : base)
      ctx.beginPath()
      ctx.moveTo(u, top)
      ctx.lineTo(u + 0.23, top + 0.07)
      ctx.lineTo(u, top + 0.19)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = tone('#667d8c')
      ctx.fillRect(u - 0.012, top, 0.024, -top)
    }
  } else if (p.row.kind === 'hut') {
    ctx.fillStyle = tone(v.glow ?? '#b1d3e4')
    ctx.fillRect(-0.54, -0.47, 0.43, 0.19)
    ctx.fillStyle = tone('#394e67')
    ctx.fillRect(0.14, -0.45, 0.21, 0.45)
    ctx.fillStyle = tone(accent)
    ctx.beginPath()
    ctx.moveTo(-0.88, -0.54)
    ctx.lineTo(-0.14, -1)
    ctx.lineTo(0.82, -0.58)
    ctx.lineTo(0.7, -0.52)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = tone(base)
    ctx.fillRect(-0.72, -0.59, 1.39, 0.59)
  } else {
    // A snow cap and a broken face on the same seeded boulder.
    const peak = -0.38 + mulberry32(p.seed)() * 0.46
    ctx.fillStyle = tone(accent)
    ctx.beginPath()
    ctx.moveTo(-0.85, -0.42)
    ctx.lineTo(peak, -1)
    ctx.lineTo(0.57, -0.79)
    ctx.lineTo(0.83, -0.38)
    ctx.lineTo(0.14, -0.56)
    ctx.lineTo(-0.13, -0.46)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = tone(base)
    ctx.beginPath()
    ctx.moveTo(-1.03, 0)
    ctx.lineTo(-0.85, -0.42)
    ctx.lineTo(peak, -1)
    ctx.lineTo(0.57, -0.79)
    ctx.lineTo(0.83, -0.38)
    ctx.lineTo(0.98, -0.04)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

const DRAW: Record<PropKind, (v: View, p: PropSpot, fade: number) => void> = {
  pine,
  tyres,
  armco,
  grandstand,
  cone,
  floodlight: iceProp,
  flags: iceProp,
  hut: iceProp,
  rock: iceProp,
  fence,
}

/** draws one prop, faded by its distance */
export function drawProp(v: View, p: PropSpot): void {
  const at = project(v, p.x, groundAt(v, p.z), p.z)
  const fade = at ? Math.min(1, at[2] / PROP_FAR) : 1
  DRAW[p.row.kind](v, p, fade)
}

/** a billboard as the gantries see it: its middle, its height (rise) and its place */
export interface Board {
  x: number
  y: number
  z: number
}

/** the half width of a billboard (a slide at scale 1), units */
const BOARD_HALF = 960
const BOARD_HALF_H = 540
const CHECKS = 12

/**
 * The two posts under a billboard, from its bottom edge to the ground, and the board's face
 * (`face`): seen from afar it is a screen on its gantry; it fades as the camera comes to rest
 * before it, so the slide at its stop shows the landscape behind it
 */
export function drawPosts(v: View, b: Board, color: string, face?: string): void {
  const g = groundAt(v, b.z)
  const bottom = b.y - BOARD_HALF_H
  const middle = project(v, b.x, b.y, b.z)
  if (face && middle) {
    const rest = (BOARD_HALF_H * v.f) / (v.h / 2)
    const alpha = Math.min(1, Math.max(0, (middle[2] - rest * 1.3) / (rest * 1.5)))
    if (alpha > 0) {
      v.ctx.globalAlpha = alpha
      quad(
        v,
        [
          [b.x - BOARD_HALF, b.y - BOARD_HALF_H, b.z - 2],
          [b.x + BOARD_HALF, b.y - BOARD_HALF_H, b.z - 2],
          [b.x + BOARD_HALF, b.y + BOARD_HALF_H, b.z - 2],
          [b.x - BOARD_HALF, b.y + BOARD_HALF_H, b.z - 2],
        ],
        face,
      )
      v.ctx.globalAlpha = 1
    }
  }
  if (bottom <= g) return
  for (const side of [-1, 1]) {
    const x = b.x + side * (BOARD_HALF - 90)
    quad(
      v,
      [
        [x - 26, g, b.z - 1],
        [x + 26, g, b.z - 1],
        [x + 26, bottom, b.z - 1],
        [x - 26, bottom, b.z - 1],
      ],
      color,
    )
  }
}

/**
 * Five start lights in a dark housing inside the top of the first board (the slide keeps its
 * top band free): red while the driver is below 0.05, green from there
 */
export function drawStartLights(v: View, b: Board, t: number): void {
  const on = t < 0.05 ? '#ff2b2b' : '#2bdc5a'
  const y = b.y + BOARD_HALF_H - 110
  for (let i = 0; i < 5; i++) {
    const p = project(v, b.x + (i - 2) * 150, y, b.z + 2)
    if (!p) return
    const r = (48 * v.f) / p[2]
    const glow = v.ctx.createRadialGradient(p[0], p[1], r * 0.2, p[0], p[1], r * 2.2)
    glow.addColorStop(0, on)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    v.ctx.fillStyle = on
    v.ctx.beginPath()
    v.ctx.arc(p[0], p[1], r, 0, Math.PI * 2)
    v.ctx.fill()
    if (!v.light) {
      v.ctx.globalAlpha = 0.6
      v.ctx.fillStyle = glow
      v.ctx.beginPath()
      v.ctx.arc(p[0], p[1], r * 2.2, 0, Math.PI * 2)
      v.ctx.fill()
      v.ctx.globalAlpha = 1
    }
  }
  quad(
    v,
    [
      [b.x - 400, y - 90, b.z + 1],
      [b.x + 400, y - 90, b.z + 1],
      [b.x + 400, y + 90, b.z + 1],
      [b.x - 400, y + 90, b.z + 1],
    ],
    '#15171b',
  )
}

/** chequered squares filling the world rectangle from (x0, z0) to (x1, z1) at height y */
function chequer(
  v: View,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  rows: number,
) {
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < CHECKS; c++) {
      const fx = (a: number) => x0 + ((x1 - x0) * a) / CHECKS
      const fr = (a: number) => a / rows
      const ya = y0 + (y1 - y0) * fr(r)
      const yb = y0 + (y1 - y0) * fr(r + 1)
      const za = z0 + (z1 - z0) * fr(r)
      const zb = z0 + (z1 - z0) * fr(r + 1)
      quad(
        v,
        [
          [fx(c), ya, za],
          [fx(c + 1), ya, za],
          [fx(c + 1), yb, zb],
          [fx(c), yb, zb],
        ],
        (r + c) % 2 ? '#111111' : '#f5f5f5',
      )
    }
}

/** the chequered banner inside the top of the last board and the stripe across the course under it */
export function drawFinish(v: View, b: Board, half: number): void {
  const top = b.y + BOARD_HALF_H
  chequer(v, b.x - BOARD_HALF, b.x + BOARD_HALF, top - 90, top, b.z + 2, b.z + 2, 2)
  const g = v.course(b.z).y + 2
  const mid = v.course(b.z).x
  chequer(v, mid - half, mid + half, g, g, b.z + 90, b.z - 90, 2)
}
