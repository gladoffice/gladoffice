// SPDX-License-Identifier: Apache-2.0
// One grade and grain for the whole film (docs/spec/motion/film-post.md, 11.3): drawn once
// on each finished frame, before the captions: the grade as one filter (through the `film`
// canvas), the temperature's soft-light wash, the vignette and the grain tile with
// `overlay`, shifted every frame. The numbers are video/film.ts's, which the preview's CSS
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

/** the grain tile on a canvas of its own (made once an export) */
/** the canvas a frame is drawn on before `drawLook` grades it, or null: drawn on the frame */
export const gradedCanvas = (film: Film | undefined, scratch: Scratch) =>
  film && gradeFilter(film) ? scratch('film') : null

export function grainTile(): CanvasImageSource | null {
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(GRAIN_TILE, GRAIN_TILE)
      : Object.assign(document.createElement('canvas'), { width: GRAIN_TILE, height: GRAIN_TILE })
  const g = canvas.getContext('2d') as Ctx2D | null
  if (!g) return null
  const img = g.createImageData(GRAIN_TILE, GRAIN_TILE)
  img.data.set(grainPixels())
  g.putImageData(img, 0, 0)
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
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = w.alpha
    ctx.fillStyle = w.color
    ctx.fillRect(0, 0, width, height)
  }
  const v = vignetteAlpha(film)
  if (v > 0) {
    // CSS `ellipse farthest-corner`: a unit circle stretched to the corners
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.setTransform(
      (width / 2) * Math.SQRT2,
      0,
      0,
      (height / 2) * Math.SQRT2,
      width / 2,
      height / 2,
    )
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    g.addColorStop(VIGNETTE_INNER, 'rgba(0,0,0,0)')
    g.addColorStop(1, `rgba(0,0,0,${v})`)
    ctx.fillStyle = g
    ctx.fillRect(-1, -1, 2, 2)
  }
  if (film.grain > 0 && tile) {
    const pattern = ctx.createPattern(tile, 'repeat')
    if (pattern) {
      const cell = grainCell(Math.min(width, height))
      const [ox, oy] = grainOffset(n)
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = film.grain
      ctx.imageSmoothingEnabled = false
      ctx.setTransform(cell, 0, 0, cell, -ox * cell, -oy * cell)
      ctx.fillStyle = pattern
      ctx.fillRect(ox, oy, width / cell, height / cell)
    }
  }
  ctx.restore()
}

/**
 * What an export of `film` draws (10.2, 10.3): motion blur in MP4 and WebM through
 * WebCodecs (not in an animated image, not while recording in real time); the look in every
 * format, its grain not in an animated image; undefined: nothing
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
  return out.blur || out.look ? out : undefined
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
