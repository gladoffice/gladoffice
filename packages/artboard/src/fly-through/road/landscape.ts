// SPDX-License-Identifier: Apache-2.0
/**
 * A road theme's landscape (docs/spec/fly-through.md, 3.3, Landscapes): sky, sun, clouds,
 * snow-capped mountains, the ground with the course's edges, rows of pines along it and
 * falling snow, painted on a 2D canvas with the road's camera. Everything is procedural and
 * seeded (no pictures, no WebGL), and painted under what is already on the canvas (the light
 * field): each part is drawn with `destination-over`, nearest first.
 */
import { mulberry32 } from '../../animation/random'
import type { Ctx2D } from '../../lightfield/draw'
import type { RoadCamera } from './camera'
import { FOREGROUND_MARGIN, paintForeground, type Foreground } from './landscape-foreground'
import {
  drawFinish,
  drawPosts,
  drawProp,
  drawStartLights,
  propSpots,
  type Board,
  type PropRow,
} from './landscape-props'
import { project, quad, type View } from './landscape-view'
import type { SkyStop } from './themes'

export { FOREGROUND_MARGIN }

export interface Landscape {
  /** the sky from the frame's top (`at` 0) down to the horizon (`at` 0.5) */
  sky: SkyStop[]
  stars?: { count: number; alpha: number }
  night?: { glow: string }
  /** the sun: its place as shares of the frame, seen straight ahead; size in px of 1080 */
  sun?: { x: number; y: number; size: number; color: string }
  clouds?: { count: number; color: string; alpha: number; speed: number }
  /** far to near: each a ridge of peaks above the horizon, snow above `snowline` (1: none) */
  mountains?: { color: string; snow: string; height: number; snowline: number; peaks: number }[]
  /** the ground below the horizon: far (at the horizon) and near (the frame's bottom) */
  ground: { far: string; near: string }
  /** the ground under the course's surface, units; absent −540 (the frame's bottom at rest) */
  groundY?: number
  /** the course along the camera's path: its surface, half width (absent the slide's), kerbs or edge lines */
  course?: {
    color?: string
    half?: number
    kerbs?: [string, string]
    lines?: string
    walls?: { height: number; color: string; inner: string; lip: string; bank?: number }
    lanes?: { color: string; count: number; markers?: string }
  }
  /** rows of trackside props */
  props?: PropRow[]
  /** every billboard on two posts down to the ground (a gantry); the board itself is the slide or section */
  posts?: { color: string }
  /** start lights on the first billboard: red before the move, green from it */
  start?: boolean
  /** a chequered banner on the last billboard and a stripe across the course under it */
  finish?: boolean
  /** falling flakes: how many on the frame, their size in px of 1080 and fall in px a second */
  snow?: { count: number; size: number; speed: number }
  /** the theme's first-person view; a road's own `foreground` overrides it */
  foreground?: Foreground
}

const RAD = Math.PI / 180
const KERB = 70
const KERB_STEP = 200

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

type Course = NonNullable<Landscape['course']>
type Item = { z: number; draw: () => void }
type Point = [number, number, number]

/** Signed change of heading over a short, fixed world distance; a diagonal straight has no bank. */
function turnAt(v: View, z: number, x: number) {
  const span = 420
  const ahead = Math.atan((v.course(z - span).x - x) / span)
  const behind = Math.atan((x - v.course(z + span).x) / span)
  const turn = (ahead - behind) * 3
  return Math.abs(turn) < 0.000001 ? 0 : Math.max(-1, Math.min(1, turn))
}

