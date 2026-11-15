// SPDX-License-Identifier: Apache-2.0
// Paints a video frame (scene.ts) on a 2D canvas: each layer's picture with its draw op's
// opacity, transform, clips, filters and soft masks, its pieces after it; a page in a
// transition through a second canvas so the transition moves and fades the page as one
// (docs/spec/editors.md, Video and animated GIF export). Works on a page's canvas and on an
// OffscreenCanvas in a worker.
import type { MotionFrame } from '../../animation/frame'
import { anyMask } from '../../animation/material-sig'
import type { MaskPlan } from '../../animation/pieces'
import {
  IDENTITY,
  clipOf,
  filtersOf,
  invert,
  motionMatrix,
  mul,
  parseOrigin,
  type ClipShape,
  type DrawOp,
  type FilterFn,
  type Mat,
  type PageDraw,
  type PageMeta,
  type PieceOp,
  type SoftMask,
} from './scene'

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** a picture and where it goes on its page (page px) */
export interface Picture {
  image: CanvasImageSource
  rect: { x: number; y: number; w: number; h: number }
}

/** a layer's pictures: its own, a count up's for each text it shows, a boil's frames */
export interface LayerPictures {
  picture: Picture | null
  texts?: Map<string, Picture>
  boil?: Map<number, Picture>
}

/** where a page's px go in the frame: output = page px × scale + (x, y) */
export interface Placement {
  scale: number
  x: number
  y: number
}

export interface DrawnPage {
  meta: PageMeta
  layers: LayerPictures[]
  placement: Placement
  /** a playing clip's picture for this frame (element id → decoded frame; null: poster) */
  clips?: Map<string, (CanvasImageSource & { width: number; height: number }) | null>
  /** this frame's pictures of sampled layers, by layer (LayerMeta.sampled) */
  samples?: Map<number, Picture | null>
}

/**
 * canvases of the frame's size for the work between layers: `page`, `layer`, `mask`, `run`,
 * `blur` and `half` (a motion-blurred run, its copies and a smear at half size) and `film`
 * (the frame before its grade, look.ts)
 */
export type Scratch = (name: 'page' | 'layer' | 'mask' | 'blur' | 'run' | 'half' | 'film') => {
  canvas: CanvasImageSource
  ctx: Ctx2D
}

const placed = (p: Placement, shake?: [number, number]): Mat => [
  p.scale,
  0,
  0,
  p.scale,
  p.x + (shake?.[0] ?? 0) * p.scale,
  p.y + (shake?.[1] ?? 0) * p.scale,
]

function clipPath(ctx: Ctx2D, shape: ClipShape) {
  ctx.beginPath()
  if ('rect' in shape) {
    if (shape.r && typeof ctx.roundRect === 'function') ctx.roundRect(...shape.rect, shape.r)
    else ctx.rect(...shape.rect)
  } else if ('circle' in shape)
    ctx.arc(shape.circle[0], shape.circle[1], Math.max(0, shape.circle[2]), 0, Math.PI * 2)
  else if ('ellipse' in shape) {
    const [cx, cy, rx, ry] = shape.ellipse
    ctx.ellipse(cx, cy, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2)
  } else {
    const p = shape.poly
    ctx.moveTo(p[0]!, p[1]!)
    for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!)
    ctx.closePath()
  }
  ctx.clip()
}

const num = (n: number) => Math.round(n * 1e4) / 1e4

/** the CSS filter string for canvas 2D, lengths scaled from page px to the frame's */
export function filterString(filters: readonly FilterFn[], scale: number): string {
  return filters
    .map((f) => {
      if (f[0] === 'blur') return `blur(${num(f[1] * scale)}px)`
      if (f[0] === 'hue-rotate') return `hue-rotate(${num(f[1])}deg)`
      if (f[0] === 'drop-shadow')
        return `drop-shadow(${num(f[1] * scale)}px ${num(f[2] * scale)}px ${num(f[3] * scale)}px ${f[4]})`
      return `${f[0]}(${num(f[1])})`
    })
    .join(' ')
}

