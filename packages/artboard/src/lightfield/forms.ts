// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's formulas (docs/spec/video.md, 14, Layers): where each point of each
 * strand, each speck of dust and each glow lies in the world at a moment, as pure
 * functions of the layer's numbers, the seed and the seconds. The drawing projects them.
 */
import { mulberry32 } from '../animation/random'
import type { ResolvedLayer } from './params'
import { gridPoints } from './grid'

const TAU = Math.PI * 2
const RAD = Math.PI / 180
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** what each strand or speck of a layer draws from the seed, made once per layer */
export interface LayerSeeds {
  /** per item: a wave amplitude factor (0.86–1.14) */
  amp: Float32Array
  /** per item: 0–1, a second free choice (spin speed, blast reach, twinkle phase) */
  h: Float32Array
  /** rings: each ring's plane, as two unit axes (6 numbers a ring), its start and its arc */
  axes: Float32Array
  start: Float32Array
  arc: Float32Array
  /** dust: each speck's place before the layer's moves (3 numbers a speck) */
  pos: Float32Array
}

const seeds = new Map<string, LayerSeeds>()

/** a unit normal leant `tilt` degrees at most from +z, one of five seeded systems */
function ringAxes(rnd: () => number, systems: number[][], out: Float32Array, i: number) {
  const n = systems[Math.min(systems.length - 1, Math.floor(rnd() * systems.length))]!
  // two axes across the normal
  const helper = Math.abs(n[1]!) > 0.9 ? [1, 0, 0] : [0, 1, 0]
  let ax = [
    helper[1]! * n[2]! - helper[2]! * n[1]!,
    helper[2]! * n[0]! - helper[0]! * n[2]!,
    helper[0]! * n[1]! - helper[1]! * n[0]!,
  ]
  const l = Math.hypot(ax[0]!, ax[1]!, ax[2]!) || 1
  ax = ax.map((v) => v / l)
  const az = [
    n[1]! * ax[2]! - n[2]! * ax[1]!,
    n[2]! * ax[0]! - n[0]! * ax[2]!,
    n[0]! * ax[1]! - n[1]! * ax[0]!,
  ]
  out.set([ax[0]!, ax[1]!, ax[2]!, az[0]!, az[1]!, az[2]!], i * 6)
}

/** the layer's seeded choices (cached by seed, layer, kind and count) */
export function layerSeeds(layer: ResolvedLayer, seed: number, index: number): LayerSeeds {
  const n = layer.count
  const key = `${seed}:${index}:${layer.kind}:${layer.form}:${layer.shape}:${n}:${layer.tilt}:${layer.spread}:${layer.radius}`
  const hit = seeds.get(key)
  if (hit) return hit
  if (seeds.size > 64) seeds.clear()
  const rnd = mulberry32((seed * 2654435761 + index * 40503 + 17) >>> 0)
  const s: LayerSeeds = {
    amp: new Float32Array(n),
    h: new Float32Array(n),
    axes: new Float32Array(layer.form === 'rings' ? n * 6 : 0),
    start: new Float32Array(n),
    arc: new Float32Array(n),
    pos: new Float32Array(layer.kind === 'dust' ? n * 3 : 0),
  }
  // the rings' planes: five systems, the first (facing the camera) the main one
  const systems: number[][] = [[0, 0, 1]]
  const tilt = layer.tilt * RAD
  for (let k = 0; k < 4; k++) {
    const lean = tilt * (0.45 + 0.55 * rnd())
    const az = rnd() * TAU
    systems.push([Math.sin(lean) * Math.cos(az), Math.sin(lean) * Math.sin(az), Math.cos(lean)])
  }
  const weighted = tilt > 0 ? [systems[0]!, systems[0]!, ...systems] : [systems[0]!]
  for (let i = 0; i < n; i++) {
    s.amp[i] = 0.86 + 0.28 * rnd()
    s.h[i] = rnd()
    s.start[i] = rnd() * TAU
    s.arc[i] = rnd() < 0.72 ? TAU : (0.35 + 0.55 * rnd()) * TAU
    if (layer.form === 'rings' && layer.kind === 'strands') ringAxes(rnd, weighted, s.axes, i)
    if (layer.kind === 'dust') {
      // a direction on the sphere, then a distance by shape
      const u = rnd() * 2 - 1
      const a = rnd() * TAU
      const r0 = Math.sqrt(1 - u * u)
      const d = [r0 * Math.cos(a), r0 * Math.sin(a), u]
      const R = layer.radius
      const k = rnd()
      let dist = R
      if (layer.shape === 'sphere') dist = R * Math.cbrt(k)
      else if (layer.shape === 'shell') dist = R * (1 - layer.spread / 2 + layer.spread * k)
      else if (layer.shape === 'burst') dist = R * 0.02 * k
      if (layer.shape === 'disc') {
        const rr = R * (0.35 + 0.65 * Math.sqrt(k))
        s.pos.set([rr * Math.cos(a), rr * Math.sin(a), (rnd() - 0.5) * R * 0.04], i * 3)
      } else s.pos.set([d[0]! * dist, d[1]! * dist, d[2]! * dist], i * 3)
    }
  }
  seeds.set(key, s)
  return s
}

/** a strand's reveal after the stagger: strand `i` of `n` lags the ones before */
export function strandReveal(layer: ResolvedLayer, i: number, n: number): number {
  const v = n > 1 ? i / (n - 1) : 0
  const st = Math.min(0.999, layer.stagger)
  return clamp01((layer.reveal - st * v) / (1 - st))
}

