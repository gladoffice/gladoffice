// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { wrapTab } from '@gladoffice/ui/dialog-tab'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Excel's modal contract on a native `<dialog>` (quality.md, Web platform): it opens
 * with `showModal()`, so the page behind is inert and Tab stays inside (wrapping by
 * hand at the edges, which the browser does not do in a frame); Escape
 * closes it (its keydown, else `cancel`); the `[data-autofocus]` control (else the first one)
 * takes focus unless the dialog focused one itself; the opener gets focus back on close.
 */
export function modal(card: HTMLDialogElement, onClose: () => void) {
  let close = onClose
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const opener = active && !card.contains(active) ? active : null
  card.showModal()
  const target =
    (active && card.contains(active) ? active : null) ??
    card.querySelector<HTMLElement>('[data-autofocus]') ??
    card.querySelector<HTMLElement>(FOCUSABLE) ??
    card
  target.focus()
  let closing = false
  const onCancel = (event: Event): void => {
    event.preventDefault()
    close()
  }
  // without user activation Chromium closes on Escape with no cancel event
  const onClosed = (): void => {
    if (!closing) close()
  }
  // the sheet's own window shortcuts never see the Escape that closes a dialog; Tab
  // wraps at the edges instead of leaving the editor's frame
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') event.stopPropagation()
    wrapTab(card, event)
    // Escape closes here, not only through cancel: in a search field with text Chromium
    // clears the field and fires no cancel; preventDefault keeps the browser's own cancel
    if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
      event.preventDefault()
      close()
    }
  }
  card.addEventListener('cancel', onCancel)
  card.addEventListener('close', onClosed)
  card.addEventListener('keydown', onKey)
  return {
    update(next: () => void) {
      close = next
    },
    destroy() {
      closing = true
      card.removeEventListener('cancel', onCancel)
      card.removeEventListener('close', onClosed)
      card.removeEventListener('keydown', onKey)
      if (card.open) card.close()
      if (opener && opener !== document.body && opener.isConnected) opener.focus()
    },
  }
}