/** a matrix's average scale (filter lengths follow the element's own scale, as in CSS) */
const scaleOf = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

/** generated mask frames, by plan and frame (each computed once) */
const maskFrames = new Map<string, CanvasImageSource>()

function maskFrame(plan: MaskPlan, frame: number): CanvasImageSource | null {
  const key = [plan.p, plan.s, plan.w, plan.h, plan.ps.join(), JSON.stringify(plan.q), frame].join(
    '|',
  )
  let out = maskFrames.get(key)
  if (out) return out
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(plan.w, plan.h)
      : Object.assign(document.createElement('canvas'), { width: plan.w, height: plan.h })
  const g = canvas.getContext('2d') as Ctx2D | null
  if (!g) return null
  // as pieces.ts draws its sprite: the pattern's threshold at the frame's progress
  const map = anyMask(plan.p, plan.s, plan.w, plan.h, plan.q)
  const img = g.createImageData(plan.w, plan.h)
  const p = (plan.ps[frame] ?? 1) * 1.08
  for (let i = 0; i < plan.w * plan.h; i++) {
    const a = (p - map[i]!) / 0.08
    img.data[i * 4 + 3] = a <= 0 ? 0 : a >= 1 ? 255 : a * 255
  }
  g.putImageData(img, 0, 0)
  out = canvas
  if (maskFrames.size > 64) maskFrames.clear()
  maskFrames.set(key, out)
  return out
}

/** a soft mask drawn on `ctx` (cleared first): opaque where the layer shows */
function paintMask(ctx: Ctx2D, m: SoftMask, at: Mat) {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.clearRect(0, 0, width, height)
  ctx.setTransform(...mul(at, m.matrix))
  if (m.spot) {
    const [r, cx, cy, feather] = m.spot
    const x = (cx / 100) * m.w
    const y = (cy / 100) * m.h
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(0.001, r))
    const inner = Math.min(1, Math.max(0, 1 - feather / 100))
    g.addColorStop(0, '#000')
    g.addColorStop(inner, '#000')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, m.w, m.h)
  } else if (m.mask) {
    const frame = maskFrame(m.mask.plan, m.mask.frame)
    if (frame) ctx.drawImage(frame, 0, 0, m.w, m.h)
  }
}

/** the picture a draw op shows: a sample, a boil frame, a count up's number, or its own */
function pictureOf(op: DrawOp, page: DrawnPage): Picture | null | undefined {
  const layer = page.layers[op.layer]
  if (op.sample !== undefined || op.glyphs !== undefined) return page.samples?.get(op.layer)
  if (op.boil !== undefined && layer?.boil?.has(op.boil)) return layer.boil.get(op.boil)
  if (op.text !== undefined && layer?.texts?.has(op.text)) return layer.texts.get(op.text)
  return layer?.picture
}

/** the layer itself: clips, filters, then its picture or its clip's frame */
function paintLayer(ctx: Ctx2D, op: DrawOp, page: DrawnPage, at: Mat, alpha: number) {
  const meta = page.meta.layers[op.layer]
  ctx.save()
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha))
  for (const c of op.clips) {
    ctx.setTransform(...mul(at, c.matrix))
    clipPath(ctx, c.shape)
  }
  if (op.filters?.length)
    ctx.filter = filterString(op.filters, page.placement.scale * scaleOf(op.matrix))
  const frame = meta?.media ? page.clips?.get(meta.media) : undefined
  if (op.clip !== undefined && op.clipBox && frame) {
    // the clip's own picture, contained in its box as the show's player shows it
    const { w, h } = op.clipBox
    const s = Math.min(w / frame.width, h / frame.height)
    ctx.setTransform(...mul(at, op.clipBox.matrix))
    ctx.drawImage(
      frame,
      (w - frame.width * s) / 2,
      (h - frame.height * s) / 2,
      frame.width * s,
      frame.height * s,
    )
  } else {
    const picture = pictureOf(op, page)
    if (picture) {
      ctx.setTransform(...mul(at, op.matrix))
      const { x, y, w, h } = picture.rect
      ctx.drawImage(picture.image, x, y, w, h)
    }
  }
  ctx.restore()
}