/** Ice cross-sections join at shared endpoints. Sort their faces among the trackside props. */
function iceCourse(v: View, c: Course, half: number, items: Item[]) {
  const { walls, lanes } = c
  const section = (z: number) => {
    const { x, y } = v.course(z)
    const turn = walls?.bank ? turnAt(v, z, x) : 0
    return {
      point: (off: number, lift = 0): Point => [x + off, y + v.groundY + lift, z],
      height: (side: number) =>
        walls ? walls.height * (1 + Math.max(0, -side * turn) * (walls.bank ?? 0)) : 0,
    }
  }
  let a = section(v.cam.z - 120)
  for (let d = 120; d < 30000;) {
    const next = d * (v.light ? 1.35 : 1.18)
    const z0 = v.cam.z - d
    const z1 = v.cam.z - next
    const near = a
    const far = section(z1)
    items.push({
      z: (z0 + z1) / 2,
      draw: () => {
        const strip = (x0: number, x1: number, fill: string) =>
          quad(v, [near.point(x0), far.point(x0), far.point(x1), near.point(x1)], fill)
        if (walls) {
          for (const side of [-1, 1]) {
            const foot = side * half
            const crest = foot + side * 70
            const back = crest + side * 42
            const h0 = near.height(side)
            const h1 = far.height(side)
            // Viewed from the channel: the polished lip, the banked inner face, its outer side.
            quad(
              v,
              [
                near.point(crest, h0),
                far.point(crest, h1),
                far.point(back, h1),
                near.point(back, h0),
              ],
              walls.lip,
            )
            quad(
              v,
              [near.point(foot), far.point(foot), far.point(crest, h1), near.point(crest, h0)],
              walls.inner,
            )
            quad(
              v,
              [near.point(back, h0), far.point(back, h1), far.point(back), near.point(back)],
              walls.color,
            )
          }
        }
        if (lanes) {
          if (lanes.markers) {
            for (let z = Math.floor(z0 / 400) * 400; z > z1; z -= 400) {
              const x = -half + 54
              const m = section(z)
              const tail = section(z - 28)
              quad(
                v,
                [m.point(x, 9), tail.point(x, 9), tail.point(x + 23, 9), m.point(x + 23, 9)],
                lanes.markers,
              )
            }
          }
          for (let n = 1; n <= lanes.count; n++) {
            const x = half * ((2 * n) / (lanes.count + 1) - 1)
            strip(x - 4, x + 4, lanes.color)
          }
        }
        if (c.lines) for (const side of [-1, 1]) strip(side * half - 4, side * half + 4, c.lines)
        if (c.color) strip(-half, half, c.color)
      },
    })
    a = far
    d = next
  }
}

/** the course: kerbs or edge lines, then its surface, from the camera to far away */
function course(v: View, c: NonNullable<Landscape['course']>, half: number) {
  const ctx = v.ctx
  const samples: number[] = []
  for (let d = 120; d < 30000; d *= v.light ? 1.35 : 1.18) samples.push(v.cam.z - d)
  const at = (z: number, off: number) => {
    const m = v.course(z)
    return [m.x + off, m.y + v.groundY, z] as [number, number, number]
  }
  if (c.lines) {
    ctx.strokeStyle = c.lines
    ctx.lineWidth = Math.max(1, 2 * v.k)
    for (const side of [-1, 1]) {
      ctx.beginPath()
      let started = false
      for (const z of samples) {
        const p = project(v, ...at(z, side * half))
        if (!p) continue
        if (started) ctx.lineTo(p[0], p[1])
        else ctx.moveTo(p[0], p[1])
        started = true
      }
      ctx.stroke()
    }
  }
  for (let i = 0; i + 1 < samples.length; i++) {
    const [z0, z1] = [samples[i]!, samples[i + 1]!]
    if (c.kerbs)
      for (const side of [-1, 1]) {
        if (v.light) {
          quad(
            v,
            [
              at(z0, side * half),
              at(z1, side * half),
              at(z1, side * (half + KERB)),
              at(z0, side * (half + KERB)),
            ],
            c.kerbs[0],
          )
          continue
        }
        // stripes every KERB_STEP units along the course, the same wherever the camera is
        for (let z = Math.floor(z0 / KERB_STEP) * KERB_STEP; z > z1; z -= KERB_STEP) {
          const za = Math.min(z0, z)
          const zb = Math.max(z1, z - KERB_STEP)
          const colour = c.kerbs[Math.abs(Math.round(z / KERB_STEP)) % 2]!
          quad(
            v,
            [
              at(za, side * half),
              at(zb, side * half),
              at(zb, side * (half + KERB)),
              at(za, side * (half + KERB)),
            ],
            colour,
          )
        }
      }
    if (c.color) quad(v, [at(z0, -half), at(z1, -half), at(z1, half), at(z0, half)], c.color)
  }
}

