// SPDX-License-Identifier: Apache-2.0
// The image editor's canvas (docs/spec/image-editor.md, Code layout): the flattened picture,
// the marching ants and what is drawn over the picture.
import { styled } from '../pixels'
import { bounds, outlinePaths } from '../selection'
import { edgeHandles, type Box, type Point } from '../transform'
import { smooth } from '../view'
import type { Source } from './large-view'
import type { EditorState } from './state.svelte'

/**
 * the most pixels a picture has on one canvas of its own size; a larger one is drawn by
 * ./large-view (Beyond 8 bits and 50 megapixels › The composite of the view)
 * `sliced`: a change of more pixels than this is drawn there over several frames
 */
export const canvasLimit = { whole: 4096 * 4096, sliced: 4096 * 2048 }
/** from how many pixels of layers in all the idle ones rest (./rest-layers): 256 MB */
export const restFrom = { pixels: 64_000_000 }
let largeCode: typeof import('./large-view') | undefined

/** the picture inside `box`, from `source`, onto what `paint` draws; `later`: in slices, if it is large */
export function putPicture(ed: EditorState, box: Box, source: Source, later = false) {
  const { width, height } = ed.doc
  const { composite } = ed
  if (width * height > canvasLimit.whole && !ed.noLarge) {
    if (largeCode) {
      if (ed.large?.width === width && ed.large.height === height)
        return ed.large.put(box, source, later)
      composite.width = composite.height = 0
      ed.large = largeCode.largeView(width, height, () => emptied(ed))
      return ed.large.put([0, 0, width, height], source)
    }
    if (ed.large === undefined) {
      ed.large = null
      void import('./large-view')
        .then(
          (m) => void (largeCode = m),
          // without its code (offline) the picture is drawn as a smaller one
          () => void (ed.noLarge = true),
        )
        .then(() => recomposite(ed))
    }
    return
  }
  ed.large = undefined
  if (composite.width !== width || composite.height !== height) {
    composite.width = width
    composite.height = height
  }
  const part = source(box)
  ed.compositeCtx.putImageData(
    new ImageData(part.data as Uint8ClampedArray<ArrayBuffer>, part.width, part.height),
    box[0],
    box[1],
  )
}

/** the Move tool's handles and hover outline (./move-handles), loaded with the Move tool */
export const mover: { code?: (typeof import('./move-handles'))['api'] } = {}
export const moveCode = () =>
  import('./move-handles').then(
    (m) => void (mover.code = m.api),
    () => {},
  )
/** Pixel art's code (src/pixel/mode.ts), once the mode, the Pencil or a pixel option loaded it */
export const pixelArt: { code?: typeof import('../pixel/mode') } = {}

/** `source`: what the picture shows until the next call, when that is not the document (a dialog's preview) */
export function recomposite(ed: EditorState, box?: Box, source?: Source) {
  const { doc } = ed
  // during a Move drag the picture without the moved pixels is built again (./move-live.ts)
  if (ed.live?.rebuild()) return
  // outside the box the canvas keeps what it has: after a preview, all of it is drawn
  const at = box && (source || !ed.previewed) ? box : [0, 0, doc.width, doc.height]
  const x0 = Math.max(0, Math.floor(at[0]!))
  const y0 = Math.max(0, Math.floor(at[1]!))
  const x1 = Math.min(doc.width, Math.ceil(at[2]!))
  const y1 = Math.min(doc.height, Math.ceil(at[3]!))
  if (x0 >= x1 || y0 >= y1) return
  // (at a Move drag's end the canvas lacks the moved pixels, and effects cost more in small parts)
  const later =
    (x1 - x0) * (y1 - y0) > canvasLimit.sliced &&
    !source &&
    ed.previewed !== 'move' &&
    !doc.layers.some(styled)
  ed.previewed = !!source
  putPicture(ed, [x0, y0, x1, y1], source ?? ((part) => doc.flattenBox(part)), later)
  if (doc.layers.length > 1 && doc.layers.length * doc.width * doc.height > restFrom.pixels) {
    clearTimeout(ed.resting)
    ed.resting = setTimeout(
      () =>
        void import('./rest-layers').then(
          (m) => m.restLayers(ed),
          () => {},
        ),
      2000,
    )
  }
  draw(ed)
}

/** the browser emptied a canvas of the picture (a GPU reset, which each of them hears of): all of it once more */
export function emptied(ed: EditorState) {
  cancelAnimationFrame(ed.refill)
  ed.refill = requestAnimationFrame(() => recomposite(ed))
}

