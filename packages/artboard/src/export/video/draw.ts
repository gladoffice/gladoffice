// SPDX-License-Identifier: Apache-2.0
// Paints a video frame (scene.ts) on a 2D canvas: each layer's picture with its draw op's
// opacity, transform and clips; a page in a transition through a second canvas so the
// transition moves and fades the page as one (docs/spec/editors.md, Video and animated
// GIF export). Works on a page's canvas and on an OffscreenCanvas in a worker.
import type { MotionFrame } from '../../animation/frame'
import {
  IDENTITY,
  clipOf,
  invert,
  motionMatrix,
  mul,
  type ClipShape,
  type DrawOp,
  type Mat,
  type PageDraw,
  type PageMeta,
} from './scene'

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** a picture and where it goes on its page (page px) */
export interface Picture {
  image: CanvasImageSource
  rect: { x: number; y: number; w: number; h: number }
}

/** a layer's pictures: its own, and a count up's for each text it shows */
export interface LayerPictures {
  picture: Picture | null
  texts?: Map<string, Picture>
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
}

const placed = (p: Placement): Mat => [p.scale, 0, 0, p.scale, p.x, p.y]

function clipPath(ctx: Ctx2D, shape: ClipShape) {
  ctx.beginPath()
  if ('rect' in shape) ctx.rect(...shape.rect)
  else ctx.arc(shape.circle[0], shape.circle[1], Math.max(0, shape.circle[2]), 0, Math.PI * 2)
  ctx.clip()
}

function drawOp(ctx: Ctx2D, op: DrawOp, page: DrawnPage) {
  const at = placed(page.placement)
  const layer = page.layers[op.layer]
  const meta = page.meta.layers[op.layer]
  ctx.save()
  ctx.globalAlpha *= Math.min(1, Math.max(0, op.alpha))
  for (const c of op.clips) {
    ctx.setTransform(...mul(at, c.matrix))
    clipPath(ctx, c.shape)
  }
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
    const picture = (op.text !== undefined && layer?.texts?.get(op.text)) || layer?.picture
    if (picture) {
      ctx.setTransform(...mul(at, op.matrix))
      const { x, y, w, h } = picture.rect
      ctx.drawImage(picture.image, x, y, w, h)
    }
  }
  ctx.restore()
}

/** a page's layers as its draw ops say */
export function drawPage(ctx: Ctx2D, ops: DrawOp[], page: DrawnPage): void {
  for (const op of ops) drawOp(ctx, op, page)
}

/** the incoming page of a transition, from `buffer`, moved, clipped and faded as a whole */
function drawTransition(
  ctx: Ctx2D,
  buffer: CanvasImageSource,
  frame: MotionFrame,
  page: DrawnPage,
) {
  const { width: w, height: h } = page.meta
  const box = { parent: IDENTITY, cx: w / 2, cy: h / 2, w, h, box: IDENTITY }
  const at = placed(page.placement)
  const move = mul(at, motionMatrix(frame, box))
  ctx.save()
  ctx.globalAlpha = Math.min(1, Math.max(0, frame.opacity ?? 1))
  const shape = clipOf(frame, w, h)
  if (shape) {
    ctx.setTransform(...move)
    clipPath(ctx, shape)
  }
  // the buffer is in output px: back to page px, moved, and out again
  ctx.setTransform(...mul(move, invert(at)))
  ctx.drawImage(buffer, 0, 0)
  ctx.restore()
}

/**
 * The frame on `ctx` (output px, `width` × `height`): black where no page is, each page of
 * the scene bottom first. `buffer` is a second canvas of the same size for transitions.
 */
export function drawFrame(
  ctx: Ctx2D,
  scene: PageDraw[],
  pageOf: (planIndex: number) => DrawnPage,
  buffer: () => { canvas: CanvasImageSource; ctx: Ctx2D },
): void {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  for (const draw of scene) {
    const page = pageOf(draw.page)
    if (!draw.transition) {
      drawPage(ctx, draw.ops, page)
      continue
    }
    const b = buffer()
    b.ctx.setTransform(1, 0, 0, 1, 0, 0)
    b.ctx.globalAlpha = 1
    b.ctx.clearRect(0, 0, width, height)
    drawPage(b.ctx, draw.ops, page)
    drawTransition(ctx, b.canvas, draw.transition, page)
  }
}
