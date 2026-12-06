// SPDX-License-Identifier: Apache-2.0
// Paste a table (docs/spec/conversions.md, Slides and Design): the cheap, synchronous
// part of the canvas paste. The parser itself (`./paste-table`) loads on the paste that
// needs it.
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { inModal } from '@gladoffice/ui/modal'

/** set on the system clipboard when elements are copied on the canvas */
export const GLAD_CLIPBOARD = 'application/x-gladoffice-elements'

/**
 * The canvas's copy and cut: elements copied on the canvas mark the system clipboard
 * (their content stays in the editor). Not in a field, a text selection or a modal dialog
 * over the editor (the template library), which keep their own.
 */
export function markCopy(e: ClipboardEvent): void {
  if (inModal(e) || isEditableTarget(e.target) || !e.clipboardData) return
  if (document.getSelection()?.toString()) return
  e.clipboardData.setData(GLAD_CLIPBOARD, '1')
  e.preventDefault()
}

/** a clipboard that may hold a table: HTML with a `<table>`, or text with tabs on lines */
export const mayHoldTable = (html: string, text: string): boolean =>
  /<table[\s>]/i.test(html) || (text.includes('\t') && /\n./.test(text.trim()))

type PasteRoute = 'text' | 'own' | 'table' | 'other'

/**
 * Where a paste goes: text being edited keeps it as text; the editor's own copied
 * elements win; then a table; everything else (pictures, media, plain text) as before.
 */
export function pasteRoute(clip: {
  typing: boolean
  types: readonly string[]
  html: string
  text: string
}): PasteRoute {
  if (clip.typing) return 'text'
  if (clip.types.includes(GLAD_CLIPBOARD)) return 'own'
  if (mayHoldTable(clip.html, clip.text)) return 'table'
  return 'other'
}