const SPARK = [50, 0, 61, 39, 100, 50, 61, 61, 50, 100, 39, 61, 0, 50, 39, 39]

/** a generated piece: a dot, a spark, paper, a leaf, a petal, a bubble or a ghost */
function paintPiece(ctx: Ctx2D, p: PieceOp, page: DrawnPage, at: Mat) {
  ctx.save()
  ctx.globalAlpha = Math.min(1, Math.max(0, p.alpha))
  if (p.ghost) {
    const picture = page.layers[p.ghost.layer]?.picture
    if (picture) {
      if (p.clip) {
        ctx.setTransform(...mul(at, p.matrix))
        clipPath(ctx, p.clip)
      }
      if (p.filters?.length)
        ctx.filter = filterString(p.filters, page.placement.scale * scaleOf(p.matrix))
      ctx.setTransform(...mul(at, p.ghost.matrix))
      const { x, y, w, h } = picture.rect
      ctx.drawImage(picture.image, x, y, w, h)
    }
    ctx.restore()
    return
  }
  ctx.setTransform(...mul(at, p.matrix))
  const { w, h } = p
  ctx.beginPath()
  if (p.look === 'dot' || p.look === 'bubble')
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (p.look === 'spark') {
    for (let i = 0; i < SPARK.length; i += 2) {
      const x = (SPARK[i]! / 100) * w
      const y = (SPARK[i + 1]! / 100) * h
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    }
    ctx.closePath()
  } else if (p.look === 'leaf' || p.look === 'petal') {
    // CSS border-radius `0 80%` (a leaf) or `0 70%` (a petal)
    const k = p.look === 'leaf' ? 0.8 : 0.7
    const r = { x: k * w, y: k * h }
    if (typeof ctx.roundRect === 'function') ctx.roundRect(0, 0, w, h, [0, r, 0, r])
    else ctx.rect(0, 0, w, h)
  } else if (typeof ctx.roundRect === 'function') ctx.roundRect(0, 0, w, h, 1)
  else ctx.rect(0, 0, w, h)
  if (p.look === 'bubble') {
    ctx.strokeStyle = p.color
    ctx.lineWidth = 1.5
    ctx.stroke()
  } else {
    ctx.fillStyle = p.color
    ctx.fill()
  }
  ctx.restore()
}

/** a box of an area past which a smear is blurred at half size (a quarter of the work) */
const HALF_SMEAR = 250_000

/**
 * A run of ops that move together (blur.ts): drawn once on the `run` canvas, that picture
 * added on the `blur` canvas once per sample, moved as the sample's move (`lighter` at 1/n
 * opacity: the average of their premultiplied colours), then drawn on the frame as one
 * picture, through a soft blur where the samples lie far apart. Only the box the copies
 * cover is cleared, copied and blurred.
 */
