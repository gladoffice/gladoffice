// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Clipboard pastes started from the UI (ribbon Paste, its split menu, Paste
 * Special, the context menu). Every entry runs the editor's full paste
 * pipeline with a synthesized clipboard event, so App's handlePaste lanes and
 * the paste-mode handshake behave exactly as on a native Ctrl+V.
 */
import type { Editor } from '@tiptap/core'
import { pastedPicture, placePicture } from './image-actions'
import {
  beginForeignPaste,
  defaultPasteMode,
  forceNextPasteMode,
  stashPastePayload,
  type PasteMode,
} from './paste-options'
import { withPlace, isForeignPasteHtml, pasteReader, textOnlyPaste } from './paste-source'

export type ClipboardPayload = {
  html: string
  text: string
  image: Blob | null
  /** reading was refused: only the paste keys paste */
  refused?: true
}

/** A paste-special choice: one of the paste modes, or the bitmap flavor. */
export type PasteChoice = PasteMode | 'picture'

export async function readClipboardPayload(): Promise<ClipboardPayload> {
  const payload: ClipboardPayload = { html: '', text: '', image: null }
  const ready = pasteReader.ready()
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
      payload.refused = true
    }
  }
  if ((await ready) === null && payload.html) {
    payload.text = textOnlyPaste(payload.html, payload.text, !!payload.image)
    payload.html = ''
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
    const body = new window.DOMParser().parseFromString(trustedHtml(html), 'text/html').body
    for (const block of body.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,br')) {
      block.after(body.ownerDocument.createTextNode('\n'))
    }
    return (body.textContent ?? '').replace(/\n{2,}/g, '\n').trim()
  } catch {
    return ''
  }
}

// image priority mirrors Ctrl+V: a bitmap wins over missing or
// whitespace-only plain text (OS clipboards often advertise an empty
// text/plain beside image/png)
function bitmap({ image, html, text }: ClipboardPayload, mode?: PasteChoice) {
  return mode === 'picture' || (!html && !text.trim() && mode !== 'text') ? image : null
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
  const image = bitmap(payload, mode)
  if (image) {
    void withPlace(editor, 'paste', async (insert) => {
      const attrs = await pastedPicture(image)
      if (attrs && canApply()) insert(() => placePicture(editor, attrs, { over: true }))
    })
    return true
  }
  if (mode === 'picture') return false
  const { html, text } = payload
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
  if (!text) return false
  editor.view.pasteText(text, createPasteEvent(null, text))
  editor.commands.focus()
  return true
}

export async function pasteFromClipboard(
  editor: Editor,
  mode?: PasteMode,
  canApply: () => boolean = () => true,
  onRefused: () => void = () => {},
): Promise<boolean> {
  if (editor.isDestroyed || !editor.isEditable || !canApply()) return false
  return withPlace(editor, 'paste', async (insert) => {
    const payload = await readClipboardPayload()
    if (payload.refused) onRefused()
    const image = bitmap(payload, mode)
    if (!image)
      return !payload.refused && canApply() && insert(() => pastePayload(editor, payload, mode))
    const attrs = await pastedPicture(image)
    return !!attrs && canApply() && insert(() => placePicture(editor, attrs, { over: true }))
  })
}
