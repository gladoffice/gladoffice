// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a light field (docs/spec/video.md, 14): its layers projected through the camera
 * and added together (`lighter`; ink: laid normal-over, its alpha capped, no bloom) on a
 * see-through layer, then two levels of bloom (the
 * layer made smaller, blurred, added back), the flash, all on Canvas 2D. A pure function
 * of the field and the moment: the preview stage, the editor's picture and every export
 * call it, in a page or in the export's worker. Loaded on use only.
 */
import type { LightField } from '../types-lightfield'
import { parseColor } from '../utils/color'
import { fieldAt, type ResolvedField, type ResolvedLayer } from './params'
import { layerSeeds, placer, strandPoints } from './forms'
import { depthOfField, type DepthOfField } from './dof'

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
/** makes a scratch canvas (the drawing keeps a few for the bloom) */
export type MakeCanvas = (width: number, height: number) => AnyCanvas

const RAD = Math.PI / 180
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
/** the pieces a strand is stroked in, each with its own alpha from end to end */
const CHUNKS = 28
/** a strand's alpha steps (of its square root) and so at most its strokes per piece run */
const ALPHA_STEPS = 16
/** a camera distance: the depth at which widths and fades are as written */
const REST = 1400
/** ink (a pale ground): the most alpha a piece is drawn with, so glass stays see-through */
const INK_ALPHA = 0.6

const defaultMake: MakeCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

type Rgb = [number, number, number]
const rgbCache = new Map<string, Rgb>()
const rgbOf = (c: string): Rgb => {
  let v = rgbCache.get(c)
  if (!v) {
    const p = parseColor(c)
    v = p ? [p.r, p.g, p.b] : [255, 255, 255]
    rgbCache.set(c, v)
  }
  return v
}

/** the colour at `t` (0–1) of stops spread evenly */
function paletteAt(colors: string[], t: number): Rgb {
  if (colors.length === 1) return rgbOf(colors[0]!)
  const x = clamp01(t) * (colors.length - 1)
  const k = Math.min(colors.length - 2, Math.floor(x))
  const u = x - k
  const a = rgbOf(colors[k]!)
  const b = rgbOf(colors[k + 1]!)
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]
}

/** the camera as a projection onto a `w` × `h` picture */
export function projector(cam: ResolvedField['camera'], w: number, h: number) {
  let fx = cam.tx - cam.x
  let fy = cam.ty - cam.y
  let fz = cam.tz - cam.z
  const fl = Math.hypot(fx, fy, fz) || 1
  fx /= fl
  fy /= fl
  fz /= fl
  // right = forward × up (+y); looking straight up or down, +x
  let rx = -fz
  let ry = 0
  let rz = fx
  let rl = Math.hypot(rx, ry, rz)
  if (rl < 1e-6) {
    rx = 1
    rz = 0
    rl = 1
  }
  rx /= rl
  rz /= rl
  // up = right × forward
  let ux = ry * fz - rz * fy
  let uy = rz * fx - rx * fz
  let uz = rx * fy - ry * fx
  // the roll, clockwise on the picture
  const c = Math.cos(cam.roll * RAD)
  const s = Math.sin(cam.roll * RAD)
  ;[rx, ry, rz, ux, uy, uz] = [
    rx * c - ux * s,
    ry * c - uy * s,
    rz * c - uz * s,
    rx * s + ux * c,
    ry * s + uy * c,
    rz * s + uz * c,
  ]
  const focal = h / 2 / Math.tan((cam.fov * RAD) / 2)
  const cx = w / 2
  const cy = h / 2
  return {
    focal,
    /** a world point to [x, y, depth] in `out` at `o`; depth ≤ 0 behind the camera */
    project(px: number, py: number, pz: number, out: Float32Array, o: number) {
      const dx = px - cam.x
      const dy = py - cam.y
      const dz = pz - cam.z
      const d = dx * fx + dy * fy + dz * fz
      const k = focal / Math.max(d, 1e-3)
      out[o] = cx + (dx * rx + dy * ry + dz * rz) * k
      out[o + 1] = cy - (dx * ux + dy * uy + dz * uz) * k
      out[o + 2] = d
    },
  }
}

type Projector = ReturnType<typeof projector>
/** where a strand's runs go: a blur class's context (made on first use) and its open run */
interface Pen {
  g: Ctx2D | null
  k: 0 | 1 | 2
  open: boolean
  key: string
  /** the point the open run ends at */
  last: number
}

const NEAR = 40
/** light close to the camera fades out, far light dims */
const depthFade = (d: number) =>
  clamp01((d - 90) / 430) * (0.45 + 0.55 * Math.exp(-Math.max(0, d - REST) / 2600))

