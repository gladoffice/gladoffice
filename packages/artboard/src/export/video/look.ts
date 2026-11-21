// SPDX-License-Identifier: Apache-2.0
// One grade and grain for the whole film (docs/spec/motion/film-post.md, 11.3): drawn once
// on each finished frame, before the captions: the frame through the grade in one copy
// (drawn aside on the `film` canvas), the temperature multiplied over it, the vignette drawn
// once an export and laid over, and the grain tile with `overlay`, shifted every frame. The numbers are video/film.ts's, which the preview's CSS
// shares.
import type { Ctx2D, Scratch } from './draw'
import type { VideoJob } from './run'
import {
  GRAIN_TILE,
  VIGNETTE_INNER,
  grainCell,
  grainOffset,
  grainPixels,
  gradeFilter,
  hasLook,
  vignetteAlpha,
  wash,
  type Film,
} from '../../video/film'

/** the canvas a frame is drawn on before `drawLook` grades it, or null: drawn on the frame */
export const gradedCanvas = (film: Film | undefined, scratch: Scratch) =>
  film && gradeFilter(film) ? scratch('film') : null

/** a canvas of `w` × `h` with its 2D context, on the page or in a worker */
export function canvasOf(w: number, h: number) {
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(w, h)
      : typeof document !== 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: w, height: h })
        : null
  return { canvas: canvas!, g: (canvas?.getContext('2d') ?? null) as Ctx2D | null }
}

/**
 * The grain tile on a canvas of its own, each noise value a `cell` × `cell` square (made once
 * an export): drawn at whole-pixel offsets it needs no resampling, a tenth of the work of a
 * scaled pattern where the browser draws without a GPU
 */
export function grainTile(cell = 1): CanvasImageSource | null {
  const one = canvasOf(GRAIN_TILE, GRAIN_TILE)
  if (!one.g) return null
  const img = one.g.createImageData(GRAIN_TILE, GRAIN_TILE)
  img.data.set(grainPixels())
  one.g.putImageData(img, 0, 0)
  if (cell === 1) return one.canvas
  const big = canvasOf(GRAIN_TILE * cell, GRAIN_TILE * cell)
  if (!big.g) return null
  big.g.imageSmoothingEnabled = false
  big.g.drawImage(one.canvas, 0, 0, GRAIN_TILE * cell, GRAIN_TILE * cell)
  return big.canvas
}

/** the vignette over a frame of `w` × `h`, drawn once and kept (an export has one size) */
let vignetteKept: { key: string; canvas: CanvasImageSource } | null = null
function vignetteOf(w: number, h: number, dark: number): CanvasImageSource | null {
  const key = `${w}x${h}:${dark}`
  if (vignetteKept?.key === key) return vignetteKept.canvas
  const { canvas, g } = canvasOf(w, h)
  if (!g) return null
  // CSS `ellipse farthest-corner`: a unit circle stretched to the corners
  g.setTransform((w / 2) * Math.SQRT2, 0, 0, (h / 2) * Math.SQRT2, w / 2, h / 2)
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1)
  grad.addColorStop(VIGNETTE_INNER, 'rgba(0,0,0,0)')
  grad.addColorStop(1, `rgba(0,0,0,${dark})`)
  g.fillStyle = grad
  g.fillRect(-1, -1, 2, 2)
  vignetteKept = { key, canvas }
  return canvas
}

/**
 * The look of `film` on the frame on `ctx` (output px), frame `n`; `tile` the grain tile
 * (null: no grain, as GIF and the animated images draw it). With a grade, the frame was
 * drawn on `graded` (`gradedCanvas`) and comes onto `ctx` through the grade in one copy.
 */
export function drawLook(
  ctx: Ctx2D,
  film: Film,
  n: number,
  tile: CanvasImageSource | null,
  graded?: CanvasImageSource,
): void {
  const { width, height } = ctx.canvas
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  const grade = gradeFilter(film)
  if (grade && graded) {
    ctx.globalCompositeOperation = 'copy'
    ctx.filter = grade
    ctx.drawImage(graded, 0, 0)
    ctx.filter = 'none'
  }
  const w = wash(film)
  if (w) {
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = w
    ctx.fillRect(0, 0, width, height)
  }
  const v = vignetteAlpha(film)
  const vignette = v > 0 ? vignetteOf(width, height, v) : null
  if (vignette) {
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(vignette, 0, 0)
  }
  if (film.grain > 0 && tile) {
    // the tile made at the grain's cell (grainTile), at whole-pixel offsets
    const pattern = ctx.createPattern(tile, 'repeat')
    if (pattern) {
      const cell = grainCell(Math.min(width, height))
      const [ox, oy] = grainOffset(n)
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = film.grain
      ctx.setTransform(1, 0, 0, 1, -ox * cell, -oy * cell)
      ctx.fillStyle = pattern
      ctx.fillRect(ox * cell, oy * cell, width, height)
    }
  }
  ctx.restore()
}

/**
 * What an export of `film` draws (10.2, 10.3, 11.8): motion blur in MP4 and WebM through
 * WebCodecs (not in an animated image, not while recording in real time); the look and the
 * bloom in every format, the grain not in an animated image; undefined: nothing
 */
export function filmJob(
  film: Film,
  fps: number,
  how: { animatedImage: boolean; realtime: boolean },
): VideoJob['film'] {
  const out: NonNullable<VideoJob['film']> = {}
  if (film.motionBlur && !how.animatedImage && !how.realtime)
    out.blur = { open: ((film.shutter / 360) * 1000) / fps, samples: film.samples }
  if (hasLook(film)) {
    out.look = film
    out.grain = !how.animatedImage
  }
  // the bloom in every format: it is part of the picture (11.8)
  if (film.bloom) out.bloom = film.bloom
  return out.blur || out.look || out.bloom ? out : undefined
}

let tileUrl: string | undefined
/** the grain tile as a PNG data URL for the preview's CSS (made once; undefined: no canvas) */
export function grainTileUrl(): string | undefined {
  if (tileUrl) return tileUrl
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = GRAIN_TILE
  const g = canvas.getContext('2d')
  if (!g) return undefined
  const img = g.createImageData(GRAIN_TILE, GRAIN_TILE)
  img.data.set(grainPixels())
  g.putImageData(img, 0, 0)
  return (tileUrl = canvas.toDataURL('image/png'))
}
