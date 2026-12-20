// SPDX-License-Identifier: Apache-2.0
// WebKit fires paste, copy and cut for Ctrl/⌘+V, C and X only with the focus in an editable
// element; a canvas editor moves the focus to a hidden text area for the key's own event
// (docs/spec/editors/design-editing.md, Canvas clipboard keys in Safari).
import { isEditableTarget } from './editable-target'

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
  area.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none;resize:none'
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
    const k = e.key.toLowerCase()
    if (!KEYS.has(k)) return
    const active = doc.activeElement as HTMLElement | null
    // another canvas's target in this document already has it
    if (!active || 'clipboardTarget' in active.dataset || isEditableTarget(active)) return
    if (active.closest('[aria-modal="true"]')) return
    if (k !== 'v' && doc.getSelection()?.toString()) return
    back = active
    area.focus({ preventScroll: true })
  }
  const done = () => win.setTimeout(restore)

  win.addEventListener('keydown', down)
  win.addEventListener('keyup', restore)
  area.addEventListener('paste', done)
  area.addEventListener('copy', done)
  area.addEventListener('cut', done)
  return () => {
    win.removeEventListener('keydown', down)
    win.removeEventListener('keyup', restore)
    area.remove()
  }
}