let world = new Float32Array(0)
let screen = new Float32Array(0)
let along = new Float32Array(0)
let alphas = new Float32Array(0)

function drawStrands(
  g: Ctx2D,
  layer: ResolvedLayer,
  f: ResolvedField,
  index: number,
  cam: Projector,
  unit: number,
  dof: DepthOfField | null,
) {
  const n = layer.count
  const M = layer.points
  if (world.length < M * 3) {
    world = new Float32Array(M * 3)
    screen = new Float32Array(M * 3)
    along = new Float32Array(M)
    alphas = new Float32Array(M)
  }
  const sd = layerSeeds(layer, f.seed, index)
  const place = placer(layer, f.seconds)
  const base = layer.alpha * f.exposure
  const cap = f.blend === 'ink' ? INK_ALPHA : 1
  // the brightest a piece can be: alphas step in shares of it
  const top = Math.min(cap, base * 1.55)
  if (top < 0.004) return
  // a pen per blur class (one without depth of field): each strand's runs on its own
  const pens: Pen[] = (dof ? ([0, 1, 2] as const) : ([0] as const)).map((k) => ({
    g: k === 0 ? g : null,
    k,
    open: false,
    key: '',
    last: -1,
  }))
  const gOf = (p: Pen) => {
    if (!p.g) {
      p.g = dof!.ctx(p.k)
      p.g.lineCap = 'butt'
      p.g.lineJoin = 'round'
    }
    return p.g
  }
  g.lineCap = 'butt'
  g.lineJoin = 'round'
  for (let i = 0; i < n; i++) {
    strandPoints(layer, sd, i, n, f.seconds, world, along)
    const hero = i % 9 === 4
    const h = sd.h[i]!
    for (let j = 0; j < M; j++) {
      place(world, j * 3, h)
      cam.project(world[j * 3]!, world[j * 3 + 1]!, world[j * 3 + 2]!, screen, j * 3)
      const d = screen[j * 3 + 2]!
      alphas[j] = d < NEAR ? 0 : Math.min(cap, base * (hero ? 1.55 : 1) * along[j]! * depthFade(d))
    }
    const [r, gg, b] = paletteAt(layer.colors, n > 1 ? i / (n - 1) : 0.5)
    const rgb = `${r | 0},${gg | 0},${b | 0}`
    const chunks = Math.max(1, Math.min(CHUNKS, M - 1))
    const per = (M - 1) / chunks
    // neighbouring pieces of the same alpha step and width are one polyline, one stroke (the
    // cost of a frame grows with its stroke calls); alphas step by their square root (fine
    // where the light is faint), each strand at its own offset so no step lines up across strands
    const flush = (p: Pen) => {
      if (p.open) p.g!.stroke()
      p.open = false
    }
    /** piece j0–j1 of width `width` at `share` of its light, drawn with pen `p` */
    const piece = (p: Pen, j0: number, j1: number, width: number, share: number) => {
      const a = ((alphas[j0]! + alphas[j1]!) / 2) * share
      if (a < 0.004) return flush(p)
      const level = Math.min(
        ALPHA_STEPS,
        Math.max(1, Math.floor(Math.sqrt(a / top) * ALPHA_STEPS + h)),
      )
      const qa = (level / ALPHA_STEPS) ** 2 * top
      const qw = Math.max(0.125, Math.round(width * 8) / 8)
      // a piece whose ends differ much (a strand's fading end, light leaving the camera) keeps
      // its alpha gradient, alone: a step there would line up across strands seen end on
      const a0 = alphas[j0]! * share
      const a1 = alphas[j1]! * share
      const fades = Math.abs(a1 - a0) > top / 6
      const k = fades ? '' : `${qa}|${qw}`
      if (!p.open || fades || k !== p.key || p.last !== j0) {
        flush(p)
        const g = gOf(p)
        p.key = k
        if (fades) {
          const gr = g.createLinearGradient(
            screen[j0 * 3]!,
            screen[j0 * 3 + 1]!,
            screen[j1 * 3]!,
            screen[j1 * 3 + 1]!,
          )
          gr.addColorStop(0, `rgba(${rgb},${a0.toFixed(4)})`)
          gr.addColorStop(1, `rgba(${rgb},${a1.toFixed(4)})`)
          g.strokeStyle = gr
        } else g.strokeStyle = `rgba(${rgb},${qa.toFixed(4)})`
        g.lineWidth = qw
        g.beginPath()
        g.moveTo(screen[j0 * 3]!, screen[j0 * 3 + 1]!)
        p.open = true
      }
      p.last = j1
      for (let j = j0 + 1; j <= j1; j++) {
        const x = screen[j * 3]!
        const y = screen[j * 3 + 1]!
        if (screen[j * 3 + 2]! < NEAR || Math.abs(x) > 1e5 || Math.abs(y) > 1e5) break
        p.g!.lineTo(x, y)
      }
    }
    for (let ch = 0; ch < chunks; ch++) {
      const j0 = Math.round(ch * per)
      const j1 = Math.round((ch + 1) * per)
      const a = (alphas[j0]! + alphas[j1]!) / 2
      if (a < 0.004 || screen[j0 * 3 + 2]! < NEAR || screen[j1 * 3 + 2]! < NEAR) {
        pens.forEach(flush)
        continue
      }
      const dm = Math.max(NEAR, screen[((j0 + j1) >> 1) * 3 + 2]!)
      const width =
        layer.width *
        unit *
        Math.min(3.7, Math.max(0.76, Math.pow(REST / dm, 0.55))) *
        (hero ? 1.35 : 1)
      if (!dof) {
        piece(pens[0]!, j0, j1, width, 1)
        continue
      }
      // depth of field: the piece in its blur class, or split between two
      const [lo, t] = dof.split(dm)
      for (const p of pens)
        if (p.k === lo) piece(p, j0, j1, width, 1 - t)
        else if (p.k === lo + 1 && t > 0) piece(p, j0, j1, width, t)
        else flush(p)
    }
    pens.forEach(flush)
  }
}

