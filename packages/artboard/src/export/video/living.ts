// SPDX-License-Identifier: Apache-2.0
// A living picture in a video export (docs/spec/living-photo.md, 5): a layer that draws its
// own frames, like a 3D clip (video.md, 12). Its frames come from the Living Photo runtime
// (`frame(plan, w, h, t)`, loaded only when a page has one) at the output size of the
// picture's box, on the step's clock, and are drawn as the picture shows in its box: its
// corners or mask shape, its border, its filters and its flips. The frame loop places that
// picture with the layer's moves (draw.ts, a clip in its box).
import type { LivingPlan } from '@gladoffice/living-photo'
import type { ImageElement } from '../../types'
import { loadLivingRuntime } from '../../animation/living-runtime'
import { imageFilterCss } from '../../utils/image-filters'
import { maskOutline } from '../../utils/mask'

/** how the picture's box shows its photo, in the box's own px */
interface LivingLook {
  w: number
  h: number
  radius: number | 'circle'
  outline?: { d: string; fillRule?: 'evenodd' }
  border?: { width: number; color: string }
  filters?: ImageElement['filters']
  flipH?: true
  flipV?: true
}

/** what the frame loop opens a living picture with: its plan, its frames' size and its look */
export interface LivingClip {
  plan: LivingPlan
  /** output px, at most 2048 on the long side (the runtime's cap) */
  width: number
  height: number
  look: LivingLook
}

type Frame = CanvasImageSource & { width: number; height: number }

/** a living picture's frames by the seconds on its clock; null when it cannot draw them */
interface LivingReader {
  frame(seconds: number): Promise<Frame | null>
  close(): void
}

/** the picture's box at `scale` output px per page px, with its plan and its look */
export function livingClip(el: ImageElement, plan: LivingPlan, scale: number): LivingClip {
  const w = Math.max(1, el.width * scale)
  const h = Math.max(1, el.height * scale)
  const down = Math.min(1, 2048 / Math.max(w, h))
  const outline = maskOutline(el)
  const border = el.borderWidth && el.borderColor && !outline ? el.borderWidth : 0
  const look: LivingLook = { w: el.width, h: el.height, radius: el.radius }
  if (outline) look.outline = outline
  if (border) look.border = { width: border, color: el.borderColor! }
  if (imageFilterCss(el.filters)) look.filters = el.filters
  if (el.flipH) look.flipH = true
  if (el.flipV) look.flipV = true
  return { plan, width: Math.round(w * down), height: Math.round(h * down), look }
}

/**
 * ms into the loop at `seconds` on the clip's clock: the phase wraps at the period, so the
 * frame at t and at t + period are one; a bounded loop holds its end (its still) after its
 * periods.
 */
export function livingClock(plan: Pick<LivingPlan, 'd' | 'r'>, seconds: number): number {
  const ms = Math.max(0, seconds * 1000)
  if (plan.r) {
    const end = plan.r * plan.d
    if (ms >= end) return end
  }
  return ms % plan.d
}

/** the box's outline: its mask shape, its rounded corners, its ellipse, or its rectangle */
function outlinePath(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number | 'circle',
) {
  ctx.beginPath()
  if (radius === 'circle') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (radius > 0) ctx.roundRect(x, y, w, h, radius)
  else ctx.rect(x, y, w, h)
}

/** the frame as the picture shows it in its box, on `canvas` (cleared first) */
function paint(canvas: OffscreenCanvas | HTMLCanvasElement, frame: Frame, clip: LivingClip) {
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null
  if (!ctx) return
  const { look } = clip
  const k = clip.width / look.w
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, clip.width, clip.height)
  ctx.save()
  ctx.scale(k, clip.height / look.h)
  // ImageBody: the mask shape or the corners clip the box; a border lies inside it
  if (look.outline) ctx.clip(new Path2D(look.outline.d), look.outline.fillRule ?? 'nonzero')
  else {
    outlinePath(ctx, 0, 0, look.w, look.h, look.radius)
    ctx.clip()
  }
  const b = look.border?.width ?? 0
  if (look.border) {
    ctx.fillStyle = look.border.color
    ctx.fillRect(0, 0, look.w, look.h)
    const r = look.radius === 'circle' ? look.radius : Math.max(0, look.radius - b)
    outlinePath(ctx, b, b, look.w - 2 * b, look.h - 2 * b, r)
    ctx.clip()
  }
  // the picture's adjustments, a blur in output px as the page's is in screen px
  if (look.filters) ctx.filter = imageFilterCss({ ...look.filters, blur: look.filters.blur * k })
  // the runtime draws the box's part of the photo mirrored with the flips (livingCrop); the
  // box flips it back, as the photo
  const w = look.w - 2 * b
  const h = look.h - 2 * b
  ctx.translate(b + w / 2, b + h / 2)
  if (look.flipH || look.flipV) ctx.scale(look.flipH ? -1 : 1, look.flipV ? -1 : 1)
  ctx.drawImage(frame, -w / 2, -h / 2, w, h)
  ctx.restore()
}

/** a canvas of the frame's size, in the worker or on the page */
function canvasOf(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  return Object.assign(document.createElement('canvas'), { width, height })
}

/**
 * A living picture's frames from the runtime, where this code runs (the worker or the
 * page); null without WebGL here (the page tries, then the still shows: run.ts). Each frame
 * is drawn on one canvas, which the frame loop draws before it asks for the next.
 */
export async function livingReader(clip: LivingClip): Promise<LivingReader | null> {
  try {
    const runtime = await loadLivingRuntime()
    if (!runtime || !(await runtime.prepare(clip.plan))) return null
    const canvas = canvasOf(clip.width, clip.height)
    return {
      async frame(seconds) {
        const t = livingClock(clip.plan, seconds)
        const bitmap = await runtime.frame(clip.plan, clip.width, clip.height, t)
        if (!bitmap) return null
        paint(canvas, bitmap, clip)
        bitmap.close()
        return canvas
      },
      close() {},
    }
  } catch {
    return null
  }
}
