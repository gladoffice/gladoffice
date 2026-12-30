// SPDX-License-Identifier: Apache-2.0
// WebKit fires paste, copy and cut for Ctrl/⌘+V, C and X only with the focus in an editable
// element; a canvas editor moves the focus to a hidden text area for the key's own event
// (docs/spec/editors/design-editing.md, Canvas clipboard keys in Safari).
import { appIpc } from '@gladoffice/platform/desktop-window'
import { isEditableTarget } from './editable-target'
import { letterKey } from './letter-key'
import { inModal } from './modal'

const KEYS = new Set(['c', 'x', 'v'])

/**
 * A canvas's copy and cut: what was just copied there marks the system clipboard with its id
 * (as `type`) and puts its text there; its content stays in the app. Not in a field, a text
 * selection or a modal dialog over the editor (the template library), which keep their own.
 */
export function markCopy(
  type: string,
  copied: { unmarked(): { id: string; text?: string } | null; marked(): void },
  e: ClipboardEvent,
): void {
  if (inModal(e) || isEditableTarget(e.target) || !e.clipboardData) return
  if (document.getSelection()?.toString()) return
  const copy = copied.unmarked()
  // nothing was selected: the clipboard keeps what it has
  if (!copy) return
  e.clipboardData.setData(type, copy.id)
  if (copy.text) e.clipboardData.setData('text/plain', copy.text)
  e.preventDefault()
  copied.marked()
}

/**
 * A menu's Paste: what the system clipboard holds, as a paste event on `target`. Where it may
 * not be read, `sayKeys` names the keys, which paste without asking: the editor's own last copy
 * may be older than what the clipboard holds. The mobile apps refuse every read and the desktop
 * app may (docs/spec/desktop-electron.md), so there that copy pastes (`pasteOwn`, false without one).
 * The event carries `from`, where the editor was when Paste was chosen: the read can take long.
 */
export async function pasteFromMenu(
  target: EventTarget,
  pasteOwn: () => boolean,
  sayKeys: () => void,
  from?: object,
): Promise<void> {
  const data: Record<string, string> = {}
  const files: File[] = []
  try {
    for (const item of await navigator.clipboard.read())
      for (const type of item.types) {
        const blob = await item.getType(type)
        if (type.startsWith('text/')) data[type] = await blob.text()
        else files.push(new File([blob], 'clipboard', { type }))
      }
  } catch {
    if (!appIpc() || !pasteOwn()) sayKeys()
    return
  }
  const clipboardData = {
    types: [...Object.keys(data), ...(files.length ? ['Files'] : [])],
    getData: (type: string) => data[type] ?? '',
    items: files.map((file) => ({ getAsFile: () => file })),
    files,
  }
  const event = new Event('paste', { bubbles: true, cancelable: true })
  target.dispatchEvent(Object.assign(event, { clipboardData, from }))
}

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
