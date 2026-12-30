// SPDX-License-Identifier: Apache-2.0
import { on } from 'svelte/events'
import { isComposing } from './composing'
import { wrapTab } from './dialog-tab'
import { keepFocus } from './keep-focus'

/** the controls a modal may hand the first focus to, in document order */
const FIRST_FOCUS =
  'input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), button:not(:disabled):not([data-close]), a[href], [tabindex]:not([tabindex="-1"])'

export interface ModalOptions {
  /** asked to close: Escape, the dialog's cancel, or a close without one */
  onClose: () => void
  /** focused on close instead of the element focused when it opened */
  returnFocus?: HTMLElement | null
  /**
   * gives the focus back to the opener instead of its own `focus()`: a text editor puts its
   * selection back with it, where the browser alone would put the caret at the start
   */
  refocus?: (opener: HTMLElement) => void
}

/**
 * The editors' modal contract on a native `<dialog>` (docs/spec/quality.md, Web platform):
 * it opens with `showModal()`, so the page behind is inert; Tab wraps at its edges (the
 * browser lets it leave an editor's frame); Escape closes it (its keydown, which also
 * works in a search field with text, else `cancel`), and neither Escape nor Tab reaches
 * the editor's own shortcuts. A control the dialog focused itself keeps the focus;
 * otherwise the `[data-autofocus]` control, else its first control (not a `[data-close]`
 * button), else the dialog takes it. On close the opener gets the focus back, unless the
 * user has put it somewhere else meanwhile. A control that its own press removes or turns off
 * hands the keyboard's focus on inside the dialog (`keepFocus`). It says `aria-modal="true"`, which the editors'
 * window shortcuts skip (Delete, Ctrl+Z… never reach the selection behind it).
 */
/**
 * The one guard of the editors' own key and clipboard handlers (window, capture-phase,
 * document paste/copy/cut): true for an event aimed inside an open modal dialog (`modal`
 * marks it `aria-modal`), which owns it; the document behind never acts on it.
 */
export function inModal(event: Event): boolean {
  const target = event.target
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    !!target.closest('[aria-modal="true"]')
  )
}

export function modal(card: HTMLDialogElement, options: ModalOptions | (() => void)) {
  let current: ModalOptions = typeof options === 'function' ? { onClose: options } : options
  const close = () => current.onClose()
  const document = card.ownerDocument
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const opener = current.returnFocus ?? (active && !card.contains(active) ? active : null)
  card.setAttribute('aria-modal', 'true')
  if (!card.open) card.showModal()
  const target =
    (active && card.contains(active) ? active : null) ??
    card.querySelector<HTMLElement>('[data-autofocus]') ??
    card.querySelector<HTMLElement>(FIRST_FOCUS) ??
    card
  target.focus({ preventScroll: true })
  const letGo = keepFocus(card)
  let closing = false
  const onCancel = (event: Event): void => {
    // a file chooser cancelled inside sends its own `cancel` up through the dialog
    if (event.target !== card) return
    event.preventDefault()
    close()
  }
  // without user activation Chromium closes on Escape with no cancel event
  const onClosed = (): void => {
    if (!closing) close()
  }
  const onKey = (event: KeyboardEvent): void => {
    wrapTab(card, event)
    if (event.key === 'Escape' || event.key === 'Tab') event.stopPropagation()
    // Escape closes here, not only through cancel: in a search field with text Chromium
    // clears the field and fires no cancel; preventDefault keeps the browser's own cancel
    if (event.key === 'Escape' && !isComposing(event) && !event.defaultPrevented) {
      event.preventDefault()
      close()
    }
  }
  card.addEventListener('cancel', onCancel)
  card.addEventListener('close', onClosed)
  // after the controls' own keydown handlers, also Svelte's delegated ones: a picker inside
  // closes on Escape without closing the dialog
  const offKey = on(card, 'keydown', onKey)
  return {
    update(next: ModalOptions | (() => void)) {
      current = typeof next === 'function' ? { onClose: next } : next
    },
    destroy() {
      // decided before close(): WebKit's close() of a dialog already taken off the page
      // hands focus back to the element focused before showModal()
      const now = document.activeElement
      const restore = card.contains(now) || now === document.body || now === null
      closing = true
      letGo()
      card.removeEventListener('cancel', onCancel)
      card.removeEventListener('close', onClosed)
      offKey()
      if (card.open) card.close()
      if (restore && opener && opener !== document.body && opener.isConnected) {
        if (current.refocus) current.refocus(opener)
        else opener.focus({ preventScroll: true })
      }
    },
  }
}

/**
 * A dialog over the whole window from an editor in a frame (docs/spec/shell.md, Editor
 * dialogs over the whole window): its backdrop stops at the frame, so the frame is marked
 * while it shows and the shell dims everything around it (apps/web/src/panels.css).
 */
export function wholeWindow(card: HTMLElement) {
  const frame = card.ownerDocument.defaultView?.frameElement
  frame?.setAttribute('data-editor-modal', '')
  // a press on the dimmed shell would take the focus out of the dialog
  const keepFocus = (event: Event) => event.preventDefault()
  frame?.ownerDocument.addEventListener('mousedown', keepFocus, true)
  return {
    destroy() {
      frame?.removeAttribute('data-editor-modal')
      frame?.ownerDocument.removeEventListener('mousedown', keepFocus, true)
    },
  }
}

/** Whether a pointer event on a modal `<dialog>` landed on its backdrop (outside its box). */
export function onBackdrop(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  if (event.target !== dialog) return false
  const box = dialog.getBoundingClientRect()
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  )
}
