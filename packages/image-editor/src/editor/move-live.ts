// SPDX-License-Identifier: Apache-2.0
// The Move tool's live pixels (docs/spec/image-editor.md, Tools › Move › Live pixels): during
// a drag the moved pixels show at the frame every frame. Loaded with the Move tool
// (./move-handles), not with the editor.
import type { PictureDoc } from '../doc'
import { flattenBox, styled, type Layer, type Pixels } from '../pixels'
import {
  boxQuad,
  contentBox,
  liftPixels,
  placePixels,
  transformPixels,
  type Box,
  type Quad,
} from '../transform'
import { fillOf, reachesOut, wholeLayer } from '../outside'
import { draw, recomposite } from './canvas'
import type { EditorState } from './state.svelte'

/**
 * Above these a drag shows only its frame, as before: the moved area or the picture (pixels,
 * for the fast way), and the area a frame touches (for the layer model's way, whose frames are
 * transformed in JavaScript).
 */
export const liveLimits = { moved: 16_000_000, picture: 32_000_000, frame: 2_000_000 }

type Moving = NonNullable<EditorState['moving']>
type Grab = NonNullable<EditorState['grab']>

/** a layer the plain compositor draws as the layer model would: over what is beneath, with its opacity */
const plain = (l: Layer) =>
  !l.kind && !l.mask && (!l.blend || l.blend === 'normal') && !styled(l) && l.parent === undefined
const quadBox = (q: Quad): Box => [
  Math.floor(Math.min(...q.map((c) => c[0]))) - 1,
  Math.floor(Math.min(...q.map((c) => c[1]))) - 1,
  Math.ceil(Math.max(...q.map((c) => c[0]))) + 1,
  Math.ceil(Math.max(...q.map((c) => c[1]))) + 1,
]
const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]
const pad = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by]
const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1])
/** how far a layer's effects reach beyond its pixels (Layer styles) */
function styleReach(layer: Layer): number {
  const s = layer.style
  if (!s) return 0
  return Math.max(
    s.dropShadow ? Math.abs(s.dropShadow.distance) + s.dropShadow.size : 0,
    s.outerGlow?.size ?? 0,
    s.stroke && s.stroke.position !== 'inside' ? s.stroke.size : 0,
  )
}

/** a picture-sized region of the layer back to the original, the lifted pixels taken out again */
function restore(p: Pixels, m: Moving, region: Box) {
  const x0 = Math.max(0, region[0])
  const y0 = Math.max(0, region[1])
  const x1 = Math.min(p.width, region[2])
  const y1 = Math.min(p.height, region[3])
  if (x0 >= x1 || y0 >= y1) return
  for (let y = y0; y < y1; y++)
    p.data.set(
      m.base.subarray((y * p.width + x0) * 4, (y * p.width + x1) * 4),
      (y * p.width + x0) * 4,
    )
  if (m.copy) return
  const [bx0, by0, bx1, by1] = m.box
  for (let y = Math.max(y0, by0); y < Math.min(y1, by1); y++)
    for (let x = Math.max(x0, bx0); x < Math.min(x1, bx1); x++) {
      const q = y * p.width + x
      p.data[q * 4 + 3] = (m.base[q * 4 + 3]! * (255 - (m.mask ? m.mask[q]! : 255))) / 255
    }
}

function canvasOf(
  width: number,
  height: number,
  data: Uint8ClampedArray,
): HTMLCanvasElement | null {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
  return c
}
const free = (c: HTMLCanvasElement | null) => {
  if (c) c.width = c.height = 0
}

/**
 * The live picture of a drag, built at its first move. Three ways:
 * - fast: the moved pixels are lifted out of the layer once; the picture up to the active
 *   layer is composited once into the composite and the layers above once into `above`; every
 *   paint draws the moved pixels mapped to the frame between the two;
 * - layer model (a mask as the target, the active layer or a visible layer above it needing
 *   the layer model, an opacity under 100 %, an animation's view): each frame, at most once,
 *   puts the lifted pixels at the frame and composites only the area the frame touched;
 * - outline: too large (liveLimits) or no canvas to draw on: only the frame moves, as before.
 */
