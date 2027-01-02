// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's depth of field (docs/spec/video.md, 14, Depth of field): each strand piece
 * and each speck has a circle of confusion from its depth, the camera's `focus` and its
 * `aperture`, which puts it in one of three blur classes: sharp (the full-size layer, as
 * without depth of field), soft (a layer half the size) and very soft (a quarter). A piece
 * between two classes is drawn in both, split by weight, so nothing pops as the focus moves.
 * Each smaller layer is blurred once and added to the full-size one before the bloom. Specks
 * out of focus are round bokeh sprites instead. With `aperture` 0 nothing here runs.
 */
import type { ResolvedField } from './params'
import type { AnyCanvas, Ctx2D, MakeCanvas } from './draw'

/** the soft class's circle of confusion, px of a 1080 px frame */
export const SOFT_COC = 6
/** the very soft class's circle of confusion: 0.7 of the aperture, within these */
const VERY_SOFT_MIN = 18
const VERY_SOFT_MAX = 64
/** a class's blur (σ) is its circle of confusion over this */
const SIGMA_OF_COC = 3
/** the share of the way between two classes' circles drawn in one class only, at each end */
const PURE = 0.25

/** the circle of confusion of light `depth` from the camera, px of a 1080 px frame */
export function circleOfConfusion(depth: number, focus: number, aperture: number): number {
  return (aperture * Math.abs(depth - focus)) / Math.max(depth, 1)
}

/** the very soft class's circle of confusion for an aperture */
export const verySoftCoc = (aperture: number) =>
  Math.min(VERY_SOFT_MAX, Math.max(VERY_SOFT_MIN, 0.7 * aperture))

/**
 * The blur class of a circle of confusion: `[lo, t]`, drawn in class `lo` (0 sharp, 1 soft,
 * 2 very soft) with weight 1 − t and in class lo + 1 with weight t. Only the middle half of
 * the way between two classes' circles is split (t strictly between 0 and 1).
 */
export function blurSplit(coc: number, verySoft: number): [lo: 0 | 1 | 2, t: number] {
  if (coc >= verySoft) return [2, 0]
  const lo = coc < SOFT_COC ? 0 : 1
  const a = lo === 0 ? 0 : SOFT_COC
  const b = lo === 0 ? SOFT_COC : verySoft
  const u = (coc - a) / (b - a)
  const t = u <= PURE ? 0 : u >= 1 - PURE ? 1 : (u - PURE) / (1 - 2 * PURE)
  return t === 1 ? [(lo + 1) as 1 | 2, 0] : [lo, t]
}

/** the bokeh sprite's alpha from its centre to its rim (a flat disc, a faint bright rim, a soft edge) */
const SPRITE_STOPS: readonly (readonly [number, number])[] = [
  [0, 0.72],
  [0.6, 0.8],
  [0.84, 1],
  [0.93, 0.55],
  [1, 0],
]
const SPRITE = 64
/** the sprite's mean alpha over its square (its light against a square speck's) */
const SPRITE_MEAN = (() => {
  let sum = 0
  const n = 200
  for (let i = 0; i < n; i++) {
    const r = (i + 0.5) / n
    let k = 0
    while (SPRITE_STOPS[k + 1]![0] < r) k++
    const [r0, a0] = SPRITE_STOPS[k]!
    const [r1, a1] = SPRITE_STOPS[k + 1]!
    sum += (a0 + ((a1 - a0) * (r - r0)) / (r1 - r0)) * 2 * r * (1 / n)
  }
  return (sum * Math.PI) / 4
})()

/** a speck stays a square while its circle of confusion is at most this, output px */
const SQUARE_COC = 1.5

/**
 * A speck's bokeh: the diameter (output px) and alpha of the sprite that stands for a square
 * speck of `size` px and alpha `a` whose circle of confusion is `coc` px, its light kept
 * (alpha × area), at most alpha 1. Null while the speck stays a square (coc ≤ 1.5 px).
 */
export function bokehOf(size: number, coc: number, a: number): [d: number, alpha: number] | null {
  if (coc <= SQUARE_COC) return null
  const d = Math.hypot(size, coc)
  return [d, Math.min(1, (a * size * size) / (d * d * SPRITE_MEAN))]
}

const sprites = new Map<string, AnyCanvas>()

function spriteOf(rgb: string, make: MakeCanvas): AnyCanvas {
  let s = sprites.get(rgb)
  if (!s) {
    if (sprites.size > 32) sprites.clear()
    s = make(SPRITE, SPRITE)
    const g = s.getContext('2d') as Ctx2D
    const gr = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2)
    for (const [o, a] of SPRITE_STOPS) gr.addColorStop(o, `rgba(${rgb},${a})`)
    g.fillStyle = gr
    g.fillRect(0, 0, SPRITE, SPRITE)
    sprites.set(rgb, s)
  }
  return s
}

