// SPDX-License-Identifier: Apache-2.0
import { tabStops } from './keep-focus'

/**
 * Tab at the first or last control of a modal `<dialog>` wraps to the other end. The
 * browser keeps Tab inside a modal dialog only within its own document: in an editor's
 * frame, Tab past the last control would leave the frame for the page around it
 * (docs/spec/quality.md, Web platform). A layer over the page that is no `<dialog>`, such as a
 * slide show, asks it for every Tab in the page: one from outside the layer comes into it.
 */
export function wrapTab(dialog: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.defaultPrevented) return
  const items = tabStops(dialog)
  const first = items[0]
  const last = items.at(-1)
  const active = dialog.ownerDocument.activeElement
  if (!first || !last) event.preventDefault()
  else if (
    !dialog.contains(active) ||
    (event.shiftKey ? active === first || active === dialog : active === last)
  ) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
  } else catchLeavingTab(dialog, event.shiftKey ? last : first)
}

/**
 * Safari with its default settings tabs only between text fields, so Tab from the last text
 * field leaves the frame though buttons come after it: the focus that leaves the dialog
 * during this press comes back to the other end. Focus that went into a frame inside the dialog
 * did not leave it, though the event names nothing it went to.
 */
function catchLeavingTab(dialog: HTMLElement, other: HTMLElement): void {
  const onOut = (event: FocusEvent): void => {
    const to = event.relatedTarget
    if (to instanceof Node && dialog.contains(to)) return
    setTimeout(() => {
      const now = dialog.ownerDocument.activeElement
      if (now?.localName !== 'iframe' || !dialog.contains(now)) other.focus()
    })
  }
  dialog.addEventListener('focusout', onOut, { once: true })
  setTimeout(() => dialog.removeEventListener('focusout', onOut))
}
