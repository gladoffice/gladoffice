// SPDX-License-Identifier: Apache-2.0
// The image editor's selection commands (docs/spec/image-editor.md, Code layout).
import {
  bounds,
  clearSelected,
  combine,
  copySelected,
  fillSelected,
  invert as invertMask,
  type SelectMode,
} from '../selection'
import { draw, rebuildAnts } from './canvas'
import type { Key } from '../i18n'
import { capturePaintTarget } from './lock'
import { releaseHeld } from './pointer'
import { captureSelection, editing, settle } from './commands'
import type { EditorState } from './state.svelte'

/**
 * Sets the selection; `drop` keeps the one it replaces for Reselect. With `label` the change
 * is a history step of its own, so named (docs/spec/image-editor.md, The selection is part of
 * the history): at once, or at the end of the press when one is under way (a Quick selection
 * drag is one step). Without one it is part of the step under way (a warp's).
 */
export function setSelection(ed: EditorState, mask: Uint8Array | null, drop = false, label?: Key) {
  const { doc } = ed
  if (drop && doc.selection && doc.selection !== mask)
    ed.dropped = { mask: doc.selection, geometry: doc.geometry }
  doc.selection = mask
  rebuildAnts(ed)
  draw(ed)
  if (!label) return
  if (ed.pressing) ed.selectionLabel = label
  else doc.selectionStep(label)
}
/** the selection step a press made (`setSelection`), recorded when the press ends */
export function endPress(ed: EditorState) {
  ed.pressing = false
  const label = ed.selectionLabel
  ed.selectionLabel = null
  if (label) ed.doc.selectionStep(label)
}
/** a new selection from a selection tool (the step named after it, or `label`), met with the current one */
export function select(
  ed: EditorState,
  mask: Uint8Array,
  mode: SelectMode,
  label: Key = ed.tool,
  previous = ed.doc.selection,
) {
  const { doc } = ed
  // without Anti-alias (Pixel art) a new selection of the five outline tools is hard, on whole pixels
  if (
    !ed.pixel.antiAlias &&
    /^(selectRect|selectEllipse|lasso|lassoPolygon|lassoMagnetic)$/.test(label)
  )
    mask = mask.map((v) => (v < 128 ? 0 : 255))
  const next = combine(previous, mask, mode)
  setSelection(ed, bounds(next, doc.width, doc.height) ? next : null, mode === 'replace', label)
}
// Menu and keyboard selection changes are commands. A click ending a marquee uses
// setSelection directly because it is the tool's release.
export const selectAll = (ed: EditorState) =>
  ed.enqueue(() => {
    setSelection(ed, new Uint8Array(ed.doc.width * ed.doc.height).fill(255), true, 'selectAll')
  })
export const deselect = (ed: EditorState) =>
  ed.enqueue(() => {
    setSelection(ed, null, true, 'deselect')
  })
export function reselect(ed: EditorState) {
  const dropped = ed.dropped
  return ed.enqueue(() => {
    if (dropped?.geometry === ed.doc.geometry) setSelection(ed, dropped.mask, true, 'reselect')
  })
}
export function invert(ed: EditorState) {
  captureSelection(ed)
  const { selection, geometry } = ed.doc
  return ed.enqueue(() => {
    if (ed.doc.geometry === geometry)
      setSelection(ed, invertMask(selection, ed.doc.width * ed.doc.height), false, 'invert')
  })
}
/**
 * The layer and selection a key command acts on in its turn: as requested, or over a pending
 * crop or transform, which its turn applies first, in the document that leaves (Busy)
 */
function requestSurface(ed: EditorState) {
  captureSelection(ed)
  return ed.doc.requestSurface(editing(ed))
}
export function deleteSelected(ed: EditorState) {
  releaseHeld(ed)
  const surface = requestSurface(ed)
  return ed.enqueue(() => {
    const { target, selection } = surface()
    const layer = target()
    if (layer) ed.doc.edit('stepDelete', (p) => clearSelected(p, selection), layer)
  })
}
export const hexRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]
/** Alt+Backspace and Ctrl+Backspace: the selection (or the layer) filled with a colour */
export function fillWith(ed: EditorState, which: 'foreground' | 'background') {
  releaseHeld(ed)
  const surface = requestSurface(ed)
  const color = ed.ctx.rgb(which)
  return ed.enqueue(() => {
    const { target, selection } = surface()
    const layer = capturePaintTarget(ed.ctx, target)()
    if (layer) ed.doc.edit('stepFill', (p) => fillSelected(p, selection, color), layer)
  })
}
/** the pending transform (a Move drag held included) is applied before its pixels are copied */
export function layerViaCopy(ed: EditorState) {
  const surface = requestSurface(ed)
  return ed.enqueue(() => {
    // a Move drag still held is applied first
    settle(ed)
    const { target, selection } = surface()
    const layer = target()
    if (layer)
      ed.doc.addLayer(
        copySelected(layer.pixels, selection),
        ed.t('layerName', { n: ed.doc.layers.length + 1 }),
        'layerViaCopy',
      )
  })
}

/** Ctrl/⌘-click on a layer in the simple list: its alpha as the selection */
export function layerSelection(ed: EditorState, index: number) {
  const { doc } = ed
  const layer = doc.layers[index]
  if (!layer || layer.kind) return
  return ed.enqueue(() => {
    if (!doc.layers.includes(layer)) return
    const mask = new Uint8Array(doc.width * doc.height)
    for (let p = 0; p < mask.length; p++) mask[p] = layer.pixels.data[p * 4 + 3]!
    setSelection(ed, mask, true, 'loadSelection')
  })
}

export function insideSelection(ed: EditorState, px: number, py: number) {
  const { doc } = ed
  const x = Math.floor(px)
  const y = Math.floor(py)
  return Boolean(
    doc.selection &&
    x >= 0 &&
    y >= 0 &&
    x < doc.width &&
    y < doc.height &&
    doc.selection[y * doc.width + x]! >= 128,
  )
}