function start(ed: EditorState, grab: Grab, moving: Moving): NonNullable<EditorState['live']> {
  const { doc } = ed
  const i = doc.active
  const layer = doc.layers[i]!
  // the pixels the transform moves: its own layer (or mask), whichever is active now (Busy)
  const p = moving.layer.pixels
  let way: 'fast' | 'model' | 'outline' = 'outline'
  let sprite: HTMLCanvasElement | null = null
  let above: HTMLCanvasElement | null = null
  let aboveBox: Box = [0, 0, 0, 0]
  let lifted: Pixels | null = null
  // the area the layer differs from its rest in (the lifted box, and where the frame put them)
  let placed: Box = union(moving.box, quadBox(grab.quad))
  let queued = 0
  const reach = styleReach(layer)
  const live: NonNullable<EditorState['live']> = {
    grab,
    edit: moving.edit,
    drop() {
      if (queued) cancelAnimationFrame(queued)
      queued = 0
      free(sprite)
      free(above)
      sprite = above = null
      if (ed.live === live) ed.live = null
    },
    rebuild() {
      if (way !== 'fast') return false
      if (ed.moving?.edit !== moving.edit || ed.grab !== grab) {
        live.drop()
        return false
      }
      composite()
      draw(ed)
      return true
    },
    frame() {
      if (way !== 'model') return draw(ed)
      if (queued) return
      queued = requestAnimationFrame(() => {
        queued = 0
        const m = ed.moving
        if (ed.live !== live || ed.grab !== grab || !m || !lifted) return
        const now = quadBox(m.quad)
        // too large a frame for JavaScript: the pixels wait at their last place for the release
        if (area(now) > liveLimits.frame) return draw(ed)
        restore(p, m, placed)
        placePixels(p, lifted, m.quad, undefined, now, ed.pixel.snap)
        const dirty = pad(union(placed, now), reach)
        placed = now
        recomposite(ed, dirty)
      })
    },
    paint(ctx, x, y, zoom) {
      if (way !== 'fast' || !ed.moving) return
      drawMoved(
        ctx,
        sprite,
        above,
        aboveBox,
        ed.moving.quad,
        x,
        y,
        zoom,
        doc.width,
        doc.height,
        ed.pixel.snap,
      )
    },
  }
  const bw = moving.box[2] - moving.box[0]
  const bh = moving.box[3] - moving.box[1]
  if (bw * bh > liveLimits.moved || doc.width * doc.height > liveLimits.picture) return live
  // another layer active meanwhile: only the frame moves
  if (moving.layer !== doc.layer) return live
  const visibleAbove = doc.layers.slice(i + 1).filter((l) => l.visible)
  const fast =
    doc.layer === layer &&
    !doc.view &&
    plain(layer) &&
    layer.opacity >= 1 &&
    layer.pixels.width === doc.width &&
    visibleAbove.every(plain)
  // a model frame touching more than its limit would only lag: the frame alone
  if (!fast && area(union(moving.box, quadBox(moving.quad))) > liveLimits.frame) return live
  // a playing animation stops, as at any edit
  ed.anim?.edited()
  // the layer as it is under the moved pixels: back to the original where a frame put them, then lifted out
  restore(p, { ...moving, copy: true }, placed)
  // a box past the canvas (a layer with pixels outside it): the moved pixels come from the
  // whole layer, and only the canvas part is lifted out of the layer (Pixels outside the canvas)
  const [bx0, by0, bx1, by1] = moving.box
  const past = bx0 < 0 || by0 < 0 || bx1 > p.width || by1 > p.height
  const fill = fillOf(doc, moving.layer)
  const inside: Box = [
    Math.max(0, bx0),
    Math.max(0, by0),
    Math.min(p.width, bx1),
    Math.min(p.height, by1),
  ]
  if (past) {
    const base = { pixels: { ...p, data: moving.base }, outside: moving.layer.outside }
    lifted = wholeLayer(base, fill, moving.box).pixels
    if (inside[2] > inside[0] && inside[3] > inside[1])
      liftPixels(p, moving.mask, inside, moving.copy)
  } else lifted = liftPixels(p, moving.mask, moving.box, moving.copy).lifted
  function composite() {
    // the picture up to the active layer, whose pixels are the rest now
    const view = Object.assign(Object.create(doc) as PictureDoc, {
      layers: doc.layers.slice(0, i + 1),
    })
    const under = view.flattenBox([0, 0, doc.width, doc.height])
    ed.compositeCtx.putImageData(
      new ImageData(under.data as Uint8ClampedArray<ArrayBuffer>, doc.width, doc.height),
      0,
      0,
    )
    free(above)
    above = null
    if (!visibleAbove.length) return false
    const top = flattenBox(visibleAbove, doc.width, [0, 0, doc.width, doc.height])
    const box = contentBox(top)
    if (!box) return false
    const [x0, y0, x1, y1] = (aboveBox = box)
    const crop = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4)
    for (let y = y0; y < y1; y++)
      crop.set(
        top.data.subarray((y * doc.width + x0) * 4, (y * doc.width + x1) * 4),
        (y - y0) * (x1 - x0) * 4,
      )
    above = canvasOf(x1 - x0, y1 - y0, crop)
    return true
  }
  if (!fast) {
    way = 'model'
    return live
  }
  way = 'fast'
  const shown = layer.visible && bw > 0 && bh > 0
  if (shown) sprite = canvasOf(bw, bh, lifted.data)
  const wanted = composite()
  // no canvas to draw on (a browser's canvas memory used up): the frame alone, the layer as it was
  if ((shown && !sprite) || (wanted && !above)) {
    way = 'outline'
    free(sprite)
    free(above)
    sprite = above = null
    p.data.set(moving.base)
    const q = grab.quad
    // a layer reaching past the canvas stays where it was until the release: moving it would
    // take a buffer the size of the whole layer just when memory is short
    const moved = q.some(
      ([x, y], k) => x !== boxQuad(moving.box)[k]![0] || y !== boxQuad(moving.box)[k]![1],
    )
    if (moved && !reachesOut(moving.layer, q))
      transformPixels(p, moving.mask, moving.box, q, moving.copy, ed.pixel.snap)
    recomposite(ed)
  }
  return live
}

