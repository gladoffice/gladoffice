// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's dust drawn (docs/spec/video.md, 14, Dust): each speck's place at a moment
 * (its rest place, from its shape or its samples of `from`; along its flow path since the
 * front released it; the layer's moves; brought onto its sample of `to` by `converge`), and
 * the specks with their trails added into a float buffer over the box they light, written
 * with one putImageData and added to the layer (measured faster than a fillRect a speck and
 * a stroke a trail; docs/spec/video.md, 14, Cost).
 */
import type { AnyCanvas, Ctx2D, MakeCanvas } from './draw'
import { fieldAtClock, type ResolvedField, type ResolvedLayer } from './params'
import { layerSeeds, placer, type LayerSeeds } from './forms'
import { flowClock, flowPaths, knotsFor, pathAt } from './flow'
import { convergePoint, rankByX, sampleKey, speckConverge, type FieldSamples } from './targets'
import type { FieldTarget } from '../types-lightfield'
import type { DepthOfField } from './dof'

/** units of a speck's release spread about the front, and of its fade in */
const RELEASE_JITTER = 60
const RELEASE_FADE = 60
/** px of trail drawn at full light: a longer one spreads the same light */
const TRAIL_SPREAD = 18
/** the most dots a trail is drawn with (a longer one, faint by then, spaces them out) */
const TRAIL_DOTS = 32
/** at most this many specks without trails are drawn a fillRect each (measured at 1080p: as cheap at 3 000 and cheaper where they light the whole frame; the buffer wins from about 8 000) */
const SQUARES_MAX = 4000

/** each speck's place, how far it is shown (0–1), and its target's share of the width (-1 none) */
interface SpeckPlaces {
  pos: Float32Array
  shown: Float32Array
  across: Float32Array
}

const ranks = new Map<string, Int32Array>()

/** the rest places of a layer's specks: its samples of `from`, else its shape's */
function restOf(
  layer: ResolvedLayer,
  sd: LayerSeeds,
  samples: FieldSamples | undefined,
): { rest: Float32Array; key: string } {
  const n = layer.count
  const key = layer.from && sampleKey(layer.from, n)
  const pts = key ? samples?.[key] : undefined
  if (!pts || pts.length < n * 2) return { rest: sd.pos, key: `shape` }
  const rest = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    rest[i * 3] = pts[i * 2]!
    rest[i * 3 + 1] = pts[i * 2 + 1]!
  }
  return { rest, key: key! }
}

/**
 * Every speck of dust layer `index` of `f` in the world (x, y, z a speck): pure in the
 * field, the moment and the samples.
 */
