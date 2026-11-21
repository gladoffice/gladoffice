// SPDX-License-Identifier: Apache-2.0
// The picture editor's canvas (docs/spec/image-editor.md, Code layout): the flattened picture,
// the marching ants and what is drawn over the picture.
import { bounds, outlinePaths } from '../selection'
import { edgeHandles, type Box, type Point } from '../transform'
import type { EditorState } from './state.svelte'

export function recomposite(ed: EditorState, box: Box = [0, 0, ed.doc.width, ed.doc.height]) {
  const { doc } = ed
  const x0 = Math.max(0, Math.floor(box[0]))
  const y0 = Math.max(0, Math.floor(box[1]))
  const x1 = Math.min(doc.width, Math.ceil(box[2]))
  const y1 = Math.min(doc.height, Math.ceil(box[3]))
  if (x0 >= x1 || y0 >= y1) return
  const part = doc.flattenBox([x0, y0, x1, y1])
  ed.compositeCtx.putImageData(new ImageData(part.data as Uint8ClampedArray<ArrayBuffer>, part.width, part.height), x0, y0)
  draw(ed)
}

/** the document's `onChange` */
export function docChanged(ed: EditorState) {
  const { doc, composite } = ed
  // any change of the picture stops an animation's playback (Animation, Playback)
  ed.anim?.edited()
  ed.version++
  // the start card goes for good at the first edit
  if (ed.starting && doc.history.steps.length) ed.starting = false
  // a step that changed the picture's size (Crop, or its undo)
  if (composite.width !== doc.width || composite.height !== doc.height) {
    composite.width = doc.width
    composite.height = doc.height
    if (ed.vw && ed.vh) ed.view = ed.fit(doc.width, doc.height, ed.vw, ed.vh)
    rebuildAnts(ed)
  } else if (doc.selection !== ed.antsOf) rebuildAnts(ed) // a step that turned the selection, or its undo
  recomposite(ed)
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
  const { canvas, vw, vh, doc, patchDrag, ants, antsOffset, marquee, lasso, moving, handler, tool, pointer, held, brush } = ed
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
  ctx.imageSmoothingEnabled = zoom < 2
  // a playing animation's frame instead of the picture; else onion skin over it (display only)
  ctx.drawImage(ed.showing ?? ed.composite, x, y, w, h)
  if (!ed.showing) ed.anim?.onion(ctx, x, y, w, h)
  if (patchDrag) drawPatchPreview(ed, ctx)
  else ed.previewOf = null
  // marching ants (with Patch, they follow the pointer to the source)
  if (ants) {
    ctx.save()
    ctx.translate(x + (patchDrag ? patchDrag.d[0] * zoom : 0), y + (patchDrag ? patchDrag.d[1] * zoom : 0))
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
  const shape = marquee ? marqueeQuad(ed, marquee) : lasso?.points
  if (shape && shape.length > 1) {
    ctx.save()
    ctx.beginPath()
    shape.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * zoom, y + py * zoom) : ctx.moveTo(x + px * zoom, y + py * zoom)))
    if (marquee) ctx.closePath()
    ctx.lineWidth = 1
    ctx.strokeStyle = '#000'
    ctx.setLineDash([4, 4])
    ctx.stroke()
    ctx.strokeStyle = '#fff'
    ctx.lineDashOffset = 4
    ctx.stroke()
    ctx.restore()
  }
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
  // the brush outline
  const outlined = handler ? handler.brushOutline : tool === 'brush' || tool === 'eraser' || tool === 'smudge'
  if (pointer && outlined && !held) {
    ctx.save()
    ctx.globalCompositeOperation = 'difference'
    ctx.beginPath()
    ctx.arc(x + pointer[0] * zoom, y + pointer[1] * zoom, Math.max(1, (brush.size / 2) * zoom), 0, Math.PI * 2)
    ctx.strokeStyle = '#fff'
    ctx.stroke()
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
    const box = built?.selection === doc.selection ? built.box : bounds(doc.selection, doc.width, doc.height)
    if (!box) return
    const shape = built?.selection === doc.selection ? built : { box, ...selectionRuns(doc.selection, doc.width, box) }
    const [x0, y0, x1, y1] = box
    const out = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4)
    patchPreviewPixels(doc.layer.pixels, doc.selection, shape, dx, dy, out)
    preview.width = x1 - x0
    preview.height = y1 - y0
    preview.getContext('2d')!.putImageData(new ImageData(out, x1 - x0, y1 - y0), 0, 0)
    built = ed.previewOf = { drag: patchDrag, dx, dy, selection: doc.selection, pixels: doc.layer.pixels, box, full: shape.full, partial: shape.partial }
  }
  const [x0, y0, x1, y1] = built.box
  ctx.drawImage(preview, view.x + x0 * view.zoom, view.y + y0 * view.zoom, (x1 - x0) * view.zoom, (y1 - y0) * view.zoom)
}