function drawRun(
  ctx: Ctx2D,
  ops: DrawOp[],
  trail: NonNullable<DrawOp['trail']>,
  page: DrawnPage,
  scratch: Scratch,
  shake?: [number, number],
) {
  const at = placed(page.placement, shake)
  const r = scratch('run')
  const { width, height } = r.ctx.canvas
  const box = runBox(ops, trail, page, at, width, height)
  if (!box) return
  const [x, y, w, h] = box
  const reset = (c: Ctx2D) => {
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalAlpha = 1
    c.filter = 'none'
    c.globalCompositeOperation = 'source-over'
    c.clearRect(x, y, w, h)
  }
  reset(r.ctx)
  for (const op of ops) drawOp(r.ctx, op, page, scratch, shake)
  const b = scratch('blur')
  reset(b.ctx)
  b.ctx.globalCompositeOperation = 'lighter'
  b.ctx.globalAlpha = 1 / trail.moves.length
  const back = invert(at)
  for (const move of trail.moves) {
    b.ctx.setTransform(...mul(mul(at, move), back))
    b.ctx.drawImage(r.canvas, x, y, w, h, x, y, w, h)
  }
  b.ctx.setTransform(1, 0, 0, 1, 0, 0)
  b.ctx.globalAlpha = 1
  b.ctx.globalCompositeOperation = 'source-over'
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  if (!trail.smear) ctx.drawImage(b.canvas, x, y, w, h, x, y, w, h)
  else if (w * h <= HALF_SMEAR) {
    ctx.filter = `blur(${num(trail.smear)}px)`
    ctx.drawImage(b.canvas, x, y, w, h, x, y, w, h)
  } else {
    // a large box: blurred at half size, then drawn back at full size
    const half = scratch('half')
    const hw = Math.ceil(w / 2)
    const hh = Math.ceil(h / 2)
    half.ctx.setTransform(1, 0, 0, 1, 0, 0)
    half.ctx.globalAlpha = 1
    half.ctx.globalCompositeOperation = 'copy'
    half.ctx.filter = `blur(${num(trail.smear / 2)}px)`
    half.ctx.drawImage(b.canvas, x, y, w, h, 0, 0, hw, hh)
    half.ctx.filter = 'none'
    half.ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(half.canvas, 0, 0, hw, hh, x, y, w, h)
  }
  ctx.restore()
}

/**
 * The output px box a run's copies cover, with room for its smear, inside the frame; null
 * when it lies wholly outside. A filter (a shadow, a glow) may draw past a layer's picture:
 * such a run takes the whole frame.
 */
function runBox(
  ops: DrawOp[],
  trail: NonNullable<DrawOp['trail']>,
  page: DrawnPage,
  at: Mat,
  width: number,
  height: number,
): [number, number, number, number] | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const ends = [IDENTITY, trail.moves[0]!, trail.moves.at(-1)!]
  for (const op of ops) {
    const r = page.meta.layers[op.layer]?.rect
    if (!r || op.filters?.length || op.pieces?.length) return [0, 0, width, height]
    for (const move of ends) {
      const m = mul(mul(at, move), op.matrix)
      for (const [px, py] of [
        [r.x, r.y],
        [r.x + r.w, r.y],
        [r.x, r.y + r.h],
        [r.x + r.w, r.y + r.h],
      ] as const) {
        const ox = m[0] * px + m[2] * py + m[4]
        const oy = m[1] * px + m[3] * py + m[5]
        x0 = Math.min(x0, ox)
        y0 = Math.min(y0, oy)
        x1 = Math.max(x1, ox)
        y1 = Math.max(y1, oy)
      }
    }
  }
  const pad = 2 + (trail.smear ?? 0) * 3
  const left = Math.max(0, Math.floor(x0 - pad))
  const top = Math.max(0, Math.floor(y0 - pad))
  const right = Math.min(width, Math.ceil(x1 + pad))
  const bottom = Math.min(height, Math.ceil(y1 + pad))
  if (right <= left || bottom <= top) return null
  return [left, top, right - left, bottom - top]
}

