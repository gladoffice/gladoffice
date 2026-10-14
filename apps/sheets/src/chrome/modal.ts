// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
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

/** Keeps Tab and Shift+Tab inside the card, wrapping at either end. */
export function trapTab(
  card: HTMLElement | null,
  event: { readonly shiftKey: boolean; preventDefault: () => void },
): void {
  if (!card) return
  const items = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)]
  if (items.length === 0) {
    event.preventDefault()
    return
  }
  const first = items[0]!
  const last = items[items.length - 1]!
  const active = document.activeElement
  if (event.shiftKey && (active === first || !card.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !card.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}
