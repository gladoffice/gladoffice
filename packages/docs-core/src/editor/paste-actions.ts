// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: move clipboard actions into the framework-free Docs core.
// Modified by GladOffice: preserve synthetic clipboard data across browser constructors.
// Modified by GladOffice: reject clipboard actions when editing has stopped.
// Modified by GladOffice: retain an optional caller guard through reads and bitmap decoding.
/**
 * Clipboard pastes started from the UI (ribbon Paste, its split menu, Paste
 * Special, the context menu). Every entry runs the editor's full paste
 * pipeline with a synthesized clipboard event, so App's handlePaste lanes and
 * the paste-mode handshake behave exactly as on a native Ctrl+V.
 */
import type { Editor } from '@tiptap/core'
import { insertImageFromDataUrl } from './image-actions'
import {
  beginForeignPaste,
  defaultPasteMode,
  forceNextPasteMode,
  stashPastePayload,
  type PasteMode,
} from './paste-options'
import { isForeignPasteHtml } from './paste-web-html'

export type ClipboardPayload = { html: string; text: string; image: Blob | null }

/** A paste-special choice: one of the paste modes, or the bitmap flavor. */
export type PasteChoice = PasteMode | 'picture'

export async function readClipboardPayload(): Promise<ClipboardPayload> {
  const payload: ClipboardPayload = { html: '', text: '', image: null }
  try {
    for (const item of await navigator.clipboard.read()) {
      if (!payload.text && item.types.includes('text/plain')) {
        payload.text = await (await item.getType('text/plain')).text()
      }
      if (!payload.html && item.types.includes('text/html')) {
        payload.html = await (await item.getType('text/html')).text()
      }
      const imageType = item.types.find((type) => type.startsWith('image/'))
      if (!payload.image && imageType) payload.image = await item.getType(imageType)
    }
  } catch {
    try {
      payload.text = await navigator.clipboard.readText()
    } catch {
      /* clipboard unavailable or denied */
    }
  }
  return payload
}

export function createPasteEvent(html: string | null, text: string): ClipboardEvent {
  const data = new DataTransfer()
  if (html) data.setData('text/html', html)
  if (text) data.setData('text/plain', text)
  const event = new ClipboardEvent('paste', { clipboardData: data })
  // Firefox discards the supplied DataTransfer. The editor needs the payload
  // already read with the user's permission, including its plain-text flavor.
  Object.defineProperty(event, 'clipboardData', { value: data })
  return event
}

function htmlText(html: string): string {
  try {
    const body = new window.DOMParser().parseFromString(html, 'text/html').body
    for (const block of body.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,br')) {
      block.after(body.ownerDocument.createTextNode('\n'))
    }
    return (body.textContent ?? '').replace(/\n{2,}/g, '\n').trim()
  } catch {
    return ''
  }
}

function insertBlobImage(editor: Editor, blob: Blob, canApply: () => boolean): void {
  const reader = new FileReader()
  reader.onload = () => {
    if (typeof reader.result === 'string' && canApply()) {
      void insertImageFromDataUrl(editor, reader.result, 'Image (pasted)', canApply)
    }
  }
  reader.readAsDataURL(blob)
}

/**
 * Paste an already-read payload. Without a mode the user's default applies
 * (plain Ctrl+V); a mode pastes like picking that entry on the paste-options
 * chip. Returns false when the payload has nothing the choice can paste.
 */
export function pastePayload(
  editor: Editor,
  payload: ClipboardPayload,
  mode?: PasteChoice,
  canApply: () => boolean = () => true,
): boolean {
  if (editor.isDestroyed || !editor.isEditable || !canApply()) return false
  const { html, text, image } = payload
  if (mode === 'picture') {
    if (!image) return false
    insertBlobImage(editor, image, canApply)
    return true
  }
  if (html) {
    // Only the document editor installs the transformPasted / handlePaste
    // lanes that consume the mode handshake; text-box and header/footer
    // sub-editors must not arm it (the mode would leak into the next paste)
    const consumes = Boolean(editor.view.someProp('transformPasted'))
    if (consumes) {
      if (mode) forceNextPasteMode(mode)
      if (beginForeignPaste(html)) {
        stashPastePayload({ html, text, mode: mode ?? defaultPasteMode() })
        editor.view.pasteHTML(html, createPasteEvent(html, text))
        editor.commands.focus()
        return true
      }
    }
    // the default mode only ever applies to HTML from other programs
    const textOnly = mode
      ? mode === 'text'
      : !consumes && isForeignPasteHtml(html) && defaultPasteMode() === 'text'
    // our own clipboard HTML keeps its exact runs; Keep Text Only still
    // strips them like Word does for an in-document copy
    if (!textOnly) {
      editor.view.pasteHTML(html, createPasteEvent(html, text))
      editor.commands.focus()
      return true
    }
    const plain = text || htmlText(html)
    if (!plain) return false
    editor.view.pasteText(plain, createPasteEvent(null, plain))
    editor.commands.focus()
    return true
  }
  // image priority mirrors Ctrl+V: a bitmap wins over missing or
  // whitespace-only plain text (OS clipboards often advertise an empty
  // text/plain beside image/png)
  if (image && !text.trim() && mode !== 'text') {
    insertBlobImage(editor, image, canApply)
    return true
  }
  if (!text) return false
  editor.view.pasteText(text, createPasteEvent(null, text))
  editor.commands.focus()
  return true
}

export async function pasteFromClipboard(
  editor: Editor,
  mode?: PasteMode,
  canApply: () => boolean = () => true,
): Promise<boolean> {
  if (editor.isDestroyed || !editor.isEditable || !canApply()) return false
  return pastePayload(editor, await readClipboardPayload(), mode, canApply)
}
