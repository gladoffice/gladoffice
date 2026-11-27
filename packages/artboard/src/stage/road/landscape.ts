// SPDX-License-Identifier: Apache-2.0
/**
 * A road theme's landscape (docs/spec/slides-stage.md, 3.3, Landscapes): sky, sun, clouds,
 * snow-capped mountains, the ground with the course's edges, rows of pines along it and
 * falling snow, painted on a 2D canvas with the road's camera. Everything is procedural and
 * seeded (no pictures, no WebGL), and painted under what is already on the canvas (the light
 * field): each part is drawn with `destination-over`, nearest first.
 */
import { mulberry32 } from '../../animation/random'
import type { Ctx2D } from '../../lightfield/draw'
import type { RoadCamera } from './camera'
import type { SkyStop } from './themes'

export interface Landscape {
  /** the sky from the frame's top (`at` 0) down to the horizon (`at` 0.5) */
  sky: SkyStop[]
  /** the sun: its place as shares of the frame, seen straight ahead; size in px of 1080 */
  sun?: { x: number; y: number; size: number; color: string }
  clouds?: { count: number; color: string; alpha: number; speed: number }
  /** far to near: each a ridge of peaks above the horizon, its snow above `snowline` */
  mountains?: { color: string; snow: string; height: number; snowline: number; peaks: number }[]
  /** the ground below the horizon: far (at the horizon) and near (the frame's bottom) */
  ground: { far: string; near: string; edges?: string }
  /** rows of pines along both sides of the course */
  trees?: {
    spacing: number
    offset: number
    rows: number
    height: [number, number]
    color: string
    snow: string
  }
  /** falling flakes: how many on the frame, their size in px of 1080 and fall in px a second */
  snow?: { count: number; size: number; speed: number }
}

/** the ground lies this far below the camera (the frame's bottom at rest) */
const GROUND = -540
/** trees farther than this (units) are not drawn; they fade into the haze before it */
const TREE_FAR = 22000
const RAD = Math.PI / 180

interface View {
  ctx: Ctx2D
  w: number
  h: number
  /** px a unit at a depth of one unit (the focal length in px) */
  f: number
  cam: RoadCamera
  /** the canvas's px of a 1080 px frame */
  k: number
  light: boolean
  /** the course's middle (x, units) at a place along it (z) */
  center: (z: number) => number
}