export function speckPlaces(f: ResolvedField, index: number, samples?: FieldSamples): SpeckPlaces {
  const layer = f.layers[index]!
  const n = layer.count
  const sd = layerSeeds(layer, f.seed, index)
  const { rest, key } = restOf(layer, sd, samples)
  const restKey = `${f.seed}:${index}:${n}:${key}:${layer.shape}:${layer.radius}:${layer.spread}`
  const pos = new Float32Array(n * 3)
  const shown = new Float32Array(n).fill(1)
  const across = new Float32Array(n).fill(-1)
  const keys = f.field.keys
  const clock = flowClock(
    keys?.[`layers.${index}.wind`],
    layer.wind,
    keys?.[`layers.${index}.front`],
    layer.front,
    f.seconds,
  )
  const flowing = layer.curl > 0 || (layer.swirl !== 0 && layer.radius > 0)
  const paths = flowing ? flowPaths(layer, f.seed + index, restKey, rest, sd.h, n) : null
  if (paths) paths.extend(knotsFor(clock.time))
  const place = placer(layer, f.seconds)
  // the targets: sample k goes to the speck k-th from the left
  const tkey = layer.to && sampleKey(layer.to, n)
  const tpts = tkey ? samples?.[tkey] : undefined
  let target: Int32Array | null = null
  if (tpts && tpts.length >= n * 2) {
    const rk = `${restKey}|rank`
    let order = ranks.get(rk)
    if (!order) {
      if (ranks.size > 16) ranks.clear()
      const xs = new Float32Array(n)
      for (let i = 0; i < n; i++) xs[i] = rest[i * 3]!
      order = rankByX(xs, n)
      ranks.set(rk, order)
    }
    target = new Int32Array(n)
    for (let k = 0; k < n; k++) target[order[k]!] = k
  }
  for (let i = 0; i < n; i++) {
    const o = i * 3
    const h = sd.h[i]!
    pos[o] = rest[o]!
    pos[o + 1] = rest[o + 1]!
    pos[o + 2] = rest[o + 2]!
    const x = rest[o]! + (h - 0.5) * RELEASE_JITTER
    const at = clock.at(x)
    if (at < 0) shown[i] = 0
    else {
      shown[i] = Math.min(1, (clock.front - x) / RELEASE_FADE)
      const ft = clock.time - at
      if (paths) pathAt(paths, i, ft, pos, o)
      if (layer.scatter) {
        // each speck wanders off its path, further the longer it flows, on its own slow turn
        const u = (sd.h[i]! * 7919.3) % 1
        const r = layer.scatter * (1 - Math.exp(-ft / 0.8)) * (0.2 + 0.8 * u)
        const phi = sd.h[i]! * 977 + ft * (1 + 2 * sd.amp[i]!) * (i % 2 ? 1 : -1)
        pos[o] += r * Math.cos(phi)
        pos[o + 1] += r * Math.sin(phi)
      }
    }
    place(pos, o, h)
    if (target) {
      const k = target[i]!
      const v = n > 1 ? k / (n - 1) : 0.5
      across[i] = v
      const e = speckConverge(layer.converge, layer.stagger, v, h)
      convergePoint(
        pos,
        o,
        tpts![k * 2]! + layer.x,
        tpts![k * 2 + 1]! + layer.y,
        layer.z,
        e,
        layer.spiral * (0.6 + 0.8 * h),
      )
      if (e > shown[i]!) shown[i] = e
    }
  }
  return { pos, shown, across }
}

/** what the dust drawing needs of the drawing's own light rules */
interface SpeckLight {
  project(x: number, y: number, z: number, out: Float32Array, o: number): void
  /** the colour at t (0–1) of the layer's stops */
  color(t: number): [number, number, number]
  /** light at depth d: its fade */
  fade(d: number): number
  near: number
  rest: number
  /** the most a speck's alpha may be (ink: lower) */
  cap: number
  /** depth of field: an out-of-focus speck is drawn there as a bokeh instead */
  dof: DepthOfField | null
}

const colorCache = new WeakMap<LayerSeeds, { key: string; rgb: Float32Array }>()

/** each speck's colour (by its target's x, else its own seed), kept while they stay the same */
function colorsOf(
  layer: ResolvedLayer,
  sd: LayerSeeds,
  across: Float32Array,
  light: SpeckLight,
): Float32Array {
  const n = layer.count
  const tk = (t?: FieldTarget) => (t ? sampleKey(t, n) : '')
  const key = `${layer.colors.join()}|${tk(layer.from)}|${tk(layer.to)}|${across[0]}`
  const hit = colorCache.get(sd)
  if (hit?.key === key) return hit.rgb
  const rgb = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) rgb.set(light.color(across[i]! >= 0 ? across[i]! : sd.h[i]!), i * 3)
  colorCache.set(sd, { key, rgb })
  return rgb
}

/** the float buffer the specks add into, over the box they light (grown on need) */
let accBuf = new Float32Array(0)
/** the canvas the box is written to, by output size */
const outs = new Map<string, AnyCanvas>()

/** a square of side `s` at (x, y) added with its coverage of each pixel: as fillRect draws it */
function splat(
  acc: Float32Array,
  bw: number,
  bh: number,
  x: number,
  y: number,
  s: number,
  r: number,
  g: number,
  b: number,
  a: number,
) {
  const x0 = x - s / 2
  const x1 = x + s / 2
  const y0 = y - s / 2
  const y1 = y + s / 2
  const ix0 = Math.max(0, Math.floor(x0))
  const ix1 = Math.min(bw - 1, Math.ceil(x1) - 1)
  const iy0 = Math.max(0, Math.floor(y0))
  const iy1 = Math.min(bh - 1, Math.ceil(y1) - 1)
  for (let iy = iy0; iy <= iy1; iy++) {
    const cy = (Math.min(y1, iy + 1) - Math.max(y0, iy)) * a
    let o = (iy * bw + ix0) * 4
    for (let ix = ix0; ix <= ix1; ix++, o += 4) {
      const c = (Math.min(x1, ix + 1) - Math.max(x0, ix)) * cy
      acc[o] += r * c
      acc[o + 1] += g * c
      acc[o + 2] += b * c
      acc[o + 3] += c
    }
  }
}