/**
 * a drag of the Move tool moved (a Move, the free transform's frame or a handle): the moved
 * pixels show at the frame (Move › Live pixels)
 */
export function showMove(ed: EditorState) {
  const { moving, grab } = ed
  if (!moving || !grab) return draw(ed)
  let live = ed.live
  if (!live || live.grab !== grab || live.edit !== moving.edit) {
    live?.drop()
    live = ed.live = start(ed, grab, moving)
  }
  live.frame()
}

/**
 * the moved pixels mapped from their box to `quad` (picture points, the picture at (x, y) at
 * `zoom`), then the layers above; a quad that is not a parallelogram (Ctrl/⌘ on a corner)
 * shows as two triangles, each mapped on its own, until the release resamples it exactly
 */
function drawMoved(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement | null,
  above: HTMLCanvasElement | null,
  aboveBox: Box,
  quad: Quad,
  x: number,
  y: number,
  zoom: number,
  width: number,
  height: number,
  /** Snap to pixels: the sprite sampled nearest, as the release samples it */
  nearest: boolean,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(zoom, zoom)
  // nothing outside the picture
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()
  if (sprite) {
    const bw = sprite.width
    const bh = sprite.height
    const [q0, q1, q2, q3] = quad
    const flat =
      Math.abs(q0[0] + q2[0] - q1[0] - q3[0]) + Math.abs(q0[1] + q2[1] - q1[1] - q3[1]) < 1e-6
    // a corner, its two neighbours along the box's width and height, and the corner's sign
    const pieces: [Quad[number], Quad[number], Quad[number], number][] = flat
      ? [[q0, q1, q3, 1]]
      : [
          [q0, q1, q3, 1],
          [q2, q3, q1, -1],
        ]
    for (const [o, u, v, k] of pieces) {
      ctx.save()
      if (nearest) ctx.imageSmoothingEnabled = false
      if (!flat) {
        ctx.beginPath()
        ctx.moveTo(o[0], o[1])
        ctx.lineTo(u[0], u[1])
        ctx.lineTo(v[0], v[1])
        ctx.closePath()
        ctx.clip()
      }
      const a = (k * (u[0] - o[0])) / bw
      const b = (k * (u[1] - o[1])) / bw
      const c = (k * (v[0] - o[0])) / bh
      const d = (k * (v[1] - o[1])) / bh
      // the far corner (bw, bh) maps to o when k is -1
      ctx.transform(
        a,
        b,
        c,
        d,
        k > 0 ? o[0] : o[0] - a * bw - c * bh,
        k > 0 ? o[1] : o[1] - b * bw - d * bh,
      )
      ctx.drawImage(sprite, 0, 0)
      ctx.restore()
    }
  }
  if (above)
    ctx.drawImage(
      above,
      aboveBox[0],
      aboveBox[1],
      aboveBox[2] - aboveBox[0],
      aboveBox[3] - aboveBox[1],
    )
  ctx.restore()
}