function drawOp(
  ctx: Ctx2D,
  op: DrawOp,
  page: DrawnPage,
  scratch: Scratch,
  shake?: [number, number],
) {
  const at = placed(page.placement, shake)
  // a blend mixes the layer with what is drawn below it (motion/masks-blend.md 10.5)
  const blend = op.blend ?? 'source-over'
  if (op.alpha > 0) {
    if (!op.masks?.length) {
      ctx.save()
      ctx.globalCompositeOperation = blend
      paintLayer(ctx, op, page, at, op.alpha)
      ctx.restore()
    } else {
      // masked: the layer on its own canvas, each mask cut out of it, then on the frame
      const layer = scratch('layer')
      const mask = scratch('mask')
      const { width, height } = layer.ctx.canvas
      layer.ctx.setTransform(1, 0, 0, 1, 0, 0)
      layer.ctx.globalCompositeOperation = 'source-over'
      layer.ctx.clearRect(0, 0, width, height)
      paintLayer(layer.ctx, op, page, at, 1)
      for (const m of op.masks) {
        paintMask(mask.ctx, m, at)
        layer.ctx.save()
        layer.ctx.setTransform(1, 0, 0, 1, 0, 0)
        layer.ctx.globalCompositeOperation = 'destination-in'
        layer.ctx.drawImage(mask.canvas, 0, 0)
        layer.ctx.restore()
      }
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = Math.min(1, op.alpha)
      ctx.globalCompositeOperation = blend
      ctx.drawImage(layer.canvas, 0, 0)
      ctx.restore()
    }
  }
  for (const p of op.pieces ?? []) paintPiece(ctx, p, page, at)
}

/**
 * a page's layers as its draw ops say, inside the page (a layer's picture may reach past
 * it: capture.ts), as the player clips the page
 */
function drawPage(
  ctx: Ctx2D,
  draw: Pick<PageDraw, 'ops' | 'shake'>,
  page: DrawnPage,
  scratch: Scratch,
): void {
  ctx.save()
  ctx.setTransform(...placed(page.placement, draw.shake))
  ctx.beginPath()
  ctx.rect(0, 0, page.meta.width, page.meta.height)
  ctx.clip()
  for (let i = 0; i < draw.ops.length;) {
    const op = draw.ops[i]!
    if (op.trail) {
      drawRun(ctx, draw.ops.slice(i, i + op.trail.count), op.trail, page, scratch, draw.shake)
      i += op.trail.count
    } else {
      drawOp(ctx, op, page, scratch, draw.shake)
      i++
    }
  }
  ctx.restore()
}

/**
 * The incoming page of a transition, from `buffer`, moved, clipped, filtered and faded as a
 * whole about the transition's origin
 */
function drawTransition(
  ctx: Ctx2D,
  buffer: CanvasImageSource,
  frame: MotionFrame,
  origin: string | undefined,
  page: DrawnPage,
) {
  const { width: w, height: h } = page.meta
  const [cx, cy] = origin ? parseOrigin(origin, w, h) : [w / 2, h / 2]
  const box = { parent: IDENTITY, cx, cy, w, h, box: IDENTITY }
  const at = placed(page.placement)
  const move = mul(at, motionMatrix(frame, box))
  ctx.save()
  ctx.globalAlpha = Math.min(1, Math.max(0, frame.opacity ?? 1))
  const shape = clipOf(frame, w, h)
  if (shape) {
    ctx.setTransform(...move)
    clipPath(ctx, shape)
  }
  const filters = filtersOf(frame)
  if (filters.length) ctx.filter = filterString(filters, page.placement.scale)
  // the buffer is in output px: back to page px, moved, and out again
  ctx.setTransform(...mul(move, invert(at)))
  ctx.drawImage(buffer, 0, 0)
  ctx.restore()
}

/**
 * The frame on `ctx` (output px): black where no page is, each page of the scene bottom
 * first. `scratch` gives canvases of the same size for transitions and masks.
 */
export function drawFrame(
  ctx: Ctx2D,
  scene: PageDraw[],
  pageOf: (planIndex: number) => DrawnPage,
  scratch: Scratch,
): void {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  for (const draw of scene) {
    const page = pageOf(draw.page)
    if (!draw.transition) {
      drawPage(ctx, draw, page, scratch)
      continue
    }
    const b = scratch('page')
    b.ctx.setTransform(1, 0, 0, 1, 0, 0)
    b.ctx.globalAlpha = 1
    b.ctx.filter = 'none'
    b.ctx.globalCompositeOperation = 'source-over'
    b.ctx.clearRect(0, 0, width, height)
    drawPage(b.ctx, draw, page, scratch)
    drawTransition(ctx, b.canvas, draw.transition, draw.origin, page)
  }
}
