// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/image-editor.md, Linked tab): a host's picture opened in a Picture
 * tab whose Save the host writes back (Docs by the picture's place, Sheets by the visual's
 * id). No imports but types: it rides the FileMenu chunk the editors open with
 * (apps/web/config/shared-helpers.ts, editorHelpers).
 */
import type { EditorContext, EditorLink, OfficeFile } from '@gladoffice/platform'

/** a picture's bytes from its data, blob or same-origin URL (a data URL is read here, not fetched) */
async function blobOf(src: string): Promise<Blob> {
  const data = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src)
  if (!data) return (await fetch(src)).blob()
  const text = data[2] ? atob(data[3]!) : decodeURIComponent(data[3]!)
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: data[1] || 'image/png' })
}

/**
 * Open a picture in a linked tab: as it is (`src`), or `from` the Edit picture modal with the
 * changes made there. The file is `<name>.jpg` for a JPEG and `<name>.png` otherwise.
 */
export async function openLinkedPicture(options: {
  openLinked: NonNullable<EditorContext['openLinked']>
  /** the picture as it is in the document */
  src: string
  /** the file's name without its extension */
  name: string
  /** the picture from the Edit picture modal, with the changes made there */
  from?: { blob: Blob; unsaved?: boolean }
  /** writes the saved picture back as one undo step; 'gone' when it is no longer there */
  save: EditorLink['save']
}): Promise<void> {
  const blob = options.from?.blob ?? (await blobOf(options.src))
  const jpeg = blob.type === 'image/jpeg'
  const name = `${options.name}.${jpeg ? 'jpg' : 'png'}`
  const file: OfficeFile = {
    id: crypto.randomUUID(),
    name,
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType: blob.type || 'image/png',
    lastModified: Date.now(),
  }
  options.openLinked(file, {
    label: name,
    ...(options.from?.unsaved ? { unsaved: true } : {}),
    save: options.save,
  })
}