function ground(v: View, g: Landscape['ground']) {
  const fill = v.ctx.createLinearGradient(0, v.h / 2, 0, v.h)
  fill.addColorStop(0, g.far)
  fill.addColorStop(1, g.near)
  v.ctx.fillStyle = fill
  v.ctx.fillRect(0, v.h / 2, v.w, v.h / 2)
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

/** A fixed field above the ridges: only the view direction changes it. */
function stars(v: View, s: NonNullable<Landscape['stars']>, seed: number) {
  const rng = mulberry32(seed ^ 0x51a7)
  const shift = v.cam.yaw * RAD * v.f
  v.ctx.fillStyle = '#ffffff'
  for (let i = 0; i < (v.light ? Math.ceil(s.count / 2) : s.count); i++) {
    const x = (((rng() * v.w - shift) % v.w) + v.w) % v.w
    const y = rng() * v.h * 0.47
    const r = (0.65 + rng() * 1.6) * v.k
    v.ctx.globalAlpha = s.alpha * (0.45 + 0.55 * rng())
    v.ctx.beginPath()
    v.ctx.arc(x, y, r, 0, Math.PI * 2)
    v.ctx.fill()
  }
  v.ctx.globalAlpha = 1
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
 * Paint the landscape under the canvas's content, `w` × `h` px: the camera `cam`, the driver
 * `t` and its clock `ms`, the course's half width `half` (units) and middle `course(z)`, the
 * billboards `boards` (for the gantries), the first-person `foreground` (null: none)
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
    t?: number
    seed: number
    light: boolean
    course?: (z: number) => { x: number; y: number }
    boards?: Board[]
    scenery?: true
    foreground?: Foreground | null
    /** leave out the sky and the sun: sky layers stand behind the landscape (12.3) */
    noSky?: boolean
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
    course: opts.course ?? (() => ({ x: 0, y: 0 })),
    groundY: l.groundY ?? -540,
    haze: l.ground.far,
    glow: l.night?.glow,
  }
  const t = opts.t ?? 0
  const half = l.course?.half ?? opts.half
  ctx.save()
  under(ctx)
  if (l.snow) snow(v, l.snow, opts.ms, opts.seed)
  // the props and the gantries, nearest first: each is drawn under the ones before it
  const items: Item[] = []
  const boards = opts.boards ?? []
  const ice = l.course?.walls || l.course?.lanes
  if (l.course && ice) iceCourse(v, l.course, half, items)
  for (const [i, row] of (l.props ?? []).entries())
    for (const p of propSpots(row, {
      half,
      course: v.course,
      camZ: cam.z,
      light: opts.light,
      seed: opts.seed + i * 4099,
      stops: boards,
    }))
      items.push({ z: p.z, draw: () => drawProp(v, p) })
  if (!opts.scenery)
    boards.forEach((b, i) => {
      if (l.posts) items.push({ z: b.z - 1, draw: () => drawPosts(v, b, l.posts!.color) })
      if (l.start && i === 0) items.push({ z: b.z + 3, draw: () => drawStartLights(v, b, t) })
      if (l.finish && i === boards.length - 1 && i > 0)
        items.push({ z: b.z + 3, draw: () => drawFinish(v, b, half) })
    })
  items.sort((a, b) => b.z - a.z)
  for (const item of items) item.draw()
  if (l.course && !ice) course(v, l.course, half)
  ground(v, l.ground)
  if (l.mountains) mountains(v, l.mountains, opts.seed)
  if (l.clouds) clouds(v, l.clouds, opts.ms, opts.seed)
  if (l.stars) stars(v, l.stars, opts.seed)
  if (!opts.noSky) sky(v, l)
  ctx.restore()
  const fore = opts.foreground === undefined ? l.foreground : opts.foreground
  if (fore) paintForeground(ctx, fore, w, h, t, opts.ms)
}
