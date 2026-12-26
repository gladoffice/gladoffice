// SPDX-License-Identifier: Apache-2.0
// Paste a table (docs/spec/conversions.md, Slides and Design): the cheap, synchronous
// part of the canvas paste. The parser itself (`./paste-table`) loads on the paste that
// needs it.
import { markCopy as markClipboard } from '@gladoffice/ui/clipboard-target'
import { lastCopy } from '../store/slideClipboard'

/** set on the system clipboard when elements or slides are copied: the copy's id */
export const GLAD_CLIPBOARD = 'application/x-gladoffice-elements'

/** the canvas's and the slide rail's copy and cut listener */
export const markCopy = (e: ClipboardEvent) => markClipboard(GLAD_CLIPBOARD, lastCopy(), e)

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
