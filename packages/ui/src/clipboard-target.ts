// SPDX-License-Identifier: Apache-2.0
// WebKit fires paste, copy and cut for Ctrl/⌘+V, C and X only with the focus in an editable
// element; a canvas editor moves the focus to a hidden text area for the key's own event
// (docs/spec/editors/design-editing.md, Canvas clipboard keys in Safari).
import { isEditableTarget } from './editable-target'
import { letterKey } from './letter-key'

const KEYS = new Set(['c', 'x', 'v'])

/**
 * Puts the clipboard target into `host` and moves the focus to it for a clipboard key that
 * lands on no editable element and in no modal dialog. Returns the cleanup; usable as a
 * Svelte attachment.
 */
export function clipboardTarget(host: HTMLElement): () => void {
  const doc = host.ownerDocument
  const win = doc.defaultView ?? window
  const area = doc.createElement('textarea')
  area.dataset.clipboardTarget = ''
  area.tabIndex = -1
  area.setAttribute('aria-hidden', 'true')
  // 16px: iOS Safari zooms the page to a focused field with smaller text
  area.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none;resize:none;font-size:16px'
  host.append(area)
  let back: HTMLElement | null = null

  const restore = () => {
    area.value = ''
    const to = back
    back = null
    if (!to || doc.activeElement !== area) return
    if (to.isConnected && to !== doc.body) to.focus({ preventScroll: true })
    else area.blur()
  }
  // bubble phase on the window: a handler that took the key (the slide rail) has run
  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
    const k = letterKey(e)
    if (!KEYS.has(k)) return
    const active = doc.activeElement as HTMLElement | null
    // another canvas's target in this document already has it
    if (!active || 'clipboardTarget' in active.dataset || isEditableTarget(active)) return
    // a modal dialog keeps its keys, unless it holds this canvas (the Edit image modal)
    const modal = active.closest('[aria-modal="true"]')
    if (modal && !modal.contains(host)) return
    if (k !== 'v' && doc.getSelection()?.toString()) return
    back = active
    area.focus({ preventScroll: true })
  }
  const done = () => win.setTimeout(restore)
  // Safari enables Copy and Cut without a selected range only when beforecopy/beforecut is
  // cancelled; the target holds a caret, never a range
  const enable = (e: Event) => e.preventDefault()

  win.addEventListener('keydown', down)
  win.addEventListener('keyup', restore)
  area.addEventListener('paste', done)
  area.addEventListener('copy', done)
  area.addEventListener('cut', done)
  area.addEventListener('beforecopy', enable)
  area.addEventListener('beforecut', enable)
  return () => {
    win.removeEventListener('keydown', down)
    win.removeEventListener('keyup', restore)
    area.remove()
  }
}
