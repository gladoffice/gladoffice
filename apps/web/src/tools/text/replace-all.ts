// SPDX-License-Identifier: Apache-2.0

/** Puts `text` in place of all there is in `area`, as one step that the browser's own Undo takes back. */
export function replaceAll(area: HTMLTextAreaElement, text: string): void {
  const active = document.activeElement
  // the command works on the field with the focus; a phone's keyboard stays down meanwhile
  area.inputMode = 'none'
  area.focus({ preventScroll: true })
  area.select()
  const done =
    typeof document.execCommand === 'function' &&
    (text ? document.execCommand('insertText', false, text) : document.execCommand('delete'))
  if (!done) {
    area.value = text
    area.dispatchEvent(new Event('input', { bubbles: true }))
  }
  area.setSelectionRange(0, 0)
  area.scrollTop = 0
  area.inputMode = ''
  if (active !== area && active instanceof HTMLElement) active.focus({ preventScroll: true })
}
