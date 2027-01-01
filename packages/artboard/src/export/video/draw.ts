// SPDX-License-Identifier: Apache-2.0
// Paints a video frame (scene.ts) on a 2D canvas: each layer's picture with its draw op's
// opacity, transform, clips, filters and soft masks, its pieces after it; a page in a
// transition through a second canvas so the transition moves and fades the page as one
// (docs/spec/editors.md, Video and animated GIF export). Works on a page's canvas and on an
// OffscreenCanvas in a worker.
import type { MotionFrame } from '../../animation/frame'
import { anyMask } from '../../animation/material-sig'
import type { MaskPlan } from '../../animation/pieces'
import { canvasBlend } from '../../animation/clip-shape'
import {
  IDENTITY,
  boxOf,
  clipOf,
  filtersOf,
  invert,
  motionMatrix,
  mul,
  parseOrigin,
  scaleOf,
  type ClipShape,
  type DrawOp,
  type FilterFn,
  type Mat,
  type PageDraw,
  type PageMeta,
  type PieceOp,
  type SoftMask,
} from './scene'
import { slides } from './blur'
import { filterReach, shared } from './nest'
import { vectorPicture } from './stroke-draw'
import { tinted } from './tint'
import { imageFilterCss } from '../../utils/image-filters'

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** a picture and where it goes on its page (page px) */
export interface Picture {
  image: CanvasImageSource
  rect: { x: number; y: number; w: number; h: number }
  /** only so many px of the image, from its top left corner (a group's canvas) */
  part?: [number, number]
}

/** a layer's pictures: its own, a boil's frames and its element's colours (LayerMeta.tints) */
export interface LayerPictures {
  picture: Picture | null
  boil?: Map<number, Picture>
  tints?: Map<string, Picture>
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
  /** a fly-through deck's page: its own fill, drawn under the fly-through (CapturedPage.backdrop) */
  backdrop?: Picture | null
}

/**
 * canvases of the frame's size, or of `w` × `h` where that is larger, for the work between
 * layers: `page`, `layer`, `mask`, `run`, `blur` (a motion-blurred run and its copies),
 * and `film` (the frame before its grade, look.ts). `group-n` (a group drawn as one, n groups
 * deep) is only `w` × `h` or a little more; `run-small` and `blur-small` are SMALL px a side
 */
export type Scratch = (
  name:
    | 'page'
    | 'layer'
    | 'mask'
    | 'blur'
    | 'run'
    | 'film'
    | 'run-small'
    | 'blur-small'
    | `group-${number}`,
  w?: number,
  h?: number,
) => {
  canvas: CanvasImageSource
  ctx: Ctx2D
}

/**
 * The side of the canvases a small run is blurred on: drawing from a canvas and then on it
 * again copies all of it, which cost each small mover 4 ms at 1080p, whatever its size
 */
export const SMALL = 512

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

/**
 * Keeps what is drawn next to an output px box: a filter's work covers the whole canvas
 * otherwise (30 ms at 1080p for the smallest picture)
 */
function clipTo(ctx: Ctx2D, x: number, y: number, w: number, h: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
}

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

/**
 * the picture a draw op shows: a sample, its shape stroked as far as it is drawn or painted
 * in its colour, a boil frame, or its own
 */
function pictureOf(op: DrawOp, page: DrawnPage): Picture | null | undefined {
  const layer = page.layers[op.layer]
  if (op.sample !== undefined || op.glyphs !== undefined) return page.samples?.get(op.layer)
  const rest = op.deep !== undefined ? page.samples?.get(op.layer) : layer?.picture
  const meta = page.meta.layers[op.layer]
  const vector = op.vector ? meta?.vector : op.tint && meta?.recolour
  const box = vector && page.meta.targets[vector.id]?.box
  if (vector && box && rest)
    return vectorPicture(
      op.tint ? tinted(vector, op.tint) : vector,
      box,
      rest,
      op.vector ?? { draw: [] },
    )
  if (op.deep !== undefined) return rest
  if (op.boil !== undefined && layer?.boil?.has(op.boil)) return layer.boil.get(op.boil)
  if (op.tint !== undefined && layer?.tints?.has(op.tint)) return layer.tints.get(op.tint)
  return layer?.picture
}

