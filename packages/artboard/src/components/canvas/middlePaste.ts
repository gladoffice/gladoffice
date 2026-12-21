// SPDX-License-Identifier: Apache-2.0
// A middle-button drag pans the canvas and never pastes (docs/spec/editors.md, Canvas
// navigation). Linux browsers paste the primary selection on a middle click: the paste
// that follows a middle press on the canvas is cancelled before any editor sees it.
import { clipboardTarget } from '@gladoffice/ui/clipboard-target'
import { isEditableTarget } from '@gladoffice/ui/editable-target'

/** how long after a middle release its paste may still arrive */
export const MIDDLE_PASTE_MS = 600

const isKeyboardPaste = (e: KeyboardEvent) =>
  ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyV') || (e.shiftKey && e.key === 'Insert')

/**
 * Guards `node` (a canvas): a middle press there cancels its default and any paste
 * until shortly after the release. Returns the cleanup; usable as a Svelte attachment.
 */
export function guardMiddlePaste(node: HTMLElement, ms = MIDDLE_PASTE_MS): () => void {
  const win = node.ownerDocument.defaultView ?? window
  let down = false
  let until = 0
  // a Ctrl/⌘+V or Shift+Insert lets the paste it starts through
  let keyPaste = false
  const guarding = () => down || Date.now() < until

  const press = (e: MouseEvent) => {
    if (e.button !== 1 || isEditableTarget(e.target)) return
    e.preventDefault()
    down = true
    keyPaste = false
  }
  const release = (e: MouseEvent) => {
    if (e.button !== 1 || !guarding()) return
    e.preventDefault()
    if (down && e.type !== 'auxclick') {
      down = false
      until = Date.now() + ms
    }
  }
  const key = (e: KeyboardEvent) => {
    if (isKeyboardPaste(e)) keyPaste = true
  }
  const paste = (e: Event) => {
    if (keyPaste) {
      keyPaste = false
      return
    }
    if (!guarding()) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  const opts = { capture: true }
  node.addEventListener('pointerdown', press, opts)
  node.addEventListener('mousedown', press, opts)
  win.addEventListener('pointerup', release, opts)
  win.addEventListener('mouseup', release, opts)
  win.addEventListener('auxclick', release, opts)
  win.addEventListener('keydown', key, opts)
  win.addEventListener('paste', paste, opts)
  return () => {
    node.removeEventListener('pointerdown', press, opts)
    node.removeEventListener('mousedown', press, opts)
    win.removeEventListener('pointerup', release, opts)
    win.removeEventListener('mouseup', release, opts)
    win.removeEventListener('auxclick', release, opts)
    win.removeEventListener('keydown', key, opts)
    win.removeEventListener('paste', paste, opts)
  }
}

/**
 * The canvas's clipboard attachment: the middle-paste guard, and the clipboard target that
 * makes WebKit fire Ctrl/⌘+V, C and X there (editors/design-editing.md, Canvas clipboard
 * keys in Safari).
 */
export function canvasClipboard(node: HTMLElement): () => void {
  const unguard = guardMiddlePaste(node)
  const untarget = clipboardTarget(node)
  return () => {
    unguard()
    untarget()
  }
}
