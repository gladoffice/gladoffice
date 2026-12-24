// SPDX-License-Identifier: Apache-2.0
/**
 * A paste handler for a `contenteditable` field that holds text: it takes the clipboard's
 * plain text only, so the browser's own paste never puts HTML (pictures, styles) into the
 * live page.
 */
export function pastePlainText(event: ClipboardEvent): void {
  if (event.defaultPrevented) return
  event.preventDefault()
  const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
  if (!text) return
  const target = event.target as Node | null
  const doc = target?.ownerDocument ?? document
  // execCommand keeps the field's own undo and fires `input`
  if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) return
  const selection = doc.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const node = doc.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
  target?.dispatchEvent(new Event('input', { bubbles: true }))
}