/** a point of light `a` strong at (x, y) spread over its four nearest pixels (a trail's dot) */
function dot(
  acc: Float32Array,
  bw: number,
  bh: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number,
) {
  const fx = x - 0.5
  const fy = y - 0.5
  const ix = Math.floor(fx)
  const iy = Math.floor(fy)
  if (ix < 0 || iy < 0 || ix >= bw - 1 || iy >= bh - 1) return
  const u = fx - ix
  const v = fy - iy
  let o = (iy * bw + ix) * 4
  let c = (1 - u) * (1 - v) * a
  acc[o] += r * c
  acc[o + 1] += g * c
  acc[o + 2] += b * c
  acc[o + 3] += c
  c = u * (1 - v) * a
  acc[o + 4] += r * c
  acc[o + 5] += g * c
  acc[o + 6] += b * c
  acc[o + 7] += c
  o += bw * 4
  c = (1 - u) * v * a
  acc[o] += r * c
  acc[o + 1] += g * c
  acc[o + 2] += b * c
  acc[o + 3] += c
  c = u * v * a
  acc[o + 4] += r * c
  acc[o + 5] += g * c
  acc[o + 6] += b * c
  acc[o + 7] += c
}

/**
 * Draws dust layer `index` of `f` onto `g` (whose compositing is `lighter`), `w` × `h`:
 * each speck a square of light, `trail` seconds of its path behind it fading out.
 */