const hex = (c: string) => {
  const v = c.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16))
}
const mix = (a: string, b: string, p: number) => {
  const [x, y] = [hex(a), hex(b)]
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * p)).join(',')})`
}

/** a world point on the frame: px, and its depth (units); null behind the camera */
function project(v: View, x: number, y: number, z: number): [number, number, number] | null {
  const yaw = v.cam.yaw * RAD
  const dx = x - v.cam.x
  const dz = z - v.cam.z
  const depth = dx * Math.sin(yaw) - dz * Math.cos(yaw)
  if (depth < 20) return null
  const side = dx * Math.cos(yaw) + dz * Math.sin(yaw)
  return [v.w / 2 + (side * v.f) / depth, v.h / 2 - (y * v.f) / depth, depth]
}

const under = (ctx: Ctx2D) => (ctx.globalCompositeOperation = 'destination-over')

function snow(v: View, s: NonNullable<Landscape['snow']>, ms: number, seed: number) {
  const random = mulberry32(seed ^ 0x5a0f)
  const n = Math.round(v.light ? s.count / 3 : s.count)
  v.ctx.fillStyle = '#ffffff'
  for (let i = 0; i < n; i++) {
    const depth = 0.4 + random() * 0.6
    const size = s.size * v.k * depth
    const sway = Math.sin(ms / 900 + random() * 6.3) * 14 * v.k
    // falling by the clock, drifting sideways as the camera turns and flies
    const x = (random() * v.w + sway - v.cam.yaw * 40 * v.k + v.w * 4) % v.w
    const y =
      (random() * v.h + (ms / 1000) * s.speed * v.k * depth + v.cam.travel * 0.04 * depth) % v.h
    v.ctx.globalAlpha = 0.55 + 0.45 * depth
    v.ctx.beginPath()
    v.ctx.arc(x, y, size, 0, Math.PI * 2)
    v.ctx.fill()
  }
  v.ctx.globalAlpha = 1
}

/** a snowy pine standing at (x, z), `height` units tall, `haze` 0 near … 1 far */
function pine(
  v: View,
  t: NonNullable<Landscape['trees']>,
  x: number,
  z: number,
  height: number,
  haze: string,
) {
  const base = project(v, x, GROUND, z)
  if (!base) return
  const [sx, sy, depth] = base
  const fade = Math.min(1, depth / TREE_FAR)
  const s = v.f / depth
  const hpx = height * s
  if (hpx < 1.5) return
  const wpx = hpx * 0.42
  if (sx < -wpx || sx > v.w + wpx) return
  const green = mix(t.color, haze, fade * 0.85)
  const white = mix(t.snow, haze, fade * 0.6)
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
  ctx.fillStyle = mix('#4a3626', haze, fade * 0.85)
  ctx.fillRect(sx - wpx * 0.06, sy - hpx * 0.2, wpx * 0.12, hpx * 0.2)
}

/**
 * The trees standing in view of a camera at `camZ`: slot n along the road (z ≈ −n·spacing)
 * draws the same trees whoever draws it, on both sides of the course's middle
 */
export function treeSpots(
  t: NonNullable<Landscape['trees']>,
  opts: { half: number; center: (z: number) => number; camZ: number; light: boolean; seed: number },
): [number, number, number][] {
  const ahead = -opts.camZ
  const first = Math.max(0, Math.floor((ahead - 600) / t.spacing))
  const last = Math.ceil((ahead + TREE_FAR) / t.spacing)
  const rows = opts.light ? 1 : t.rows
  const out: [number, number, number][] = []
  for (let n = first; n <= last; n++)
    for (const side of [-1, 1])
      for (let row = 0; row < rows; row++) {
        const random = mulberry32(opts.seed + n * 977 + (side + 1) * 131 + row * 7919)
        if (random() < 0.18) continue
        const z = -(n + random() * 0.8) * t.spacing
        const x =
          opts.center(z) +
          side * (opts.half + t.offset + row * t.spacing * 0.9 + random() * t.spacing * 0.7)
        const height = t.height[0] + random() * (t.height[1] - t.height[0])
        out.push([x, z, height])
      }
  return out
}

function trees(
  v: View,
  t: NonNullable<Landscape['trees']>,
  half: number,
  haze: string,
  seed: number,
) {
  const stand = treeSpots(t, { half, center: v.center, camZ: v.cam.z, light: v.light, seed })
  // nearest first: each is drawn under the ones before it
  stand.sort((a, b) => b[1] - a[1])
  for (const [x, z, height] of stand) pine(v, t, x, z, height, haze)
}

function ground(v: View, g: Landscape['ground'], half: number) {
  const ctx = v.ctx
  if (g.edges) {
    ctx.strokeStyle = g.edges
    ctx.lineWidth = Math.max(1, 2 * v.k)
    for (const side of [-1, 1]) {
      ctx.beginPath()
      let started = false
      for (let d = 200; d < 30000; d *= 1.25) {
        const z = v.cam.z - d
        const p = project(v, v.center(z) + side * half, GROUND, z)
        if (!p) continue
        if (started) ctx.lineTo(p[0], p[1])
        else ctx.moveTo(p[0], p[1])
        started = true
      }
      ctx.stroke()
    }
  }
  const fill = ctx.createLinearGradient(0, v.h / 2, 0, v.h)
  fill.addColorStop(0, g.far)
  fill.addColorStop(1, g.near)
  ctx.fillStyle = fill
  ctx.fillRect(0, v.h / 2, v.w, v.h / 2)
}

/** the ridge's height (share of the frame's half height) at an angle, seeded */
function ridge(m: NonNullable<Landscape['mountains']>[number], a: number, seed: number) {
  const random = mulberry32(seed)
  let y = 0
  for (let i = 0; i < 4; i++) {
    const freq = m.peaks * (i + 1) * (0.6 + random() * 0.8)
    const phase = random() * 6.3
    y += Math.abs(Math.sin(a * freq + phase)) ** (1.4 + i * 0.3) / (i + 1.3)
  }
  return m.height * Math.min(1, y / 1.6)
}

function mountains(v: View, list: NonNullable<Landscape['mountains']>, seed: number) {
  const ctx = v.ctx
  const horizon = v.h / 2
  // nearest ridge first, each drawn under the ones before it
  list.forEach((_, j) => {
    const m = list[list.length - 1 - j]!
    const s = seed + (list.length - 1 - j) * 101
    const step = Math.max(4, v.w / 160)
    const tops: [number, number, number][] = []
    for (let x = -step; x <= v.w + step; x += step) {
      // far away: only the camera's turn moves them
      const a = Math.atan((x - v.w / 2) / v.f) + v.cam.yaw * RAD
      const hgt = ridge(m, a, s) * horizon
      const snowY = Math.max(0, hgt - m.snowline * horizon) * (0.75 + 0.25 * Math.sin(a * 40 + s))
      tops.push([x, horizon - hgt, horizon - hgt + snowY])
    }
    ctx.fillStyle = m.snow
    ctx.beginPath()
    tops.forEach(([x, top], i) => (i ? ctx.lineTo(x, top) : ctx.moveTo(x, top)))
    for (let i = tops.length - 1; i >= 0; i--)
      ctx.lineTo(tops[i]![0], Math.min(horizon, tops[i]![2]))
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = m.color
    ctx.beginPath()
    ctx.moveTo(tops[0]![0], horizon + 2)
    for (const [x, top] of tops) ctx.lineTo(x, top)
    ctx.lineTo(tops[tops.length - 1]![0], horizon + 2)
    ctx.closePath()
    ctx.fill()
  })
}

function clouds(v: View, c: NonNullable<Landscape['clouds']>, ms: number, seed: number) {
  const ctx = v.ctx
  const random = mulberry32(seed ^ 0xc10d)
  for (let i = 0; i < c.count; i++) {
    const size = (120 + random() * 220) * v.k
    const span = v.w + size * 4
    const x =
      ((((random() * span + (ms / 1000) * c.speed * v.k - v.cam.yaw * RAD * v.f * 0.9) % span) +
        span) %
        span) -
      size * 2
    const y = (0.06 + random() * 0.26) * v.h
    const puffs = 4 + Math.floor(random() * 4)
    for (let p = 0; p < puffs; p++) {
      const px = x + (random() - 0.5) * size * 1.6
      const py = y + (random() - 0.5) * size * 0.35
      const r = size * (0.3 + random() * 0.3)
      if (v.light) {
        ctx.globalAlpha = c.alpha
        ctx.fillStyle = c.color
      } else {
        const g = ctx.createRadialGradient(px, py, 0, px, py, r)
        g.addColorStop(0, c.color)
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.globalAlpha = c.alpha
        ctx.fillStyle = g
      }
      ctx.beginPath()
      ctx.ellipse(px, py, r, r * 0.6, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
}

function sky(v: View, l: Landscape) {
  const ctx = v.ctx
  if (l.sun) {
    const shift = -v.cam.yaw * RAD * v.f
    const x = l.sun.x * v.w + shift
    const y = l.sun.y * v.h
    const r = l.sun.size * v.k
    ctx.fillStyle = l.sun.color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    const glow = ctx.createRadialGradient(x, y, r, x, y, r * 7)
    glow.addColorStop(0, l.sun.color)
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.globalAlpha = 0.55
    ctx.fillStyle = glow
    ctx.fillRect(x - r * 7, y - r * 7, r * 14, r * 14)
    ctx.globalAlpha = 1
  }
  const g = ctx.createLinearGradient(0, 0, 0, v.h / 2)
  for (const s of l.sky) g.addColorStop(Math.min(1, s.at * 2), s.color)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, v.w, v.h / 2 + 2)
}

/**
 * Paint the landscape under the canvas's content, `w` × `h` px, the camera `cam`, the
 * course's half width `half` (units) about its middle `center(z)`, the driver's clock `ms`
 */
export function paintLandscape(
  ctx: Ctx2D,
  l: Landscape,
  cam: RoadCamera,
  w: number,
  h: number,
  opts: {
    half: number
    ms: number
    seed: number
    light: boolean
    center?: (z: number) => number
  },
): void {
  const v: View = {
    ctx,
    w,
    h,
    f: h / 2 / Math.tan(21 * RAD),
    cam,
    k: h / 1080,
    light: opts.light,
    center: opts.center ?? (() => 0),
  }
  ctx.save()
  under(ctx)
  const haze = l.ground.far
  if (l.snow) snow(v, l.snow, opts.ms, opts.seed)
  if (l.trees) trees(v, l.trees, opts.half, haze, opts.seed)
  ground(v, l.ground, opts.half)
  if (l.mountains) mountains(v, l.mountains, opts.seed)
  if (l.clouds) clouds(v, l.clouds, opts.ms, opts.seed)
  sky(v, l)
  ctx.restore()
}