/** the document's `onChange`; `box`: the only part of the picture that changed */
export function docChanged(ed: EditorState, box?: Box) {
  const { doc } = ed
  // any change of the picture stops an animation's playback (Animation, Playback)
  ed.anim?.edited()
  ed.version++
  // an undo, a redo or an AI stroke may change the paper
  ed.paper = doc.paper
  // the AI's pixelArt op: the editor follows the picture's mode (Pixel art), once its batch
  // has landed (a rejected batch never touches the tools' settings)
  if (!doc.grouping && ed.pixel.on !== doc.pixelArt)
    void import('../pixel/mode').then((m) => m.setPixelArt(ed, doc.pixelArt))
  // the start card goes for good at the first edit
  if (ed.starting && doc.history.steps.length) ed.starting = false
  // a step that changed the picture's size (Crop, or its undo)
  if (ed.shownSize[0] !== doc.width || ed.shownSize[1] !== doc.height) {
    ed.shownSize = [doc.width, doc.height]
    if (ed.vw && ed.vh) ed.view = ed.fit(doc.width, doc.height, ed.vw, ed.vh)
    rebuildAnts(ed)
  } else if (doc.selection !== ed.antsOf) rebuildAnts(ed) // a step that turned the selection, or its undo
  // effects reach past their layer's pixels, and an animation may show another frame now
  recomposite(ed, doc.view || doc.layers.some(styled) ? undefined : box)
  draw(ed)
  ed.host.onChange()
}

// ---- drawing ----
export function rebuildAnts(ed: EditorState) {
  const { doc } = ed
  ed.selectionVersion++
  ed.antsOf = doc.selection
  if (!doc.selection) return void (ed.ants = null)
  const path = new Path2D()
  for (const line of outlinePaths(doc.selection, doc.width, doc.height)) {
    path.moveTo(line[0]!, line[1]!)
    for (let i = 2; i < line.length; i += 2) path.lineTo(line[i]!, line[i + 1]!)
  }
  ed.ants = path
}

export function draw(ed: EditorState) {
  if (ed.frame) return
  ed.frame = requestAnimationFrame(() => {
    ed.frame = 0
    ed.ticks++
    paint(ed)
  })
}

function paint(ed: EditorState) {
  const { canvas, vw, vh, doc, patchDrag, ants, antsOffset, marquee, lasso, moving } = ed
  // the gesture under way draws over the canvas (the brush drag belongs to no tool), else the tool
  const handler = ed.pointerTool ?? ed.handler
  if (!canvas || !vw || !vh) return
  const dpr = window.devicePixelRatio || 1
  if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
    canvas.width = Math.round(vw * dpr)
    canvas.height = Math.round(vh * dpr)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, vw, vh)
  const { zoom, x, y } = ed.view
  const w = doc.width * zoom
  const h = doc.height * zoom
  // the checkerboard behind transparent pixels (picture content, not chrome)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  const cell = 8
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#d9d9d9'
  for (let cy = Math.max(0, Math.floor(-y / cell)); cy * cell + y < Math.min(vh, y + h); cy++)
    for (let cx = Math.max(0, Math.floor(-x / cell)); cx * cell + x < Math.min(vw, x + w); cx++)
      if ((cx + cy) % 2) ctx.fillRect(x + cx * cell, y + cy * cell, cell, cell)
  ctx.restore()
  ctx.imageSmoothingEnabled = smooth(zoom)
  // a drag that ended without applying its live picture: dropped
  if (ed.live && (ed.live.grab !== ed.grab || ed.live.edit !== moving?.edit)) ed.live.drop()
  // a playing animation's frame instead of the picture; else onion skin over it (display only)
  if (ed.showing || ed.large === undefined) ctx.drawImage(ed.showing ?? ed.composite, x, y, w, h)
  else if (ed.large?.paint(ctx, ed.view, dpr, vw, vh)) draw(ed)
  // a Move drag's pixels at the frame (Move › Live pixels)
  if (!ed.showing) ed.live?.paint(ctx, x, y, zoom)
  if (!ed.showing) ed.anim?.onion(ctx, x, y, w, h)
  if (ed.pixel.on && ed.pixel.grid) pixelArt.code?.drawGrid(ed, ctx)
  if (patchDrag) drawPatchPreview(ed, ctx)
  else ed.previewOf = null
  // marching ants (with Patch, they follow the pointer to the source)
  if (ants) {
    ctx.save()
    ctx.translate(
      x + (patchDrag ? patchDrag.d[0] * zoom : 0),
      y + (patchDrag ? patchDrag.d[1] * zoom : 0),
    )
    ctx.scale(zoom, zoom)
    ctx.lineWidth = 1 / zoom
    ctx.strokeStyle = '#000'
    ctx.setLineDash([4 / zoom, 4 / zoom])
    ctx.lineDashOffset = -antsOffset / zoom
    ctx.stroke(ants)
    ctx.strokeStyle = '#fff'
    ctx.lineDashOffset = (4 - antsOffset) / zoom
    ctx.stroke(ants)
    ctx.restore()
  }
  // the rectangle or outline being drawn
  const frame = ed.textPress && [
    ed.textPress.from,
    [ed.textPress.to[0], ed.textPress.from[1]] as Point,
    ed.textPress.to,
    [ed.textPress.from[0], ed.textPress.to[1]] as Point,
  ]
  const shape = marquee ? marqueeQuad(ed, marquee) : (frame ?? lasso?.points)
  if (shape && shape.length > 1) {
    ctx.save()
    ctx.beginPath()
    shape.forEach(([px, py], i) =>
      i ? ctx.lineTo(x + px * zoom, y + py * zoom) : ctx.moveTo(x + px * zoom, y + py * zoom),
    )
    if (marquee || frame) ctx.closePath()
    ctx.lineWidth = 1
    ctx.strokeStyle = '#000'
    ctx.setLineDash([4, 4])
    ctx.stroke()
    ctx.strokeStyle = '#fff'
    ctx.lineDashOffset = 4
    ctx.stroke()
    ctx.restore()
  }
  // the Move tool's bounds, handles and hover outline
  if (ed.tool === 'move')
    if (mover.code) mover.code.overlay(ed, ctx)
    else void moveCode().then(() => mover.code && draw(ed))
  // the transform frame, with its handles while the free transform is pending
  if (moving) {
    const q = moving.quad.map(([px, py]) => [x + px * zoom, y + py * zoom])
    ctx.save()
    ctx.strokeStyle = '#1c7ed6'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    q.forEach(([px, py], i) => (i ? ctx.lineTo(px!, py!) : ctx.moveTo(px!, py!)))
    ctx.closePath()
    ctx.stroke()
    ctx.fillStyle = '#fff'
    const handles = moving.framed ? [...moving.quad, ...edgeHandles(moving.quad)] : []
    for (const [px, py] of handles.map(([px, py]) => [x + px * zoom, y + py * zoom])) {
      ctx.fillRect(px! - 5, py! - 5, 10, 10)
      ctx.strokeRect(px! - 5, py! - 5, 10, 10)
    }
    ctx.restore()
  }
  // a tool's own drawing (a frame, a line, a source mark)
  if (handler?.overlay) {
    ctx.save()
    handler.overlay(ctx)
    ctx.restore()
  }
}