export function drawSpecks(
  g: Ctx2D,
  f: ResolvedField,
  index: number,
  light: SpeckLight,
  unit: number,
  w: number,
  h: number,
  make: MakeCanvas,
  samples?: FieldSamples,
): void {
  const layer = f.layers[index]!
  const n = layer.count
  const sd = layerSeeds(layer, f.seed, index)
  const now = speckPlaces(f, index, samples)
  const trail = layer.trail > 0
  const then = trail
    ? speckPlaces(
        fieldAtClock(f.field, Math.max(0, f.seconds - layer.trail) * 1000),
        index,
        samples,
      )
    : null
  const base = layer.alpha * f.exposure
  const t = f.seconds
  // screen places, alpha, size: then the box they light
  const scr = new Float32Array(n * 6)
  const q = new Float32Array(3)
  const al = new Float32Array(n)
  let bx0 = w
  let by0 = h
  let bx1 = 0
  let by1 = 0
  const rgb = colorsOf(layer, sd, now.across, light)
  for (let i = 0; i < n; i++) {
    const hh = sd.h[i]!
    light.project(now.pos[i * 3]!, now.pos[i * 3 + 1]!, now.pos[i * 3 + 2]!, q, 0)
    const d = q[2]!
    if (d < light.near || now.shown[i]! <= 0) continue
    const tw = 1 - layer.twinkle * (0.5 + 0.5 * Math.sin(t * 2.6 * (1 + hh) + hh * 40))
    const a = Math.min(
      light.cap,
      base * tw * light.fade(d) * (0.4 + 0.6 * sd.amp[i]!) * now.shown[i]!,
    )
    if (a < 0.004) continue
    const size = Math.max(0.6, layer.size * unit * Math.min(4, light.rest / d) * (0.55 + 0.8 * hh))
    // out of focus: a bokeh sprite, its colour in steps of 32 (a sprite a colour)
    const step = (c: number) => Math.round(rgb[i * 3 + c]! / 32) * 32
    if (light.dof?.speck(q[0]!, q[1]!, size, a, `${step(0)},${step(1)},${step(2)}`, d)) continue
    al[i] = a
    scr[i * 6] = q[0]!
    scr[i * 6 + 1] = q[1]!
    scr[i * 6 + 2] = size
    let tx = q[0]!
    let ty = q[1]!
    if (then) {
      light.project(then.pos[i * 3]!, then.pos[i * 3 + 1]!, then.pos[i * 3 + 2]!, q, 0)
      if (q[2]! >= light.near) {
        tx = q[0]!
        ty = q[1]!
      }
    }
    scr[i * 6 + 3] = tx
    scr[i * 6 + 4] = ty
    const m = size / 2 + 1
    bx0 = Math.min(bx0, scr[i * 6]! - m, tx - m)
    by0 = Math.min(by0, scr[i * 6 + 1]! - m, ty - m)
    bx1 = Math.max(bx1, scr[i * 6]! + m, tx + m)
    by1 = Math.max(by1, scr[i * 6 + 1]! + m, ty + m)
  }
  const X0 = Math.max(0, Math.floor(bx0))
  const Y0 = Math.max(0, Math.floor(by0))
  const bw = Math.min(w, Math.ceil(bx1)) - X0
  const bh = Math.min(h, Math.ceil(by1)) - Y0
  if (bw <= 0 || bh <= 0) return
  if (!then && n <= SQUARES_MAX) {
    // few specks and no trails: a fillRect each beats writing the whole box they light
    for (let i = 0; i < n; i++) {
      const a = al[i]!
      if (!a) continue
      const s = scr[i * 6 + 2]!
      g.fillStyle = `rgba(${rgb[i * 3]! | 0},${rgb[i * 3 + 1]! | 0},${rgb[i * 3 + 2]! | 0},${a.toFixed(3)})`
      g.fillRect(scr[i * 6]! - s / 2, scr[i * 6 + 1]! - s / 2, s, s)
    }
    return
  }
  if (accBuf.length < bw * bh * 4) accBuf = new Float32Array(bw * bh * 4)
  else accBuf.fill(0, 0, bw * bh * 4)
  const acc = accBuf
  for (let i = 0; i < n; i++) {
    const a = al[i]!
    if (!a) continue
    const r = rgb[i * 3]!
    const gg = rgb[i * 3 + 1]!
    const b = rgb[i * 3 + 2]!
    const x = scr[i * 6]! - X0
    const y = scr[i * 6 + 1]! - Y0
    const s = scr[i * 6 + 2]!
    splat(acc, bw, bh, x, y, s, r, gg, b, a)
    if (!then) continue
    // the trail: a dot a pixel back along the path, as bright as a line the speck's width,
    // fading out; a long one (a fast speck) spreads its light, as motion blur does
    const dx = scr[i * 6 + 3]! - X0 - x
    const dy = scr[i * 6 + 4]! - Y0 - y
    const len = Math.hypot(dx, dy)
    if (len < 1) continue
    const dots = Math.min(TRAIL_DOTS, Math.ceil(len))
    const step = len / dots
    const ta = a * Math.min(1, s) * step * Math.min(1, TRAIL_SPREAD / len)
    for (let k = 1; k <= dots; k++) {
      const u = k / dots
      dot(acc, bw, bh, x + dx * u, y + dy * u, r, gg, b, ta * (1 - u))
    }
  }
  // the box written once (the light's colour by its strength, which putImageData takes
  // unmultiplied) and added to the layer
  const key = `${w}x${h}`
  let out = outs.get(key)
  if (!out) {
    if (outs.size > 3) outs.clear()
    out = make(w, h)
    outs.set(key, out)
  }
  const octx = out.getContext('2d') as Ctx2D | null
  const data = octx?.createImageData(bw, bh)
  if (!octx || !data?.data) return
  const px = data.data
  for (let o = 0; o < bw * bh * 4; o += 4) {
    const A = acc[o + 3]!
    if (A <= 0) continue
    const k = A < 1 ? 1 / A : 1
    px[o] = acc[o]! * k
    px[o + 1] = acc[o + 1]! * k
    px[o + 2] = acc[o + 2]! * k
    px[o + 3] = A * 255
  }
  octx.putImageData(data, X0, Y0)
  g.drawImage(out, X0, Y0, bw, bh, X0, Y0, bw, bh)
}