/**
 * Strand `i` of `n` at `seconds`: its `layer.points` points in the layer's own space
 * (before gather, blast, turn and place), written to `out` as x, y, z; `along` gets each
 * point's distance from the strand's nearest end as a share of the fade (0 at an end).
 */
export function strandPoints(
  layer: ResolvedLayer,
  sd: LayerSeeds,
  i: number,
  n: number,
  seconds: number,
  out: Float32Array,
  along: Float32Array,
): void {
  const M = layer.points
  const v = n > 1 ? i / (n - 1) - 0.5 : 0
  const rev = strandReveal(layer, i, n)
  if (layer.form === 'grid') return gridPoints(layer, i, n, rev, seconds, out, along)
  const phi = layer.phase + layer.flow * seconds
  const spin = layer.spin + layer.turn * RAD * seconds
  const k1 = 0.0042 * layer.freq
  const k2 = 0.0102 * layer.freq
  const PH = layer.phaseSpread
  const ampI = sd.amp[i]!
  for (let j = 0; j < M; j++) {
    const s = M > 1 ? j / (M - 1) : 0.5
    let x: number
    let y: number
    let z: number
    if (layer.form === 'ribbon' || layer.form === 'tunnel') {
      const aMax = layer.length * rev
      const a = -aMax + 2 * aMax * s
      along[j] = clamp01((aMax - Math.abs(a)) / 170)
      if (layer.form === 'ribbon') {
        const th = (layer.twist * a) / 1000 + spin
        const wave =
          layer.amp *
          (Math.sin(k1 * a + phi + v * PH) * ampI +
            0.35 * Math.sin(k2 * a - 0.8 * phi + v * PH * 1.7))
        const off = v * layer.spread
        x = a
        y = wave + off * Math.cos(th)
        z = off * Math.sin(th) + 0.4 * layer.amp * Math.sin(k1 * 0.7 * a + 0.5 * phi + v * 3)
      } else {
        const th = (TAU * i) / Math.max(1, n) + (layer.twist * a) / 1000 + spin
        const r = layer.radius + 0.3 * layer.amp * ampI * Math.sin(k1 * a + phi + v * PH)
        x = r * Math.cos(th)
        y = r * Math.sin(th)
        z = a
      }
    } else if (layer.form === 'vortex') {
      // from the rim (s 0) into the centre, as far as the reveal
      const q = s * rev
      along[j] = clamp01(Math.min(s * M, (rev - q) * 6, 1))
      const th = (TAU * i) / Math.max(1, n) + spin + layer.twist * TAU * q
      const r =
        layer.radius *
        Math.pow(1 - q, 1.15) *
        (1 + 0.0004 * layer.amp * Math.sin(k1 * 1000 * q + phi + v * PH) * ampI)
      x = r * Math.cos(th)
      y = r * Math.sin(th)
      z = layer.depth * q
    } else {
      // rings: round its plane from its start over its arc, turning at its own speed
      const f = n > 1 ? i / (n - 1) : 1
      const rr0 =
        layer.radius * (1 - layer.spread + layer.spread * f) * (0.985 + 0.03 * sd.h[i]!) * rev
      const sign = i % 2 ? -1 : 1
      const th = sd.start[i]! + sd.arc[i]! * s + spin * sign * (0.72 + 0.56 * sd.h[i]!)
      const rr =
        rr0 +
        layer.wobble *
          (Math.sin(3 * th + phi + v * PH) + 0.4 * Math.sin(5 * th - 1.7 * phi + i * 0.3))
      const o = i * 6
      const c = Math.cos(th)
      const sn = Math.sin(th)
      x = (sd.axes[o]! * c + sd.axes[o + 3]! * sn) * rr
      y = (sd.axes[o + 1]! * c + sd.axes[o + 4]! * sn) * rr
      z = (sd.axes[o + 2]! * c + sd.axes[o + 5]! * sn) * rr
      along[j] = sd.arc[i]! >= TAU ? 1 : clamp01(Math.min(s, 1 - s) * 14)
    }
    out[j * 3] = x
    out[j * 3 + 1] = y
    out[j * 3 + 2] = z
  }
}

/**
 * The layer's own moves on a point, in place: drawn into its centre (`gather`), thrown out
 * (`blast`, each item `h` reaching its own share), turned (`rx ry rz`, dust also `turn`
 * a second about y) and placed (`x y z`).
 */
export function placer(layer: ResolvedLayer, seconds: number) {
  const g = 1 - layer.gather
  const ry = (layer.ry + (layer.kind === 'dust' ? layer.turn * seconds : 0)) * RAD
  const [cx, sx] = [Math.cos(layer.rx * RAD), Math.sin(layer.rx * RAD)]
  const [cy, sy] = [Math.cos(ry), Math.sin(ry)]
  const [cz, sz] = [Math.cos(layer.rz * RAD), Math.sin(layer.rz * RAD)]
  const blast = layer.blast
  return (p: Float32Array, o: number, h: number) => {
    let x = p[o]! * g
    let y = p[o + 1]! * g
    let z = p[o + 2]! * g
    if (blast) {
      const l = Math.hypot(x, y, z)
      const k = (blast * (0.8 + 0.5 * h)) / (l || 1)
      if (l) {
        x += x * k
        y += y * k
        z += z * k
      }
    }
    // about x, then y, then z
    let t = y * cx - z * sx
    z = y * sx + z * cx
    y = t
    t = x * cy + z * sy
    z = -x * sy + z * cy
    x = t
    t = x * cz - y * sz
    y = x * sz + y * cz
    x = t
    p[o] = x + layer.x
    p[o + 1] = y + layer.y
    p[o + 2] = z + layer.z
  }
}
