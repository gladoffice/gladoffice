// SPDX-License-Identifier: Apache-2.0
// The background layers drawn on a 2D canvas (docs/spec/slides-stage.md, 12.3): the space
// engine's PNG stills, through the same pieces and matrices as the live layer. DOM (pictures
// decode through `Image`); without a document it draws the colours only.
import type { Mat, PlacedLayer } from './place'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const pictures = new Map<string, Promise<HTMLImageElement | null>>()
function picture(url: string): Promise<HTMLImageElement | null> {
  let p = pictures.get(url)
  if (!p) {
    p =
      typeof Image === 'undefined'
        ? Promise.resolve(null)
        : new Promise((resolve) => {
            const img = new Image()
            img.onload = () => resolve(img)
            img.onerror = () => resolve(null)
            img.src = url
          })
    pictures.set(url, p)
    // a session's pictures, not every picture ever drawn
    if (pictures.size > 64) pictures.delete(pictures.keys().next().value!)
  }
  return p
}

/**
 * A still with standing layers round a picture (a 3D object's poster): the back layers, the
 * picture, the front ones, PNG, over the colour `under` when given; the picture alone without a
 * document
 */
export async function withStandingLayers(
  placed: readonly PlacedLayer[],
  src: string,
  frame: { width: number; height: number },
  under?: string,
): Promise<string> {
  if (!placed.length || typeof document === 'undefined') return src
  const canvas = Object.assign(document.createElement('canvas'), frame)
  const ctx = canvas.getContext('2d')
  if (!ctx) return src
  // a colour under everything (a Fixed camera's backdrop, 13.4)
  if (under) {
    ctx.fillStyle = under
    ctx.fillRect(0, 0, frame.width, frame.height)
  }
  const mats = placed.map((): Mat => [1, 0, 0, 1, 0, 0])
  const back = placed.filter((p) => !p.front)
  const front = placed.filter((p) => p.front)
  await drawLayers(ctx, back, mats, 1, frame.height)
  const img = src ? await picture(src) : null
  if (img) ctx.drawImage(img, 0, 0, frame.width, frame.height)
  await drawLayers(ctx, front, mats, 1, frame.height)
  return canvas.toDataURL('image/png')
}

/**
 * Draw `placed` (each with its matrix in `mats`) on `ctx`, whose px are `k` times the
 * layers' frame px
 */
export async function drawLayers(
  ctx: Ctx,
  placed: readonly PlacedLayer[],
  mats: readonly Mat[],
  k: number,
  height: number,
): Promise<void> {
  const images = await Promise.all(
    placed.map((p) => Promise.all(p.pieces.map((q) => picture(q.url)))),
  )
  placed.forEach((p, i) => {
    const m = mats[i]!
    ctx.save()
    ctx.setTransform(m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k)
    if (p.layer.opacity !== undefined) ctx.globalAlpha = p.layer.opacity
    if (p.fill) {
      const { colors, box } = p.fill
      const g = ctx.createLinearGradient(0, 0, 0, height)
      colors.forEach((c, j) => g.addColorStop(colors.length > 1 ? j / (colors.length - 1) : 0, c))
      ctx.fillStyle = g
      ctx.fillRect(box.x, box.y, box.w, box.h)
    }
    p.pieces.forEach((q, j) => {
      const img = images[i]![j]
      if (!img) return
      ctx.save()
      ctx.imageSmoothingEnabled = !q.pixel
      if (q.flip) {
        ctx.translate(2 * q.x + q.w, 0)
        ctx.scale(-1, 1)
      }
      if (q.opacity !== undefined) ctx.globalAlpha = q.opacity
      ctx.drawImage(img, q.x, q.y, q.w, q.h)
      ctx.restore()
    })
    ctx.restore()
  })
}
