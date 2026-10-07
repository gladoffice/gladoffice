// SPDX-License-Identifier: Apache-2.0
/** Return focus to a clicked editable when re-entering an editor iframe. */
export function focusClickedEditable(event: PointerEvent): void {
  if (!event.isTrusted || !event.isPrimary || event.button !== 0) return
  const target = event.target
  if (!(target instanceof Element)) return
  const editable = target.closest<HTMLElement>('[contenteditable], input, textarea')
  if (!editable || (editable === document.activeElement && document.hasFocus())) return
  if (!editable.matches('input, textarea') && !editable.isContentEditable) return
  if (
    editable.matches(':disabled, [readonly], [aria-readonly="true"]') ||
    editable.closest('[inert]')
  )
    return
  // Do not preventDefault or manipulate selection. The browser/editor still
  // places the caret and handles a drag at the user's actual pointer position.
  editable.focus({ preventScroll: true })
}