/** a selection's shape in its box: the runs of fully selected pixels, and the partly selected pixels */
export interface SelectionRuns {
  /** y, first x, end x for each run of fully selected pixels */
  full: Int32Array
  /** the indexes of the partly selected pixels */
  partial: Int32Array
}

export function selectionRuns(
  selection: Uint8Array,
  width: number,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
): SelectionRuns {
  const full: number[] = []
  const partial: number[] = []
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; ) {
      const m = selection[y * width + x]!
      if (m !== 255) {
        if (m) partial.push(y * width + x)
        x++
        continue
      }
      const start = x
      while (x < x1 && selection[y * width + x] === 255) x++
      full.push(y, start, x)
    }
  return { full: Int32Array.from(full), partial: Int32Array.from(partial) }
}

/**
 * Patch's preview pixels in `box` (into `out`, zeroed, the box's size): the layer's pixels
 * `dx`, `dy` away, clamped at the picture's edges, their alpha faded by the selection. The part
 * of a run whose source is inside the picture is one block copy, and each clamped stretch beside
 * it one fill (`out` is the caller's own, aligned to whole pixels).
 */
export function patchPreviewPixels(
  { data, width, height }: { data: Uint8ClampedArray; width: number; height: number },
  selection: Uint8Array,
  { box: [x0, y0, x1], full, partial }: SelectionRuns & { box: readonly [number, number, number, number] },
  dx: number,
  dy: number,
  out: Uint8ClampedArray,
): void {
  const w = x1 - x0
  // whole pixels at once, for the clamped stretches beside a run (one source pixel each)
  const pixels = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2)
  const one = (x: number, y: number) => {
    const from = (Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx))) * 4
    const to = ((y - y0) * w + x - x0) * 4
    out[to] = data[from]!
    out[to + 1] = data[from + 1]!
    out[to + 2] = data[from + 2]!
    out[to + 3] = (data[from + 3]! * selection[y * width + x]!) / 255
  }
  for (let i = 0; i < full.length; i += 3) {
    const y = full[i]!
    const start = full[i + 1]!
    const end = full[i + 2]!
    // the run's part whose source is inside the picture, and the clamped pixels on either side
    const a = Math.min(end, Math.max(start, -dx))
    const b = Math.max(a, Math.min(end, width - dx))
    const row = (y - y0) * w - x0
    if (a > start) {
      one(start, y)
      pixels.fill(pixels[row + start]!, row + start + 1, row + a)
    }
    const source = Math.min(height - 1, Math.max(0, y + dy)) * width + dx
    if (b > a) out.set(data.subarray((source + a) * 4, (source + b) * 4), (row + a) * 4)
    if (end > b) {
      one(b, y)
      pixels.fill(pixels[row + b]!, row + b + 1, row + end)
    }
  }
  for (const q of partial) one(q % width, Math.floor(q / width))
}
