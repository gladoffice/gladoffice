// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: Svelte action port of useModalDialog (modal-dialog.ts).
import { trapTab } from '../renderer/modal-dialog'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Excel's modal contract for a `role="dialog"` card: the `[data-autofocus]`
 * control (else the first one) takes focus, Escape closes, Tab cycles inside
 * the card, and the opener gets focus back on close. Also hears Escape and Tab
 * when a click on non-focusable card content dropped focus to the body.
 */
export function modal(card: HTMLElement, onClose: () => void) {
  let close = onClose
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (!card.contains(document.activeElement)) {
    const target =
      card.querySelector<HTMLElement>('[data-autofocus]') ??
      card.querySelector<HTMLElement>(FOCUSABLE) ??
      card
    target.focus()
  }
  const onCardKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') trapTab(card, event)
  }
  const onWindowKey = (event: KeyboardEvent): void => {
    if (card.contains(document.activeElement)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') trapTab(card, event)
  }
  card.addEventListener('keydown', onCardKey)
  window.addEventListener('keydown', onWindowKey)
  return {
    update(next: () => void) {
      close = next
    },
    destroy() {
      card.removeEventListener('keydown', onCardKey)
      window.removeEventListener('keydown', onWindowKey)
      if (opener && opener !== document.body && opener.isConnected) opener.focus()
    },
  }
}
