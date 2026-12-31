// SPDX-License-Identifier: Apache-2.0
// The Move tool's Align buttons (docs/spec/image-editor.md, Tools › Move, Align): the active
// layer's content box aligned to the selection's box, or to the canvas without a selection, as
// Photoshop aligns one layer. Each is one undo step (Move). Loaded with the Move tool's options.
import type { PictureDoc } from '../doc'
import { bounds } from '../selection'
import { alignOffset, type Align } from '../align-offset'
import { contentBounds } from '../outside'
import type { Box, Quad } from '../transform'
import { alignPlaces, distributePlaces, roots } from '../layers/several'
import { draw } from './canvas'
import { chosenOf, placeSeveral, severalBounds } from './several'
import type { EditorState } from './state.svelte'
import { commitTransform, renderTransform, startTransform } from './transform'

export { ALIGNS, alignOffset } from '../align-offset'

/**
 * The active layer's bounds the Move tool outlines (Tools › Move, Layer bounds): its content
 * box, or the box round several layers or a group's; null for an empty or hidden layer, or an
 * adjustment layer.
 */
export function layerBounds(doc: PictureDoc): Box | null {
  const several = severalBounds(doc)
  if (several !== undefined) return several
  const layer = doc.layer
  return layer.kind || !layer.visible ? null : contentBounds(layer)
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

/** what the layer aligns to: the selection's box, else the canvas */
function target(ed: EditorState): Box {
  const { doc } = ed
  return (
    (doc.selection && bounds(doc.selection, doc.width, doc.height)) || [0, 0, doc.width, doc.height]
  )
}

/** whether there is something to align: an active pixel layer with content, nothing pending */
export const canAlign = (ed: EditorState): boolean => !ed.moving && !ed.busy && !!activeBounds(ed)

/** the Distribute buttons and their late strings */
export const DISTRIBUTES = [
  ['horizontal', 'distributeH'],
  ['vertical', 'distributeV'],
] as const
/** Distribute: three chosen layers or groups at least */
export const canDistribute = (ed: EditorState): boolean =>
  canAlign(ed) && !!ed.several && roots(ed.doc, ed.several).length > 2
export const distribute = (ed: EditorState, axis: 'horizontal' | 'vertical'): void =>
  placeSeveral(ed, (all) => distributePlaces(all, axis))

/** aligns the active layer's content (one undo step; none when it is aligned already), or several's */
export function alignLayer(ed: EditorState, how: Align): void {
  if (chosenOf(ed.doc))
    return placeSeveral(ed, (all) =>
      alignPlaces(all, how, ed.doc.selection || all.length < 2 ? target(ed) : null),
    )
  const surface = ed.doc.captureTarget()
  const reference = target(ed)
  void ed.enqueue(() => {
    const layer = surface()
    const b = layer?.visible && !layer.kind && contentBounds(layer)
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
