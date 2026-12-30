// SPDX-License-Identifier: Apache-2.0
// The zoom keys of the editors with a canvas or a score (docs/spec/editors.md, Zoom keys):
// Ctrl/⌘+= (or +) zooms in, Ctrl/⌘+− out, Ctrl/⌘+0 fits width & height, Ctrl/⌘+Alt+0
// fits the width and Ctrl/⌘+Alt+1 is 100 %, by key or key code so they work on any
// layout; a field keeps them. Music, the image editor and SVG share it, loaded with the
// zoom group (svelte/ZoomGroup.svelte re-exports it), so no editor's first open grows.
import { isComposing } from './composing'
import { isEditableTarget } from './editable-target'

export type ZoomKey = 'in' | 'out' | 'fit' | 'fitWidth' | 'actual'

/** the zoom a key press asks for, or undefined (not a zoom key, or pressed in a field) */
export function zoomKey(event: KeyboardEvent): ZoomKey | undefined {
  if (!(event.ctrlKey || event.metaKey) || isComposing(event) || isEditableTarget(event.target))
    return undefined
  const { key, code } = event
  if (event.altKey) {
    if (code === 'Digit1' || code === 'Numpad1') return 'actual'
    return code === 'Digit0' || code === 'Numpad0' ? 'fitWidth' : undefined
  }
  if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') return 'in'
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') return 'out'
  if (key === '0' || code === 'Digit0' || code === 'Numpad0') return 'fit'
  return undefined
}

/**
 * The zoom keys of an editor mounted in the shell page (Music, the image editor, SVG),
 * wherever focus is in it: inside `root`, or on nothing (the page's body). Not while the
 * editor is hidden (another tab in front), nor in a modal dialog or a field.
 */
export function editorZoomKey(event: KeyboardEvent, root: Element | null | undefined) {
  if (event.defaultPrevented || !root?.isConnected || root.checkVisibility?.() === false) return
  const target = event.target
  if (target instanceof Node && target !== root.ownerDocument.body && !root.contains(target)) return
  if (target instanceof Element && target.closest('[aria-modal="true"]')) return
  return zoomKey(event)
}
