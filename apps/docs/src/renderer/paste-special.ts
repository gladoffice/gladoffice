// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share Paste Special choices and read-only fencing across UIs.
import type { Editor } from '@tiptap/core'
import {
  pastePayload,
  type ClipboardPayload,
  type PasteChoice,
} from '@gladoffice/docs-core/editor/paste-actions'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'

export type PasteFlavor = 'html' | 'text' | 'picture'
export const pasteFlavorLabels: Record<PasteFlavor, StringKey> = {
  html: 'ribbonPasteFormatHtml',
  text: 'ribbonPasteFormatText',
  picture: 'ribbonPasteFormatPicture',
}
const choices: Record<PasteFlavor, PasteChoice> = {
  html: 'source',
  text: 'text',
  picture: 'picture',
}

export function availableFlavors(payload: ClipboardPayload): PasteFlavor[] {
  const flavors: PasteFlavor[] = []
  if (payload.html) flavors.push('html')
  if (payload.text.trim() || payload.html) flavors.push('text')
  if (payload.image) flavors.push('picture')
  return flavors
}

export function applyPasteSpecial(
  editor: Editor,
  payload: ClipboardPayload,
  flavor: PasteFlavor,
): boolean {
  if (!availableFlavors(payload).includes(flavor)) return false
  return pastePayload(editor, payload, choices[flavor])
}