/** one smaller class layer: drawn at 1/`scale`, blurred into `blurred` */
interface ClassLayer {
  scale: number
  canvas: AnyCanvas
  blurred: AnyCanvas
  used: boolean
}
const layersBySize = new Map<string, ClassLayer[]>()
let layersMaker: MakeCanvas | undefined

function classLayers(w: number, h: number, make: MakeCanvas): ClassLayer[] {
  // as draw.ts `scratchOf`
  if (make !== layersMaker) layersBySize.clear()
  layersMaker = make
  const key = `${w}x${h}`
  let ls = layersBySize.get(key)
  if (!ls) {
    if (layersBySize.size > 4) layersBySize.clear()
    ls = [2, 4].map((scale) => {
      const cw = Math.max(1, Math.round(w / scale))
      const ch = Math.max(1, Math.round(h / scale))
      return { scale, canvas: make(cw, ch), blurred: make(cw, ch), used: false }
    })
    layersBySize.set(key, ls)
  }
  return ls
}

export interface DepthOfField {
  /** the blur class of light `depth` from the camera (blurSplit) */
  split(depth: number): [lo: 0 | 1 | 2, t: number]
  /** the context class `k` draws on: 0 the sharp layer, 1 and 2 the smaller ones (cleared on first use) */
  ctx(k: 0 | 1 | 2): Ctx2D
  /**
   * draws a speck at (`x`, `y`), `size` px, alpha `a`, colour `rgb` ("r,g,b"), `depth` from
   * the camera, as a bokeh sprite when it is out of focus; false: it is in focus, the caller
   * draws it as without depth of field
   */
  speck(x: number, y: number, size: number, a: number, rgb: string, depth: number): boolean
  /** each smaller layer used, blurred and added to the sharp one */
  finish(): void
}

/**
 * The depth of field of a frame `w` × `h` whose sharp light is drawn on `sharp` (with
 * `lighter`); null when the camera's aperture is 0 (then the drawing is as without it).
 */
export function depthOfField(
  cam: ResolvedField['camera'],
  sharp: Ctx2D,
  w: number,
  h: number,
  make: MakeCanvas,
): DepthOfField | null {
  if (!(cam.aperture > 0)) return null
  const unit = h / 1080
  const { focus, aperture } = cam
  const verySoft = verySoftCoc(aperture)
  const layers = classLayers(w, h, make)
  for (const l of layers) l.used = false
  // the field's blend: light adds up, ink is laid over (draw.ts set it on the sharp layer)
  const op = sharp.globalCompositeOperation
  const ctxOf = (k: 0 | 1 | 2): Ctx2D => {
    if (k === 0) return sharp
    const l = layers[k - 1]!
    const g = l.canvas.getContext('2d') as Ctx2D
    if (!l.used) {
      l.used = true
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalCompositeOperation = 'source-over'
      g.globalAlpha = 1
      g.clearRect(0, 0, l.canvas.width, l.canvas.height)
      g.setTransform(1 / l.scale, 0, 0, 1 / l.scale, 0, 0)
      g.globalCompositeOperation = op
    }
    return g
  }
  return {
    split: (depth) => blurSplit(circleOfConfusion(depth, focus, aperture), verySoft),
    ctx: ctxOf,
    speck(x, y, size, a, rgb, depth) {
      const b = bokehOf(size, circleOfConfusion(depth, focus, aperture) * unit, a)
      if (!b) return false
      const [d, alpha] = b
      if (alpha < 0.002) return true
      // on the half-size layer: a quarter of the pixels to fill, and its slight blur keeps
      // the disc's edge (the very soft layer's would wash it out) and rounds a small square
      const g = ctxOf(1)
      if (d <= SOFT_COC * unit) {
        // a small one: a square (a sprite costs more), its light kept
        const side = d * 0.8
        g.fillStyle = `rgba(${rgb},${Math.min(1, (a * size * size) / (side * side)).toFixed(3)})`
        g.fillRect(x - side / 2, y - side / 2, side, side)
        return true
      }
      g.globalAlpha = alpha
      g.drawImage(spriteOf(rgb, make), x - d / 2, y - d / 2, d, d)
      g.globalAlpha = 1
      return true
    },
    finish() {
      sharp.globalCompositeOperation = op
      sharp.imageSmoothingEnabled = true
      layers.forEach((l, i) => {
        if (!l.used) return
        const sigma = ((i === 0 ? SOFT_COC : verySoft) * unit) / SIGMA_OF_COC / l.scale
        const b = l.blurred.getContext('2d') as Ctx2D
        b.globalCompositeOperation = 'copy'
        b.filter = `blur(${sigma.toFixed(2)}px)`
        b.drawImage(l.canvas, 0, 0)
        b.filter = 'none'
        sharp.drawImage(l.blurred, 0, 0, w, h)
      })
    },
  }
}
