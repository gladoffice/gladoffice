// SPDX-License-Identifier: Apache-2.0
// The Move tool's Align buttons (docs/spec/image-editor.md, Tools › Move, Align): the active
// layer's content box aligned to the selection's box, or to the canvas without a selection, as
// Photoshop aligns one layer. Each is one undo step (Move). Loaded with the Move tool's options.
import type { PictureDoc } from '../doc'
import { bounds } from '../selection'
import { contentBox, type Box, type Quad } from '../transform'
import { draw } from './canvas'
import type { EditorState } from './state.svelte'
import { commitTransform, renderTransform, startTransform } from './transform'

/**
 * The active layer's bounds the Move tool outlines (Tools › Move, Layer bounds): its content
 * box; null for an empty or hidden layer, a group or an adjustment layer.
 */
export function layerBounds(doc: PictureDoc): Box | null {
  const layer = doc.layer
  return layer.kind || !layer.visible ? null : contentBox(layer.pixels)
}
/** `layerBounds`, found again only when the picture or the active layer changed */
export function activeBounds(ed: EditorState): Box | null {
  const { doc, version } = ed
  const layer = doc.layer
  const known = ed.boundsOf
  if (
    known &&
    known.version === version &&
    known.layer === layer &&
    known.visible === layer.visible
  )
    return known.box
  return (ed.boundsOf = { version, layer, visible: layer.visible, box: layerBounds(doc) }).box
}

export const ALIGNS = ['left', 'hCenter', 'right', 'top', 'vCenter', 'bottom'] as const
type Align = (typeof ALIGNS)[number]

/** what the layer aligns to: the selection's box, else the canvas */
function target(ed: EditorState): Box {
  const { doc } = ed
  return (
    (doc.selection && bounds(doc.selection, doc.width, doc.height)) || [0, 0, doc.width, doc.height]
  )
}

/** the move that aligns box `b` to box `t` (whole pixels, so the layer is not resampled) */
export function alignOffset(how: Align, b: Box, t: Box): [number, number] {
  const mid = (a: number, z: number, p: number, q: number) => Math.round((p + q) / 2 - (a + z) / 2)
  switch (how) {
    case 'left':
      return [t[0] - b[0], 0]
    case 'hCenter':
      return [mid(b[0], b[2], t[0], t[2]), 0]
    case 'right':
      return [t[2] - b[2], 0]
    case 'top':
      return [0, t[1] - b[1]]
    case 'vCenter':
      return [0, mid(b[1], b[3], t[1], t[3])]
    case 'bottom':
      return [0, t[3] - b[3]]
  }
}

/** whether there is something to align: an active pixel layer with content, nothing pending */
export const canAlign = (ed: EditorState): boolean => !ed.moving && !ed.busy && !!activeBounds(ed)

/** aligns the active layer's content (one undo step; none when it is aligned already) */
export function alignLayer(ed: EditorState, how: Align): void {
  const surface = ed.doc.captureTarget()
  const reference = target(ed)
  void ed.enqueue(() => {
    const layer = surface()
    const b = layer?.visible && !layer.kind && contentBox(layer.pixels)
    if (!layer || !b) return
    const [dx, dy] = alignOffset(how, b, reference)
    if (!dx && !dy) return
    const started = startTransform(ed, 'move', false, false, layer, null)
    if (!started) return
    ed.moving = { ...started, quad: started.quad.map(([x, y]) => [x + dx, y + dy]) as Quad }
    renderTransform(ed)
    commitTransform(ed)
    draw(ed)
  })
}