/** the layer itself: clips, filters, then its picture (`group`: a group's) or its clip's frame */
function paintLayer(
  ctx: Ctx2D,
  op: DrawOp,
  page: DrawnPage,
  at: Mat,
  alpha: number,
  group?: Picture,
) {
  const meta = page.meta.layers[op.layer]
  ctx.save()
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha))
  // pixel art keeps its square pixels at any scale or sub-pixel place (design-styles.md)
  if (meta?.pixelated) ctx.imageSmoothingEnabled = false
  for (const c of op.clips) {
    ctx.setTransform(...mul(at, c.matrix))
    clipPath(ctx, c.shape)
  }
  if (op.filters?.length) ctx.filter = filterString(op.filters, page.placement.scale)
  const frame = meta?.media ? page.clips?.get(meta.media) : undefined
  if (op.clip !== undefined && op.clipBox && frame) {
    // the clip's own picture, contained in its box as the show's player shows it, or
    // covering it, cut at its edges (a filled slot: docs/spec/video.md, 11, Slots)
    const { w, h, cover } = op.clipBox
    // zoomed and placed as CSS object-position and scale place it (media/frame.ts)
    const crop = meta?.frame ?? { scale: 1, x: 0.5, y: 0.5 }
    const s = (cover ? Math.max : Math.min)(w / frame.width, h / frame.height) * crop.scale
    ctx.setTransform(...mul(at, op.clipBox.matrix))
    if (cover || meta?.frame) {
      ctx.beginPath()
      ctx.rect(0, 0, w, h)
      ctx.clip()
    }
    // a canvas filter's blur is in output pixels, a clip's in page pixels
    const look = meta?.frame?.filters
    if (look) {
      const k = page.placement.scale * scaleOf(op.clipBox.matrix)
      const css = imageFilterCss({ ...look, blur: look.blur * k })
      if (css) ctx.filter = ctx.filter && ctx.filter !== 'none' ? `${css} ${ctx.filter}` : css
    }
    ctx.drawImage(
      frame,
      (w - frame.width * s) * crop.x,
      (h - frame.height * s) * crop.y,
      frame.width * s,
      frame.height * s,
    )
  } else {
    const picture = group ?? pictureOf(op, page)
    if (picture) {
      const m = mul(at, op.matrix)
      const { x, y, w, h } = picture.rect
      if (op.filters?.length) {
        const reach = filterReach(op.filters) * page.placement.scale
        const [x0, y0, x1, y1] = boxOf(picture.rect, [m], reach + 2).map(Math.round)
        clipTo(ctx, x0!, y0!, x1! - x0!, y1! - y0!)
      }
      ctx.setTransform(...m)
      if (picture.part) ctx.drawImage(picture.image, 0, 0, ...picture.part, x, y, w, h)
      else ctx.drawImage(picture.image, x, y, w, h)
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
    // a pixel-art layer's copies keep its square pixels too
    if (page.meta.layers[p.ghost.layer]?.pixelated) ctx.imageSmoothingEnabled = false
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
  shake: [number, number] | undefined,
  depth: number,
) {
  const { width, height } = ctx.canvas
  const box = opsBox(ops, depth, endsOf(trail), 2 + (trail.smear ?? 0) * 3, page, shake, [
    width,
    height,
  ])
  if (!box) return
  const [left, top, w, h] = box
  // a small run in the corner of canvases of its own, the page moved under them
  const small = Math.max(w, h) <= SMALL && width * height > 2 * SMALL * SMALL
  const [x, y] = small ? [0, 0] : [left, top]
  if (small) page = movedPage(page, -left, -top)
  const at = placed(page.placement, shake)
  const r = small ? scratch('run-small') : scratch('run', width, height)
  const reset = (c: Ctx2D) => {
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalAlpha = 1
    c.filter = 'none'
    c.globalCompositeOperation = 'source-over'
    c.clearRect(x, y, w, h)
  }
  reset(r.ctx)
  drawOps(r.ctx, ops, page, scratch, shake, depth, false)
  const b = small ? scratch('blur-small') : scratch('blur', width, height)
  reset(b.ctx)
  b.ctx.globalCompositeOperation = 'lighter'
  b.ctx.globalAlpha = 1 / trail.moves.length
  const back = invert(at)
  for (const move of trail.moves) {
    const m = mul(mul(at, move), back)
    // a slide is copied at whole pixels: no resampling (blur.ts COPY_BUDGET)
    if (slides(m)) b.ctx.setTransform(1, 0, 0, 1, Math.round(m[4]), Math.round(m[5]))
    else b.ctx.setTransform(...m)
    b.ctx.drawImage(r.canvas, x, y, w, h, x, y, w, h)
  }
  b.ctx.setTransform(1, 0, 0, 1, 0, 0)
  b.ctx.globalAlpha = 1
  b.ctx.globalCompositeOperation = 'source-over'
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  if (trail.smear) {
    clipTo(ctx, left, top, w, h)
    ctx.filter = `blur(${num(trail.smear)}px)`
  }
  ctx.drawImage(b.canvas, x, y, w, h, left, top, w, h)
  ctx.restore()
}

const endsOf = ({ moves }: NonNullable<DrawOp['trail']>) => [IDENTITY, moves[0]!, moves.at(-1)!]

/** the page moved by output px, to be drawn on a canvas that shows another part of it */
const movedPage = (page: DrawnPage, x: number, y: number): DrawnPage => ({
  ...page,
  placement: { ...page.placement, x: page.placement.x + x, y: page.placement.y + y },
})

/**
 * The output px box `ops` cover under each of `moves`, with room for what their filters (a
 * shadow, a glow) and those of their groups from `depth` on draw past their pictures and
 * `pad` px more, inside the canvas grown by `past`; null when it lies wholly outside. Ops
 * with pieces, which fly anywhere, take all of it. With `trails`, a motion-blurred run
 * inside covers what its copies do.
 */
function opsBox(
  ops: DrawOp[],
  depth: number,
  moves: Mat[],
  pad: number,
  page: DrawnPage,
  shake: [number, number] | undefined,
  [width, height]: [number, number],
  past = 0,
  trails = false,
): [number, number, number, number] | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  const at = placed(page.placement, shake)
  const rest = { moves, pad }
  let run = 0
  for (const op of ops) {
    if (trails && op.trail) {
      moves = endsOf(op.trail)
      pad = rest.pad + (op.trail.smear ?? 0) * 3
      run = op.trail.count
    } else if (--run <= 0) ({ moves, pad } = rest)
    // letters fly out of the box their text rests in
    const taken = op.sample !== undefined || op.glyphs !== undefined
    const r = (taken ? page.samples?.get(op.layer) : page.meta.layers[op.layer])?.rect
    if (!r || op.pieces?.length) return [-past, -past, width + 2 * past, height + 2 * past]
    const looks = [op, ...(op.groups?.slice(depth) ?? [])]
    const reach = looks.reduce((sum, l) => sum + filterReach(l.filters), 0) * page.placement.scale
    const of = (rect: Picture['rect'], m: Mat) =>
      boxOf(
        rect,
        moves.map((move) => mul(mul(at, move), m)),
        pad + reach,
      )
    const boxes = [of(r, op.matrix)]
    // a clip's frame may fill more of its box than its poster did
    if (op.clipBox)
      boxes.push(of({ x: 0, y: 0, w: op.clipBox.w, h: op.clipBox.h }, op.clipBox.matrix))
    for (const b of boxes) {
      x0 = Math.min(x0, b[0])
      y0 = Math.min(y0, b[1])
      x1 = Math.max(x1, b[2])
      y1 = Math.max(y1, b[3])
    }
  }
  const left = Math.max(-past, Math.floor(x0))
  const top = Math.max(-past, Math.floor(y0))
  const right = Math.min(width + past, Math.ceil(x1))
  const bottom = Math.min(height + past, Math.ceil(y1))
  if (right <= left || bottom <= top) return null
  return [left, top, right - left, bottom - top]
}

