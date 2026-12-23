// SPDX-License-Identifier: Apache-2.0
const TABBABLE =
  'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])'

/**
 * Tab at the first or last control of a modal `<dialog>` wraps to the other end. The
 * browser keeps Tab inside a modal dialog only within its own document: in an editor's
 * frame, Tab past the last control would leave the frame for the page around it
 * (docs/spec/quality.md, Web platform).
 */
export function wrapTab(dialog: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.defaultPrevented) return
  // in document order (jsdom lists a selector list's matches group by group)
  const items = [...dialog.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      el.matches(TABBABLE) &&
      el.tabIndex >= 0 &&
      // Tab stops only on a group's picked radio and on nothing hidden: the edges are these
      !el.matches('input[type="radio"]:not(:checked)') &&
      // jsdom has no checkVisibility
      el.checkVisibility?.({ visibilityProperty: true }) !== false,
  )
  const first = items[0]
  const last = items.at(-1)
  const active = dialog.ownerDocument.activeElement
  if (!first || !last) event.preventDefault()
  else if (event.shiftKey ? active === first || active === dialog : active === last) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
  } else catchLeavingTab(dialog, event.shiftKey ? last : first)
}

/**
 * Safari with its default settings tabs only between text fields, so Tab from the last text
 * field leaves the frame though buttons come after it: the focus that leaves the dialog
 * during this press comes back to the other end.
 */
function catchLeavingTab(dialog: HTMLElement, other: HTMLElement): void {
  const onOut = (event: FocusEvent): void => {
    const to = event.relatedTarget
    if (to instanceof Node && dialog.contains(to)) return
    setTimeout(() => other.focus())
  }
  dialog.addEventListener('focusout', onOut, { once: true })
  setTimeout(() => dialog.removeEventListener('focusout', onOut))
}
