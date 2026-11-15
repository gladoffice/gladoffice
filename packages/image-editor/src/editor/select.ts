// SPDX-License-Identifier: Apache-2.0
// The picture editor's selection commands (docs/spec/image-editor.md, Code layout).
import {
  bounds,
  clearSelected,
  combine,
  copySelected,
  feather as featherMask,
  fillSelected,
  invert as invertMask,
  type SelectMode,
} from '../selection'
import { draw, rebuildAnts } from './canvas'
import { settle } from './commands'
import type { EditorState } from './state.svelte'

/** sets the selection; `drop` keeps the one it replaces for Reselect */
export function setSelection(ed: EditorState, mask: Uint8Array | null, drop = false) {
  const { doc } = ed
  if (drop && doc.selection && doc.selection !== mask) ed.dropped = doc.selection
  doc.selection = mask
  rebuildAnts(ed)
  draw(ed)
}
/** a new selection from a selection tool, met with the current one */
export function select(ed: EditorState, mask: Uint8Array, mode: SelectMode) {
  const { doc } = ed
  const next = combine(doc.selection, mask, mode)
  setSelection(ed, bounds(next, doc.width, doc.height) ? next : null, mode === 'replace')
}
// the selection commands apply what is pending first, as any other action does
export const selectAll = (ed: EditorState) => {
  settle(ed)
  setSelection(ed, new Uint8Array(ed.doc.width * ed.doc.height).fill(255), true)
}
export const deselect = (ed: EditorState) => {
  settle(ed)
  setSelection(ed, null, true)
}
export const reselect = (ed: EditorState) => {
  settle(ed)
  if (ed.dropped && ed.dropped.length === ed.doc.width * ed.doc.height) setSelection(ed, ed.dropped, true)
}
export const invert = (ed: EditorState) => {
  settle(ed)
  setSelection(ed, invertMask(ed.doc.selection, ed.doc.width * ed.doc.height))
}
export const feather = (ed: EditorState) => {
  settle(ed)
  if (ed.doc.selection) setSelection(ed, featherMask(ed.doc.selection, ed.doc.width, ed.doc.height, ed.featherRadius))
}
export const deleteSelected = (ed: EditorState) => ed.doc.edit('stepDelete', (p) => clearSelected(p, ed.doc.selection))
export const hexRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]
/** Alt+Backspace and Ctrl+Backspace: the selection (or the layer) filled with a colour */
export const fillWith = (ed: EditorState, which: 'foreground' | 'background') =>
  ed.doc.edit('stepFill', (p) => fillSelected(p, ed.doc.selection, ed.ctx.rgb(which)))
export const layerViaCopy = (ed: EditorState) =>
  ed.doc.addLayer(copySelected(ed.doc.layer.pixels, ed.doc.selection), ed.t('layerName', { n: ed.doc.layers.length + 1 }), 'layerViaCopy')

/** Ctrl/⌘-click on a layer in the simple list: its alpha as the selection */
export function layerSelection(ed: EditorState, index: number) {
  const { doc } = ed
  const layer = doc.layers[index]
  if (!layer || layer.kind) return
  const mask = new Uint8Array(doc.width * doc.height)
  for (let p = 0; p < mask.length; p++) mask[p] = layer.pixels.data[p * 4 + 3]!
  setSelection(ed, mask, true)
}

export function insideSelection(ed: EditorState, px: number, py: number) {
  const { doc } = ed
  const x = Math.floor(px)
  const y = Math.floor(py)
  return Boolean(doc.selection && x >= 0 && y >= 0 && x < doc.width && y < doc.height && doc.selection[y * doc.width + x]! >= 128)
}