/**
 * The ops of one group (nest.ts) drawn on a canvas of their own, and that picture put on
 * `ctx` with the group's filters, clips, masks, opacity and blend, as CSS does
 */
function drawGroup(
  ctx: Ctx2D,
  ops: DrawOp[],
  page: DrawnPage,
  scratch: Scratch,
  shake: [number, number] | undefined,
  depth: number,
  trails: boolean,
) {
  const look = ops[0]!.groups![depth]!
  if (look.alpha <= 0) return
  const { width, height } = ctx.canvas
  // what lies so far outside the canvas is blurred into it; never more than its own size
  const past = Math.min(
    Math.ceil(filterReach(look.filters) * page.placement.scale),
    Math.max(width, height),
  )
  const size: [number, number] = [width, height]
  const box = opsBox(ops, depth + 1, [IDENTITY], 2, page, shake, size, past, trails)
  if (!box) return
  const [x, y, w, h] = box
  const { canvas, ctx: own } = scratch(`group-${depth}`, w, h)
  own.setTransform(1, 0, 0, 1, 0, 0)
  own.clearRect(0, 0, w, h)
  drawOps(own, ops, movedPage(page, -x, -y), scratch, shake, depth + 1, trails)
  // the picture is in output px already
  const op = { ...look, layer: -1, matrix: invert(placed(page.placement, shake)) }
  drawOp(ctx, op, page, scratch, shake, { image: canvas, rect: { x, y, w, h }, part: [w, h] })
}