/** the marquee's corners; Shift while dragging keeps it square */
export function marqueeQuad(ed: EditorState, m: NonNullable<EditorState['marquee']>): Point[] {
  const [ax, ay] = m.from
  let [bx, by] = m.to
  if (ed.squareMarquee) {
    const side = Math.max(Math.abs(bx - ax), Math.abs(by - ay))
    bx = ax + Math.sign(bx - ax || 1) * side
    by = ay + Math.sign(by - ay || 1) * side
  }
  return [
    [ax, ay],
    [bx, ay],
    [bx, by],
    [ax, by],
  ]
}

// Patch's preview: the selected area shows the pixels the outline is over, unblended. It is
// built again only when the offset moves: the marching ants redraw every 120 ms, and a
// whole-picture selection's loop at each of those starved the pointer. The selection's box and
// runs are found once per selection, and each run is one block copy, so a whole-picture
// preview keeps up with the pointer on a slow device too.
let patchCode: typeof import('../patch') | undefined
let patchLoading: Promise<void> | undefined
function drawPatchPreview(ed: EditorState, ctx: CanvasRenderingContext2D) {
  const { doc, patchDrag, preview, view } = ed
  if (!doc.selection || !patchDrag) return
  const dx = Math.round(patchDrag.d[0])
  const dy = Math.round(patchDrag.d[1])
  let built = ed.previewOf
  if (
    !built ||
    built.drag !== patchDrag ||
    built.dx !== dx ||
    built.dy !== dy ||
    built.selection !== doc.selection ||
    built.pixels !== doc.layer.pixels
  ) {
    const box =
      built?.selection === doc.selection ? built.box : bounds(doc.selection, doc.width, doc.height)
    if (!box) return
    // the preview's code loads with the Patch tool's (src/patch.ts), not at the editor's first open
    if (!patchCode) {
      patchLoading ??= import('../patch').then((code) => {
        patchCode = code
        draw(ed)
      })
      return
    }
    const { selectionRuns, patchPreviewPixels } = patchCode
    const shape =
      built?.selection === doc.selection
        ? built
        : { box, ...selectionRuns(doc.selection, doc.width, box) }
    const [x0, y0, x1, y1] = box
    const out = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4)
    patchPreviewPixels(doc.layer.pixels, doc.selection, shape, dx, dy, out)
    preview.width = x1 - x0
    preview.height = y1 - y0
    preview.getContext('2d')!.putImageData(new ImageData(out, x1 - x0, y1 - y0), 0, 0)
    built = ed.previewOf = {
      drag: patchDrag,
      dx,
      dy,
      selection: doc.selection,
      pixels: doc.layer.pixels,
      box,
      full: shape.full,
      partial: shape.partial,
    }
  }
  const [x0, y0, x1, y1] = built.box
  ctx.drawImage(
    preview,
    view.x + x0 * view.zoom,
    view.y + y0 * view.zoom,
    (x1 - x0) * view.zoom,
    (y1 - y0) * view.zoom,
  )
}