function drawDust(
  g: Ctx2D,
  layer: ResolvedLayer,
  f: ResolvedField,
  index: number,
  cam: Projector,
  unit: number,
  dof: DepthOfField | null,
) {
  const n = layer.count
  const sd = layerSeeds(layer, f.seed, index)
  const place = placer(layer, f.seconds)
  const p = new Float32Array(3)
  const q = new Float32Array(3)
  const base = layer.alpha * f.exposure
  const cap = f.blend === 'ink' ? INK_ALPHA : 1
  const t = f.seconds
  for (let i = 0; i < n; i++) {
    p.set(sd.pos.subarray(i * 3, i * 3 + 3))
    const h = sd.h[i]!
    place(p, 0, h)
    cam.project(p[0]!, p[1]!, p[2]!, q, 0)
    const d = q[2]!
    if (d < NEAR) continue
    const tw = 1 - layer.twinkle * (0.5 + 0.5 * Math.sin(t * 2.6 * (1 + h) + h * 40))
    const a = Math.min(cap, base * tw * depthFade(d) * (0.4 + 0.6 * sd.amp[i]!))
    if (a < 0.004) continue
    const size = Math.max(0.6, layer.size * unit * Math.min(4, REST / d) * (0.55 + 0.8 * h))
    if (dof) {
      // out of focus: a bokeh sprite, its colour in eighths of the palette (a sprite a colour)
      const [r, gg, b] = paletteAt(layer.colors, Math.round(h * 8) / 8)
      if (dof.speck(q[0]!, q[1]!, size, a, `${r | 0},${gg | 0},${b | 0}`, d)) continue
    }
    const [r, gg, b] = paletteAt(layer.colors, h)
    g.fillStyle = `rgba(${r | 0},${gg | 0},${b | 0},${a.toFixed(3)})`
    g.fillRect(q[0]! - size / 2, q[1]! - size / 2, size, size)
  }
}