/** draw ops in order: a motion-blurred run, a group or a layer at a time */
function drawOps(
  ctx: Ctx2D,
  ops: DrawOp[],
  page: DrawnPage,
  scratch: Scratch,
  shake?: [number, number],
  depth = 0,
  trails = true,
) {
  for (let i = 0; i < ops.length;) {
    const op = ops[i]!
    // the ops in its group at this depth
    let n = 0
    while (op.groups?.[depth] && shared(op, ops[i + n]) > depth) n++
    const trail = trails ? op.trail : undefined
    const count = trail && trail.count >= n ? trail.count : n || 1
    const part = ops.slice(i, i + count)
    if (trail && trail.count >= n) drawRun(ctx, part, trail, page, scratch, shake, depth)
    else if (n) drawGroup(ctx, part, page, scratch, shake, depth, trails)
    else drawOp(ctx, op, page, scratch, shake)
    i += count
  }
}

function drawOp(
  ctx: Ctx2D,
  op: DrawOp,
  page: DrawnPage,
  scratch: Scratch,
  shake?: [number, number],
  group?: Picture,
) {
  const at = placed(page.placement, shake)
  // a blend mixes the layer with what is drawn below it (motion/masks-blend.md 10.5)
  const blend = op.blend ? canvasBlend(op.blend) : 'source-over'
  if (op.alpha > 0) {
    if (!op.masks?.length) {
      ctx.save()
      ctx.globalCompositeOperation = blend
      paintLayer(ctx, op, page, at, op.alpha, group)
      ctx.restore()
    } else {
      // masked: the layer on its own canvas, each mask cut out of it, then on the frame
      const layer = scratch('layer', ctx.canvas.width, ctx.canvas.height)
      const mask = scratch('mask', ctx.canvas.width, ctx.canvas.height)
      const { width, height } = layer.ctx.canvas
      layer.ctx.setTransform(1, 0, 0, 1, 0, 0)
      layer.ctx.globalCompositeOperation = 'source-over'
      layer.ctx.clearRect(0, 0, width, height)
      paintLayer(layer.ctx, op, page, at, 1, group)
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
  drawOps(ctx, draw.ops, page, scratch, draw.shake)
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

/** a picture over its rect on a page placed in the frame, at `alpha` */
function drawPicture(ctx: Ctx2D, p: Picture, placement: Placement, alpha: number) {
  if (alpha <= 0) return
  ctx.save()
  ctx.setTransform(...placed(placement))
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.drawImage(p.image, p.rect.x, p.rect.y, p.rect.w, p.rect.h)
  ctx.restore()
}

/** a page laid out by a fly-through plane, from `buffer`, moved and faded as a whole */
function drawPlane(
  ctx: Ctx2D,
  buffer: CanvasImageSource,
  plane: NonNullable<PageDraw['plane']>,
  page: DrawnPage,
) {
  if (plane.opacity <= 0) return
  const at = placed(page.placement)
  ctx.save()
  ctx.globalAlpha = plane.opacity
  ctx.setTransform(...mul(mul(at, plane.matrix), invert(at)))
  ctx.drawImage(buffer, 0, 0)
  ctx.restore()
}

/**
 * The frame on `ctx` (output px): black where no page is, each page of the scene bottom
 * first. `scratch` gives canvases of the same size for transitions and masks. A deck's
 * fly-through (fly-through.ts): the pages' fills, then `flyThrough`, the fly-through's picture, under the pages.
 */
export function drawFrame(
  ctx: Ctx2D,
  scene: PageDraw[],
  pageOf: (planIndex: number) => DrawnPage,
  scratch: Scratch,
  flyThrough?: Picture | null,
): void {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  for (const draw of scene) {
    const page = pageOf(draw.page)
    if (draw.under) {
      for (const f of draw.under.fills) {
        const fill = pageOf(f.page).backdrop
        if (fill) drawPicture(ctx, fill, pageOf(f.page).placement, f.alpha)
      }
      if (flyThrough) drawPicture(ctx, flyThrough, page.placement, 1)
    }
    if (!draw.transition && !draw.plane) {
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
    if (draw.plane) drawPlane(ctx, b.canvas, draw.plane, page)
    else drawTransition(ctx, b.canvas, draw.transition!, draw.origin, page)
    if (draw.over) drawPage(ctx, { ops: draw.over }, page, scratch)
  }
}
