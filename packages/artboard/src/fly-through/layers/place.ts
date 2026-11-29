// SPDX-License-Identifier: Apache-2.0
/**
 * Where a fly-through's background layers lie (docs/spec/fly-through.md, 12.2), pure and
 * Node-safe: each layer laid out once in layer space (the frame at the first stop at rest)
 * over its coverage, as pictures, a gradient or scattered pieces; each kind then gives the
 * layer's 2D matrix at t.
 */
import { fnv1a, mulberry32 } from '../../animation/random'
import type { FlyThroughBackLayer } from '../../types-fly-through'
import { pictureHeaderSize } from '../../utils/picture-header-size'
import type { Mat } from '../canvas/camera'
import { assetMeta, assetUrl, viewBoxOf } from '../strip/assets'
import { inFront, layerDepth } from './depth'

export type { Mat }

/** a picture placed in a layer, in that layer's coordinates (y down from the frame's top) */
export interface Piece {
  url: string
  x: number
  y: number
  w: number
  h: number
  pixel: boolean
  flip?: boolean
  opacity?: number
  /** a coin: it pops by the hero's x */
  coin?: string
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** the frame a fly-through's layers are laid out in */
export interface LayerFrame {
  width: number
  height: number
  /** where a bottom-aligned layer stands (a strip's ground line); absent: the frame's bottom */
  base?: number
  /** page px per art pixel of pixel assets; absent 4 */
  pixelScale?: number
  /** the fly-through's seed */
  seed?: number
  /** the kind slides its layers by their `drift` (the Fixed camera): they get a period (12.2) */
  drifts?: boolean
}

/** one layer laid out */
export interface PlacedLayer {
  /** its index in `fly-through.layers` */
  index: number
  layer: FlyThroughBackLayer
  depth: number
  front: boolean
  pieces: Piece[]
  /** a colour or gradient over the coverage */
  fill?: { colors: string[]; box: Box }
  /** a drifting layer: the distance (px) after which it looks as it did, where it wraps (12.2) */
  period?: number
}

/** a picture layer's pieces, and the period of its drift */
interface Made {
  pieces: Piece[]
  period?: number
}

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

/**
 * A piece's drawn size: pixel art at whole multiples of the scale, vector art `h` px tall (or
 * `w` px wide), at its own size when neither is given
 */
export function sized(svg: string, scale: number, h: number | undefined, w?: number) {
  const [, , vw, vh] = viewBoxOf(svg)
  if (assetMeta(svg).pixel) {
    const k = w
      ? Math.max(1, Math.round(w / (vw * scale)))
      : h
        ? Math.max(1, Math.round(h / (vh * scale)))
        : 1
    return { w: vw * scale * k, h: vh * scale * k, pixel: true }
  }
  const height = h ?? (w ? (w * vh) / vw : vh)
  return { w: w ?? (height * vw) / vh, h: height, pixel: false }
}

/** the inverse of a 2D matrix (null when it is singular) */
export function invert([a, b, c, d, e, f]: Mat): Mat | null {
  const det = a * d - b * c
  if (Math.abs(det) < 1e-12) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

const apply = ([a, b, c, d, e, f]: Mat, x: number, y: number): [number, number] => [
  a * x + c * y + e,
  b * x + d * y + f,
]

/**
 * What the frame can show of a layer over the given matrices (the frame mapped back through
 * each), plus `margin` (a tenth) of the frame on every side
 */
export function coverageOf(
  mats: readonly Mat[],
  frame: { width: number; height: number },
  margin = 0.1,
): Box {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const mx = frame.width * margin
  const my = frame.height * margin
  for (const m of mats) {
    const inv = invert(m)
    if (!inv) continue
    for (const [x, y] of [
      [-mx, -my],
      [frame.width + mx, -my],
      [-mx, frame.height + my],
      [frame.width + mx, frame.height + my],
    ] as const) {
      const [u, v] = apply(inv, x, y)
      x0 = Math.min(x0, u)
      x1 = Math.max(x1, u)
      y0 = Math.min(y0, v)
      y1 = Math.max(y1, v)
    }
  }
  if (!Number.isFinite(x0))
    return { x: -mx, y: -my, w: frame.width + 2 * mx, h: frame.height + 2 * my }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** the picture a layer draws: its URL and its natural size (an SVG's viewBox, a raster's px) */
function pictureOf(layer: FlyThroughBackLayer, assets: Readonly<Record<string, string>>) {
  if (layer.asset) {
    const svg = assets[layer.asset]
    if (!svg) return null
    return { url: assetUrl(svg), svg }
  }
  if (layer.src) {
    const size = pictureHeaderSize(layer.src)
    if (!size?.width || !size.height) return null
    return { url: layer.src, size }
  }
  return null
}

/** the y a layer's aligned edge stands at, moved up by `lift` (shares of the frame's height) */
function edgeY(layer: FlyThroughBackLayer, frame: LayerFrame, lift: number) {
  const H = frame.height
  const align = layer.align === 'top' ? 'top' : layer.align === 'center' ? 'center' : 'bottom'
  const edge = align === 'top' ? 0 : align === 'center' ? H / 2 : (frame.base ?? H)
  return { align, y: edge - lift * H }
}

function picturePieces(
  layer: FlyThroughBackLayer,
  assets: Readonly<Record<string, string>>,
  frame: LayerFrame,
  box: Box,
): Made {
  const pic = pictureOf(layer, assets)
  if (!pic) return { pieces: [] }
  const { width: W, height: H } = frame
  const scale = frame.pixelScale ?? 4
  const repeat = ['y', 'both', 'none'].includes(layer.repeat ?? '') ? layer.repeat! : 'x'
  let w: number
  let h: number
  let pixel = false
  if (pic.svg) ({ w, h, pixel } = sized(pic.svg, scale, (layer.height ?? 1) * H))
  else {
    h = (layer.height ?? 1) * H
    w = (h * pic.size!.width) / pic.size!.height
  }
  const { align, y: edge } = edgeY(layer, frame, layer.lift ?? 0)
  // once, without a height: covering the frame, centred (a backdrop)
  if (repeat === 'none' && layer.height === undefined) {
    const k = Math.max(W / w, H / h)
    w *= k
    h *= k
    const y = align === 'top' ? -(layer.lift ?? 0) * H : align === 'center' ? (H - h) / 2 : H - h
    return { pieces: [{ url: pic.url, x: (W - w) / 2, y, w, h, pixel, opacity: layer.opacity }] }
  }
  const top = align === 'top' ? edge : align === 'center' ? edge - h / 2 : edge - h
  const across = repeat === 'x' || repeat === 'both'
  const down = repeat === 'y' || repeat === 'both'
  // a drifting layer wraps at its period (12.2): a tile, two when mirrored, a picture drawn once
  // the frame and itself; it is made over `[0, period + W]`, so no offset shows an edge
  const pitch = across ? w : W + w
  const period = frame.drifts && layer.drift ? pitch * (across && layer.mirror ? 2 : 1) : undefined
  const to = period ? Math.max(box.x + box.w, period + W) : box.x + box.w
  const xs: { x: number; odd: boolean }[] = []
  const x0 = (W - w) / 2
  if (across)
    for (let i = Math.floor(box.x / w); i * w < to; i++) xs.push({ x: i * w, odd: i % 2 !== 0 })
  else if (period)
    for (let k = Math.ceil((box.x - x0 - w) / pitch); x0 + k * pitch < to; k++)
      xs.push({ x: x0 + k * pitch, odd: false })
  else xs.push({ x: x0, odd: false })
  const ys: number[] = []
  if (down) for (let j = Math.floor((box.y - top) / h); top + j * h < box.y + box.h; j++) ys.push(j)
  else ys.push(0)
  const out: Piece[] = []
  for (const j of ys)
    for (const { x, odd } of xs)
      out.push({
        url: pic.url,
        x,
        y: top + j * h,
        // vector copies overlap by a pixel, so no hairline shows where they meet
        w: across && !pixel ? w + 1 : w,
        h: down && !pixel ? h + 1 : h,
        pixel,
        flip: layer.mirror && across && odd,
        opacity: layer.opacity,
      })
  return { pieces: out, period }
}

function scatteredPieces(
  layer: FlyThroughBackLayer,
  index: number,
  assets: Readonly<Record<string, string>>,
  frame: LayerFrame,
  box: Box,
): Made {
  const set = layer.pieces
  if (!set) return { pieces: [] }
  const svgs = set.assets.map((id) => assets[id]).filter((s): s is string => !!s)
  if (!svgs.length) return { pieces: [] }
  const random = mulberry32(fnv1a(`${frame.seed ?? 1}:layer${index}`))
  const scale = frame.pixelScale ?? 4
  const out: Piece[] = []
  const every = Math.max(20, set.every)
  // a drifting scatter is made over one period, the frame's width, and repeated (12.2)
  const period = frame.drifts && layer.drift ? frame.width : undefined
  const from = period ? 0 : box.x
  const end = period ?? box.x + box.w
  for (let x = from + random() * every; x < end; x += every * (0.6 + random() * 0.8)) {
    const svg = svgs[Math.floor(random() * svgs.length)]!
    const lift = set.lift[0] + random() * (set.lift[1] - set.lift[0])
    const size = sized(svg, scale, set.height && set.height * frame.height)
    const { align, y: edge } = edgeY(layer, frame, lift)
    const y = align === 'top' ? edge : align === 'center' ? edge - size.h / 2 : edge - size.h
    out.push({ url: assetUrl(svg), x, y, ...size, opacity: layer.opacity })
  }
  if (!period) return { pieces: out }
  const to = Math.max(box.x + box.w, 2 * period)
  const copies: Piece[] = []
  for (let k = Math.floor(box.x / period); k * period < to; k++)
    for (const p of out) copies.push({ ...p, x: p.x + k * period })
  return { pieces: copies, period }
}

/** a coverage at most 200 frames from the frame each way (a camera turned edge-on to a layer) */
function clampBox(box: Box, frame: { width: number; height: number }): Box {
  const lim = (v: number, size: number) => Math.min(200 * size, Math.max(-200 * size, v))
  const x0 = lim(box.x, frame.width)
  const y0 = lim(box.y, frame.height)
  return {
    x: x0,
    y: y0,
    w: lim(box.x + box.w, frame.width) - x0,
    h: lim(box.y + box.h, frame.height) - y0,
  }
}

/**
 * The fly-through's layers laid out; `cover(depth, index)` is what the frame can show of a layer of
 * that depth over the track (each kind's own, or `coverageOf` its matrices)
 */
export function placeLayers(
  layers: readonly FlyThroughBackLayer[] | undefined,
  assets: Readonly<Record<string, string>> | undefined,
  frame: LayerFrame,
  cover: (depth: number, index: number) => Box,
): PlacedLayer[] {
  const out: PlacedLayer[] = []
  for (const [index, layer] of (layers ?? []).entries()) {
    const depth = layerDepth(layer)
    const box = clampBox(cover(depth, index), frame)
    const placed: PlacedLayer = { index, layer, depth, front: inFront(layer), pieces: [] }
    if (layer.colors?.length) placed.fill = { colors: layer.colors, box }
    else {
      const made = layer.pieces
        ? scatteredPieces(layer, index, assets ?? {}, frame, box)
        : picturePieces(layer, assets ?? {}, frame, box)
      placed.pieces = made.pieces
      if (made.period) placed.period = made.period
    }
    if (placed.fill || placed.pieces.length) out.push(placed)
  }
  return out
}

/**
 * A fly-through's layers when its camera never moves (a 3D object, the Fixed camera): laid out over
 * the frame; the Fixed camera's drifting layers get their period and the room it needs (12.2)
 */
export function standingLayers(
  flyThrough: {
    kind?: string
    layers?: FlyThroughBackLayer[]
    assets?: Record<string, string>
    seed?: number
  },
  frame: { width: number; height: number },
): PlacedLayer[] {
  return placeLayers(
    flyThrough.layers,
    flyThrough.assets,
    { ...frame, seed: flyThrough.seed, drifts: flyThrough.kind === 'fixed' },
    () => coverageOf([IDENTITY], frame),
  )
}

/**
 * The Fixed camera's drift: a layer slides by `drift × width` a second, wrapping at its `period`
 * px (`PlacedLayer.period`, 12.2; absent: the frame's width), so the offset stays within one
 * period however long the show runs
 */
export function driftMatrix(
  layer: FlyThroughBackLayer,
  seconds: number,
  frame: { width: number },
  period = frame.width,
): Mat {
  const shift = (layer.drift ?? 0) * frame.width * seconds
  const w = Math.max(1, period)
  return [1, 0, 0, 1, -(((shift % w) + w) % w), 0]
}