function drawGlow(g: Ctx2D, layer: ResolvedLayer, f: ResolvedField, cam: Projector) {
  const q = new Float32Array(3)
  cam.project(layer.x, layer.y, layer.z, q, 0)
  const d = q[2]!
  if (d < NEAR) return
  const r = (layer.size * cam.focal) / d
  const cap = f.blend === 'ink' ? INK_ALPHA : 1
  const a = Math.min(cap, layer.alpha * f.exposure)
  if (r < 0.5 || a < 0.004) return
  const [cr, cg, cb] = rgbOf(layer.colors[0]!)
  const rgb = `${cr | 0},${cg | 0},${cb | 0}`
  const gr = g.createRadialGradient(q[0]!, q[1]!, 0, q[0]!, q[1]!, r)
  gr.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`)
  gr.addColorStop(0.35, `rgba(${rgb},${(a * 0.32).toFixed(3)})`)
  gr.addColorStop(1, `rgba(${rgb},0)`)
  g.fillStyle = gr
  g.fillRect(q[0]! - r, q[1]! - r, r * 2, r * 2)
  // a white-hot core
  const c = r * 0.22
  const core = g.createRadialGradient(q[0]!, q[1]!, 0, q[0]!, q[1]!, c)
  core.addColorStop(0, `rgba(255,255,255,${Math.min(cap, a * 1.1).toFixed(3)})`)
  core.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = core
  g.fillRect(q[0]! - c, q[1]! - c, c * 2, c * 2)
}

/** the scratch canvases of one size: the sharp light and two bloom levels with their blur */
interface Scratch {
  lay: AnyCanvas
  b1: AnyCanvas
  b1b: AnyCanvas
  b2: AnyCanvas
  b2b: AnyCanvas
}
const scratches = new Map<string, Scratch>()

function scratchOf(w: number, h: number, make: MakeCanvas): Scratch {
  const key = `${w}x${h}`
  let s = scratches.get(key)
  if (!s) {
    if (scratches.size > 4) scratches.clear()
    const w1 = Math.max(1, Math.round(w / 4))
    const h1 = Math.max(1, Math.round(h / 4))
    const w2 = Math.max(1, Math.round(w / 12))
    const h2 = Math.max(1, Math.round(h / 12))
    s = {
      lay: make(w, h),
      b1: make(w1, h1),
      b1b: make(w1, h1),
      b2: make(w2, h2),
      b2b: make(w2, h2),
    }
    scratches.set(key, s)
  }
  return s
}

const ctxOf = (c: AnyCanvas) => c.getContext('2d') as Ctx2D

/** one bloom level: `src` made small into `small`, blurred into `blurred`, added to `out` */
function bloomLevel(
  out: Ctx2D,
  src: AnyCanvas,
  small: AnyCanvas,
  blurred: AnyCanvas,
  blurPx: number,
  gain: number,
  w: number,
  h: number,
) {
  const s = ctxOf(small)
  s.globalCompositeOperation = 'copy'
  s.imageSmoothingEnabled = true
  s.imageSmoothingQuality = 'high'
  s.drawImage(src, 0, 0, small.width, small.height)
  const b = ctxOf(blurred)
  b.globalCompositeOperation = 'copy'
  b.filter = `blur(${blurPx.toFixed(2)}px)`
  b.drawImage(small, 0, 0)
  b.filter = 'none'
  out.globalCompositeOperation = 'lighter'
  out.imageSmoothingEnabled = true
  for (let left = gain; left > 0.001; left -= 1) {
    out.globalAlpha = Math.min(1, left)
    out.drawImage(blurred, 0, 0, w, h)
  }
  out.globalAlpha = 1
}

/** the field resolved for a moment (fieldAt), drawn: see drawField */
export function drawResolved(
  ctx: Ctx2D,
  f: ResolvedField,
  width: number,
  height: number,
  make: MakeCanvas = defaultMake,
): void {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, w, h)
  if (f.background) {
    ctx.fillStyle = f.background
    ctx.fillRect(0, 0, w, h)
  }
  const s = scratchOf(w, h, make)
  const lay = ctxOf(s.lay)
  lay.globalCompositeOperation = 'source-over'
  lay.globalAlpha = 1
  lay.clearRect(0, 0, w, h)
  // light adds up (lighter) on a dark ground; ink is laid normal-over on a pale one
  const op = f.blend === 'ink' ? 'source-over' : 'lighter'
  lay.globalCompositeOperation = op
  const cam = projector(f.camera, w, h)
  const unit = h / 1080
  const dof = depthOfField(f.camera, lay, w, h, make)
  f.layers.forEach((layer, i) => {
    if (layer.hidden) return
    if (layer.kind === 'strands') drawStrands(lay, layer, f, i, cam, unit, dof)
    else if (layer.kind === 'dust') drawDust(lay, layer, f, i, cam, unit, dof)
    else drawGlow(lay, layer, f, cam)
  })
  dof?.finish()
  ctx.globalCompositeOperation = op
  ctx.drawImage(s.lay, 0, 0)
  if (f.bloom > 0 && op === 'lighter') {
    bloomLevel(ctx, s.lay, s.b1, s.b1b, (3 * s.b1.width) / 480, 0.78 * f.bloom, w, h)
    bloomLevel(ctx, s.lay, s.b2, s.b2b, (2.2 * s.b2.width) / 160, 0.95 * f.bloom, w, h)
  }
  if (f.flash > 0.002) {
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = `rgba(255,248,236,${Math.min(1, f.flash).toFixed(3)})`
    ctx.fillRect(0, 0, w, h)
  }
  ctx.restore()
}

/**
 * Draws `field` as it is `ms` into its clock over the whole of `ctx`'s `width` × `height`
 * (cleared first; its background, when it has one, under the light).
 */
export function drawField(
  ctx: Ctx2D,
  field: LightField,
  ms: number,
  width: number,
  height: number,
  make?: MakeCanvas,
): void {
  drawResolved(ctx, fieldAt(field, ms), width, height, make)
}
