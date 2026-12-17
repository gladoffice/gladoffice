// SPDX-License-Identifier: Apache-2.0
// A plain shape's drawing stroke painted by the video compositor (docs/spec/editors/
// design-animation.md, Video and animated GIF export › Strokes drawn on natively): its fill
// at the fill's opacity, each path stroked with the dash the player cuts it by, on a canvas
// the size and place of the layer's captured picture, which it replaces for the frame.
import type { Ctx2D, Picture } from './draw'
import { mul, type Mat, type VectorShape, type VectorState } from './scene'
import { fadeCuts } from '../../utils/fade-cuts'

/** Path2D objects by path data (made once per export, in the page or the worker) */
const paths = new Map<string, Path2D>()
function path(d: string): Path2D {
  let p = paths.get(d)
  if (!p) {
    if (paths.size > 256) paths.clear()
    p = new Path2D(d)
    paths.set(d, p)
  }
  return p
}

/**
 * `v` on `ctx` in its box's px (the current transform maps them), as far as `state` has
 * it drawn: the fill at the fill part's opacity, then each path stroked with the player's
 * dash (player.ts: `len 2·len`, offset `1.01·len·(1 − draw)`, a range's `(draw − from)·len`
 * from `from·len`; null: whole), then the
 * element's opacity over all of it as CSS applies it to the element. A dashed outline keeps
 * its dashes only where those strokes are, and a fading stroke (utils/stroke-fade.ts) has its
 * slices cut out after it is stroked; under both the fill is drawn last;
 * a glow goes under all of it, as ElementNode's two drop shadows.
 */
export function paintVector(ctx: Ctx2D, v: VectorShape, state: VectorState): void {
  ctx.save()
  // ShapeBody flips its outline in its box
  if (v.flipH || v.flipV)
    ctx.transform(v.flipH ? -1 : 1, 0, 0, v.flipV ? -1 : 1, v.flipH ? v.w : 0, v.flipV ? v.h : 0)
  const fill = state.fill ?? 1
  const paintFill = () => {
    if (!v.fill || fill <= 0) return
    ctx.globalAlpha = Math.min(1, fill)
    ctx.fillStyle = v.fill
    ctx.fill(path(v.d), v.fillRule ?? 'nonzero')
  }
  // a dashed outline's strokes are a mask its dashes are kept in, as ShapeBody's: the fill
  // goes under afterwards
  const under = !!(v.fade || v.dash)
  if (!under) paintFill()
  if (v.stroke && v.width > 0) {
    ctx.globalAlpha = 1
    // opaque, as ShapeBody's white mask is: a see-through colour would count twice
    ctx.strokeStyle = v.dash ? '#000' : v.stroke
    ctx.lineWidth = v.dash ? v.width + 2 : v.width
    ctx.lineCap = v.cap
    ctx.lineJoin = v.join
    // SVG's default, canvas's is 10
    ctx.miterLimit = 4
    v.strokes.forEach((s, i) => {
      const draw = state.draw[i] ?? null
      const from = state.from?.[i] ?? null
      if (draw !== null && (draw <= 0 || (from !== null && draw <= from))) return
      if (draw === null) {
        ctx.setLineDash([])
        ctx.lineDashOffset = 0
      } else if (from !== null) {
        // a draw range (motion/build-foundation.md, Draw range), as the player cuts it
        ctx.setLineDash([s.len * (draw - from), s.len * (3 - draw + from)])
        ctx.lineDashOffset = -s.len * from
      } else {
        ctx.setLineDash([s.len, s.len * 2])
        ctx.lineDashOffset = s.len * 1.01 * (1 - draw)
      }
      ctx.stroke(path(s.d))
    })
    if (v.dash) {
      // only what the strokes cover keeps the dashes (motion/build-foundation.md, Dashed strokes)
      ctx.globalCompositeOperation = 'source-in'
      ctx.strokeStyle = v.stroke
      ctx.lineWidth = v.width
      ctx.setLineDash(v.dash.pattern)
      ctx.lineDashOffset = 0
      ctx.stroke(path(v.dash.d))
      ctx.globalCompositeOperation = 'source-over'
    }
  }
  if (v.fade) {
    // the faded stretch cut out of the stroke, as ShapeBody's mask hides it
    ctx.globalCompositeOperation = 'destination-out'
    ctx.strokeStyle = '#000'
    ctx.lineWidth = v.width + 2
    for (const c of fadeCuts(v.fade.len, v.fade.share)) {
      ctx.globalAlpha = c.cut
      ctx.lineCap = c.last ? v.cap : 'butt'
      ctx.setLineDash([c.end - c.start, v.fade.len * 3])
      ctx.lineDashOffset = -c.start
      ctx.stroke(path(v.fade.d))
    }
  }
  if (under) {
    ctx.globalCompositeOperation = 'destination-over'
    paintFill()
    ctx.globalCompositeOperation = 'source-over'
  }
  ctx.restore()
  if (v.glow && v.glow.size > 0) {
    // ElementNode's drop-shadow(0 0 size/2 color) twice, under what is drawn: each pass
    // draws the canvas far off it so that only its shadow lands on it
    const w = ctx.canvas.width
    // canvas px per box px, for the blur (shadows ignore the transform)
    const m = ctx.getTransform()
    const k = Math.hypot(m.a, m.b) || 1
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'destination-over'
    ctx.shadowColor = v.glow.color
    ctx.shadowBlur = (v.glow.size / 2) * k
    ctx.shadowOffsetX = 2 * w
    ctx.shadowOffsetY = 0
    for (let i = 0; i < 2; i++) ctx.drawImage(ctx.canvas as CanvasImageSource, -2 * w, 0)
    ctx.restore()
  }
  if (v.alpha < 1) {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = `rgba(0,0,0,${Math.max(0, v.alpha)})`
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.restore()
  }
}

/** the canvas each layer's stroke is painted on, by its captured picture */
const canvases = new WeakMap<Picture, { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx2D }>()

/**
 * The layer's picture for this frame: `v` in its box (`box`: box px → page px at rest)
 * painted as `state` has it, at the size and place of the captured picture `rest`
 */
export function vectorPicture(
  v: VectorShape,
  box: Mat,
  rest: Picture,
  state: VectorState,
): Picture | null {
  const { width, height } = rest.image as { width: number; height: number }
  let c = canvases.get(rest)
  if (!c) {
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d') as Ctx2D | null
    if (!ctx) return null
    c = { canvas, ctx }
    canvases.set(rest, c)
  }
  const { ctx } = c
  const { x, y, w, h } = rest.rect
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, width, height)
  // page px → the picture's px, then the box
  const sx = width / Math.max(1e-6, w)
  const sy = height / Math.max(1e-6, h)
  ctx.setTransform(...mul([sx, 0, 0, sy, -x * sx, -y * sy], box))
  paintVector(ctx, v, state)
  return { image: c.canvas, rect: rest.rect }
}
