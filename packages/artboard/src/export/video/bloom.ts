// SPDX-License-Identifier: Apache-2.0
// A film's bloom in the video export (docs/spec/motion/film-post.md, 11.8): once a frame, on
// the canvas the frame was drawn on, before the grade, all in canvas operations (nothing read
// back): the frame made a quarter of its size in two halvings (each pixel the average of 4 × 4);
// the bright pass there (`darken` with the threshold's grey aside, then `difference`:
// max(0, c − threshold)); the near level blurred through `brightness(1 / (1 − threshold))`
// at the gain; the far level that made a twelfth of the frame and blurred on to its wider σ
// (σ's add as squares); the far level added to the near one, and the sum drawn over the frame
// with `lighter`, made full size by the canvas (smoothed). Loaded with import() only for a
// film with bloom.
import type { Ctx2D } from './draw'
import { canvasOf } from './look'
import { FAR_SCALE, NEAR_SCALE, bloomGain, bloomSigmas } from '../../video/bloom'
import type { Bloom } from '../../video/film'

type Level = { canvas: CanvasImageSource & { width: number; height: number }; g: Ctx2D }
type Levels = Record<'half' | 'small' | 'bright' | 'near' | 'far' | 'farBlur', Level>

const num = (v: number) => Math.round(v * 1e4) / 1e4

/**
 * The bloom pass of an export: `(ctx, bloom, ms)` adds the glow of the frame on `ctx` at the
 * bloom's gain `ms` into the film. Its small canvases are made once, for the frame's size.
 */
export function bloomPass(make: (w: number, h: number) => Level | null = defaultLevel) {
  let kept: { key: string; levels: Levels } | null = null
  const levelsFor = (width: number, height: number): Levels | null => {
    const key = `${width}x${height}`
    if (kept?.key === key) return kept.levels
    const size = (d: number): [number, number] => [
      Math.max(1, Math.round(width / d)),
      Math.max(1, Math.round(height / d)),
    ]
    const divisors = { half: 2, small: NEAR_SCALE, bright: NEAR_SCALE, near: NEAR_SCALE }
    const out: Partial<Levels> = {}
    for (const [name, d] of Object.entries({ ...divisors, far: FAR_SCALE, farBlur: FAR_SCALE })) {
      const level = make(...size(d))
      if (!level) return null
      out[name as keyof Levels] = level
    }
    kept = { key, levels: out as Levels }
    return kept.levels
  }
  return (ctx: Ctx2D, bloom: Bloom, ms: number): void => {
    const gain = bloomGain(bloom, ms)
    if (!(gain > 0)) return
    const { width, height } = ctx.canvas
    const levels = levelsFor(width, height)
    if (!levels) return
    const { half, small, bright, near, far, farBlur } = levels
    const [nearSigma, farSigma] = bloomSigmas(bloom, height)
    const lift = `brightness(${num(1 / (1 - bloom.threshold))})`
    const grey = Math.round(bloom.threshold * 255)
    const once = Math.min(1, gain)
    // the frame a quarter of its size: halved twice, smoothed (a 2 × 2 average each time)
    draw(half, ctx.canvas as CanvasImageSource)
    draw(small, half.canvas)
    // the bright pass: min(c, threshold) aside, taken from the picture
    draw(bright, small.canvas)
    bright.g.globalCompositeOperation = 'darken'
    bright.g.fillStyle = `rgb(${grey},${grey},${grey})`
    bright.g.fillRect(0, 0, bright.canvas.width, bright.canvas.height)
    small.g.globalCompositeOperation = 'difference'
    small.g.drawImage(bright.canvas, 0, 0)
    // the near level lifted back to 0–1, blurred, at the gain; the far level made from it and
    // blurred on to its own σ; the far one added to the near one
    draw(near, small.canvas, `${lift} blur(${num(nearSigma / NEAR_SCALE)}px)`, once)
    draw(far, near.canvas)
    const more = Math.sqrt(Math.max(0, farSigma * farSigma - nearSigma * nearSigma))
    draw(farBlur, far.canvas, `blur(${num(more / FAR_SCALE)}px)`)
    near.g.globalCompositeOperation = 'lighter'
    near.g.drawImage(farBlur.canvas, 0, 0, near.canvas.width, near.canvas.height)
    // over the frame (a gain above 1: the glow added again for the rest)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.filter = 'none'
    ctx.globalCompositeOperation = 'lighter'
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'low'
    ctx.globalAlpha = 1
    ctx.drawImage(near.canvas, 0, 0, width, height)
    if (gain > 1) {
      ctx.globalAlpha = gain - 1
      ctx.drawImage(near.canvas, 0, 0, width, height)
    }
    ctx.restore()
  }
}

/** `src` drawn over the whole of `level` in place of what was there, through `filter`, at `alpha` */
function draw(level: Level, src: CanvasImageSource, filter = 'none', alpha = 1) {
  const g = level.g
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalAlpha = alpha
  g.globalCompositeOperation = 'copy'
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'low'
  g.filter = filter
  g.drawImage(src, 0, 0, level.canvas.width, level.canvas.height)
  g.filter = 'none'
  g.globalAlpha = 1
}

function defaultLevel(w: number, h: number): Level | null {
  const { canvas, g } = canvasOf(w, h)
  return g ? { canvas: canvas as Level['canvas'], g } : null
}
